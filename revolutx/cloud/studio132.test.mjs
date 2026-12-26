import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("o menu segue o dedo e devolve o controle para rolagem, cancelamento e toque", async () => {
  const events = {}, layers = new Set(), mainWrites = [];
  const style = () => ({removeProperty(k){delete this[k]}});
  const sidebar = {offsetWidth:306,style:style()}, scrim = {style:style()};
  const body = {classList:{
    add:k => layers.add(k), remove:k => layers.delete(k), contains:k => layers.has(k)
  }};
  const context = {
    matchMedia:()=>({matches:true,addEventListener(){}}),
    document:{body, getElementById:id=>({sidebar,scrim,dialog:{open:false}}[id]),
      addEventListener(type,fn,options){
        if (type==="pointermove") assert.equal(options.passive,true);
        events[type]=fn;
      },
      querySelector:()=>({style:{setProperty:k=>mainWrites.push(k)}})},
    window:{addEventListener(){},getSelection:()=>({isCollapsed:true})}
  };
  const code = await read("js/mobile.js");
  const swipe = code.slice(code.indexOf("export function installSwipe"),code.indexOf("let permission")).replace("export ","");
  const commit = [];
  runInNewContext(swipe + "; installSwipe",context)(open => {
    commit.push(open);
    if(open) layers.add("menu-open"); else layers.delete("menu-open");
  },()=>{});
  let t=0;
  function touch(type,x,y=180,excluded=false){
    events[type]({type,pointerId:2,pointerType:"touch",isPrimary:true,button:0,
      timeStamp:t+=20,clientX:x,clientY:y,target:{closest:()=>excluded}});
  }
  touch("pointerdown",10);touch("pointermove",110);
  assert.equal(sidebar.style.transform,"translate3d(-206px,0,0)");
  assert.ok(Number(scrim.style.opacity)>.3);
  touch("pointercancel",110);
  assert.equal(sidebar.style.transform,undefined);
  touch("pointerdown",10);touch("pointermove",18,220);touch("pointerup",90);
  touch("pointerdown",10,180,true);touch("pointermove",182);touch("pointerup",185);
  assert.deepEqual(commit,[]);
  touch("pointerdown",30);touch("pointermove",146);touch("pointerup",150);
  touch("pointerdown",255);touch("pointermove",33);touch("pointerup",30);
  assert.deepEqual(commit,[true,false]);
  assert.deepEqual(mainWrites,[]);
  assert.ok(!layers.has("dragging-menu"));
  let suppressed=false;
  events.click({detail:1,preventDefault(){suppressed=true},stopImmediatePropagation(){}});
  assert.ok(suppressed);
});

test("captura permitida no formulário do app, senha oculta e barra com altura estável", async () => {
  const [activity, controls, bridge, form] = await Promise.all([
    "android/src/StudioActivity.java","android/src/StudioControls.java","android/bridge.js","js/native-ui.js"
  ].map(read));
  assert.doesNotMatch(activity+controls,/FLAG_SECURE|setRecentsScreenshotEnabled\(false/);
  assert.match(controls,/TYPE_TEXT_VARIATION_PASSWORD/);
  assert.match(controls,/pass\.setVisibility\(View.GONE\)/);
  assert.match(controls,/overlay \? View.INVISIBLE/);
  assert.match(bridge,/overlay: document.body.classList.contains\("menu-open"\)/);
  assert.match(form,/class="rx-secret" hidden/);
  assert.match(form,/required disabled/);
  assert.match(activity,/CustomTabsIntent\.Builder/);
});

test("sem autorização do provedor, a alternativa é manual e um novo toque pode concluir", async () => {
  let attempts=0;
  const errors=[],sent=[],delivered=[];
  globalThis.window={RxAndroid:{
    send:(type,payload)=>sent.push({type,payload}),
    async chooseGoogle(){
      attempts++;
      if(attempts===1)throw Object.assign(Error(),{code:"incomplete"});
      return "simulated";
    }
  }};
  globalThis.localStorage = {removeItem(){}};
  const {androidGoogle,androidBrowserGoogle,cancelGoogle}=await import("../js/native-ui.js");
  const accept = token => delivered.push(token);
  const report = (message,recover) => errors.push([message,recover]);
  await androidGoogle(accept,report);
  assert.deepEqual(errors,[["",true]]);
  assert.equal(sent.length,0);
  assert.equal(attempts,1);
  await androidGoogle(accept,report);
  assert.deepEqual(delivered,["simulated"]);
  await androidBrowserGoogle(accept,report);
  assert.equal(sent.length,1);
  assert.deepEqual(Object.keys(sent[0].payload),["challenge"]);
  cancelGoogle();
});
