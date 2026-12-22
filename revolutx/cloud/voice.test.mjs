import test from "node:test";
import assert from "node:assert/strict";
import { prepareVoice } from "../js/studio-tools.js";

test("voz converte mono e estéreo para PCM de 16 kHz e recusa silêncio", async t => {
  const old = globalThis.window;
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  let channels;
  const raw = new Blob(["opus"], { type: "audio/webm" });
  globalThis.window = {};
  assert.equal(await prepareVoice(raw), raw);
  window.OfflineAudioContext = class {
    constructor(_, __, rate) { this.sampleRate = rate; }
    async decodeAudioData() {
      const length = channels[0].length;
      return { length, duration: length / this.sampleRate, sampleRate: this.sampleRate,
        numberOfChannels: channels.length, getChannelData: i => channels[i] };
    }
  };
  const signal = Float32Array.from({ length: 16000 }, (_, i) => .25 * Math.sin(i / 5));
  channels = [signal];
  const file = await prepareVoice(raw);
  const mono = await file.arrayBuffer(), header = new DataView(mono);
  assert.equal(file.type, "audio/wav");
  assert.equal(file.size, 44 + signal.length * 2);
  assert.equal(header.getUint16(22, true), 1);
  assert.equal(header.getUint32(24, true), 16000);
  assert.equal(header.getUint16(34, true), 16);
  assert.ok(header.getInt16(60, true) > 29000);
  channels = [signal, signal];
  assert.deepEqual(await (await prepareVoice(raw)).arrayBuffer(), mono);
  channels = [new Float32Array(16000)];
  await assert.rejects(prepareVoice(raw), /Não captei/);
  channels = [signal.slice(0, 1250)];
  await assert.rejects(prepareVoice(raw), /muito curta/);
  await assert.rejects(prepareVoice(new Blob()), /Não recebi/);
});
