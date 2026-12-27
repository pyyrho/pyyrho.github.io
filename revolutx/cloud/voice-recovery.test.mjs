import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { startVoice, closeVoice, stopVoice } from "../js/studio-tools.js";

function fixture(t, name = "NotReadableError") {
  const actions = [], status = [], files = [];
  let receive;
  const android = {
    ready: true, recordVoice(fn) {
      receive = fn;
      actions.push("native");
      return { cancel: () => actions.push("cancel"), finish: () => actions.push("finish") };
    },
  };
  const originals = {};
  for (const [key, value] of Object.entries({
    window: { RxAndroid: android }, document: { hidden: false },
    navigator: { mediaDevices: { async getUserMedia(opts) {
      actions.push(opts.audio === true ? "simple" : "preferred");
      throw new DOMException("test",name);
    } } },
  })) {
    originals[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  t.after(() => {
    closeVoice();
    for (const [k, d] of Object.entries(originals)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  });
  return { actions, status, files,
    start: () => startVoice(file => files.push(file), (message, active) => status.push(active || message)),
    emit: (...args) => receive(...args) };
}

test("mic não repete uma recusa de permissão nem usa o gravador alternativo", async t => {
  const f = fixture(t, "NotAllowedError");
  await f.start();
  assert.deepEqual(f.actions, ["preferred"]);
  assert.match(f.status[0], /Libere o microfone/);
});

test("cancelar enquanto a entrada está ocupada evita reabrir o microfone", async t => {
  const f = fixture(t);
  const started = f.start();
  closeVoice();
  await started;
  assert.deepEqual(f.actions, ["preferred"]);
  assert.deepEqual(f.status, []);
});

test("após duas falhas a gravação Android usa o mesmo WAV mono e só entrega ao concluir", async t => {
  const f = fixture(t);
  await f.start();
  assert.deepEqual(f.actions, ["preferred", "simple", "native"]);
  f.emit("start");
  assert.deepEqual(f.status, [true]);
  stopVoice();
  assert.equal(f.actions.at(-1), "finish");
  const data = Buffer.alloc(16000);
  for (let i=0;i<8000;i++) data.writeInt16LE(Math.round(9000*Math.sin(i/4)),2*i);
  f.emit("pcm", data.subarray(0,8000).toString("base64"));
  f.emit("pcm", data.subarray(8000).toString("base64"));
  assert.equal(f.files.length, 0);
  f.emit("done");
  assert.equal(f.files.length, 1);
  const wav = Buffer.from(await f.files[0].arrayBuffer());
  assert.equal(wav.toString("ascii",0,4), "RIFF");
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(40), data.length);
});

test("gravação Android descarta PCM tardio após cancelar", async t => {
  const f = fixture(t);
  await f.start();
  f.emit("start");
  closeVoice();
  f.emit("pcm", "AAAA");
  f.emit("done");
  assert.equal(f.actions.at(-1),"cancel");
  assert.deepEqual(f.status,[true]);
  assert.equal(f.files.length,0);
});

test("o canal nativo ignora mensagens de gravações anteriores e não encaminha áudio a outras telas", async () => {
  const sent = [], updates = [];
  let attach;
  const port = {postMessage: data => sent.push(JSON.parse(data))};
  const context = {document:{documentElement:{dataset:{}},getElementById(){}}, setTimeout,clearTimeout,
    MutationObserver:class { observe(){} }, matchMedia:()=>({ addEventListener(){} }),
    addEventListener(k,fn) { if(k==="message") attach=fn; }};
  context.window = context.top = context;
  runInNewContext(await readFile(new URL("../android/bridge.js",import.meta.url),"utf8"),context);
  attach({data:"rx-mobile-port-v1", source:null, ports:[port]});
  context.RxAndroid.bind(() => assert.fail("áudio fora da sessão"));
  const record = () => context.RxAndroid.recordVoice(s => updates.push(s));
  const emit = (id,state) => port.onmessage({data:JSON.stringify({type:"voiceInput",id,state})});
  const first = record();
  const old = sent.at(-1).id;
  assert.throws(record);
  first.cancel();
  const second = record();
  const current = sent.at(-1).id;
  emit(old,"pcm");
  emit(current,"start");
  second.finish();
  emit(current,"done");
  emit(current,"pcm");
  assert.deepEqual(updates, ["start","done"]);
  assert.deepEqual(sent.map(x=>x.type),["recordVoice","cancelVoice","recordVoice","finishVoice"]);
});
