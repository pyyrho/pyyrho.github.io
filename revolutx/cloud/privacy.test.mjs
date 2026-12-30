import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { temporaryId, temporaryStore, idleLimit } from "../js/temporary.js";

test("a validade do chat temporário depende da última interação e não pode ser renovada após o prazo",()=>{
  const session=temporaryStore(), id=session.start(0);
  assert.equal(idleLimit,1800000);
  assert(temporaryId(id));
  session.touch(idleLimit-1);
  assert.equal(session.expired(idleLimit),false);
  assert(session.expired(2*idleLimit-1));
  session.touch(2*idleLimit);
  assert(session.expired(2*idleLimit));
});

test("a saída descarta dados, inclusive anexos e respostas que chegam tarde",()=>{
  const session=temporaryStore(), first=session.start();
  session.write("msg","a",{thread:first,text:"exemplo"});
  session.asset(first,"b","put",new Blob(["exemplo"]));
  assert.equal(session.messages(first).length,1);
  assert.equal(session.asset(first,"b","get").size,7);
  session.clear();
  assert.equal(session.own("msg","a"),null);
  const second=session.start();
  assert.notEqual(first,second);
  session.write("msg","c",{thread:first,text:"resposta atrasada"});
  session.asset(first,"b","put","foto anterior");
  assert.equal(session.own("msg","c"),null);
  assert.equal(session.asset(second,"b","get"),undefined);
  assert.deepEqual(session.messages(second),[]);
  assert.equal(temporaryId(first),true);
});

test("a distribuição pública não inclui chaves privadas ou tokens conhecidos em texto",async()=>{
  const root=new URL("../", import.meta.url);
  // Report paths only. Keep the contents out of CI logs, even on failure.
  const forbidden=/(?:-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|\b(?:sk|rk)_live_[A-Za-z0-9]{15,}|\bAIza[\w-]{35}|\bgh[pors]_[a-zA-Z0-9]{32,}|\bgithub_pat_[a-zA-Z0-9_]{50,}|\bGOCSPX-[\w-]{20,}|\bsk-(?:proj-)?[a-zA-Z0-9_-]{35,})/;
  for(const dir of ["","js/","android/src/"]){
    for(const name of await readdir(new URL(dir,root))){
      if(!/\.(?:html|js|json|css|java|webmanifest)$/.test(name))continue;
      const file=dir+name;
      assert(!forbidden.test(await readFile(new URL(file,root),"utf8")),file);
    }
  }
});
