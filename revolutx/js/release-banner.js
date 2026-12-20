import {notificationState,pushActive} from "./mobile.js";
import {icon} from "./icons.js";
import * as db from "./store.js";

let latest, dismissed="", alerting=false;
const valid = s => typeof s==="string" && /^[1-9]\d{0,3}\.\d{1,3}(?:\.\d{1,3})?$/.test(s);
export function refreshRelease(){
  const version=latest?.version;
  if(!valid(version))return;
  if (window.RxAndroid?.sdk && window.RxAndroid.sdk<latest.minSdk) return;
  const label=document.querySelector(".release-link span");
  if(label)label.textContent="Atualização disponível";
  if(version!==dismissed&&!document.getElementById("release-banner")){
    const panel=document.createElement("aside");
    panel.id="release-banner";
    panel.className="release-banner";
    panel.setAttribute("aria-label","Atualização do aplicativo");
    panel.innerHTML=icon("refresh",19)+'<div role="status"><strong>Atualização disponível</strong><small>Revolutx '+version+'</small></div><button class="primary" data-act="update-app">Ver</button><button class="icon" aria-label="Lembrar na próxima abertura">'+icon("close",18)+'</button>';
    panel.querySelector(".icon").onclick=()=>{dismissed=version;panel.remove();};
    document.body.append(panel);
  }
  if(notificationState(db.scope,"updates")!=="on")return;
  if(window.RxAndroid){
    window.RxAndroid.send("updateAvailable",{version,code:latest.code,minSdk:latest.minSdk});
    return;
  }
  if(!alerting && !pushActive(db.scope))void notify(version,db.scope);
}
async function notify(version,scope){
  alerting=true;
  try {
    if(localStorage.getItem("rx-alerted-release")===version)return;
    const reg=await navigator.serviceWorker.getRegistration("./");
    if(!reg?.active||scope!==db.scope||notificationState(scope,"updates")!=="on")return;
    await reg.showNotification("Revolutx · Atualização disponível",{
      body:"A versão "+version+" está pronta. Abra o aplicativo para atualizar.",
      tag:"rx-update",icon:new URL("icon-192.png",reg.scope).href,data:{release:true}
    });
    localStorage.setItem("rx-alerted-release",version);
  } catch { /* The in-app notice remains available without OS permission. */ }
  finally{alerting=false;}
}
export function listenForRelease(){
  window.addEventListener("rx-release-ready",event=>{
    if(!valid(event.detail?.version))return;
    if(event.detail.version!==latest?.version) document.querySelector("#release-banner")?.remove();
    latest=event.detail;
    refreshRelease();
  });
}
