import { manageKeys, resetRequest, savedSession } from "./hosting.js";

export const embeddedBrowser=()=> !window.RxAndroid && /Instagram|FBAN|FBAV|FB_IAB|Messenger|;\s*wv\)|\bLine\/|TikTok|musical_ly|MicroMessenger/i.test(navigator.userAgent);
export function supportsKeys() {
  if(window.RxAndroid){
    const {sdk,passkey}=window.RxAndroid;
    return !!passkey && (sdk ? sdk>=28 : !/Android (?:[1-8])(?:\.|;)/i.test(navigator.userAgent));
  }
  return location.origin==="https://pyyrho.github.io" && !embeddedBrowser() && window.isSecureContext && window===top && !!window.PublicKeyCredential &&
    !!navigator.credentials?.get && !!navigator.credentials?.create;
}
const unpack=value=>Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
const pack=value=>btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
let active;
export function cancelKey(){
  active?.abort();
  active=null;
}
async function ceremony(options,create,signal){
  signal.throwIfAborted?.();
  if(window.RxAndroid){
    const raw=await window.RxAndroid.passkey(create,JSON.stringify(options));
    if(!raw)throw new DOMException("Cancelado","AbortError");
    return JSON.parse(raw);
  }
  const publicKey={...options,challenge:unpack(options.challenge)};
  if(create){
    publicKey.user={...options.user,id:unpack(options.user.id)};
    publicKey.excludeCredentials=(options.excludeCredentials||[]).map(c=>({...c,id:unpack(c.id)}));
  }
  const credential=await navigator.credentials[create?"create":"get"]({publicKey,signal});
  if(!credential) throw new DOMException("Cancelado","AbortError");
  const r=credential.response;
  const response={clientDataJSON:pack(r.clientDataJSON)};
  if(create) {
    response.attestationObject=pack(r.attestationObject);
    if(r.getTransports)response.transports=r.getTransports();
  } else {
    response.authenticatorData=pack(r.authenticatorData);
    response.signature=pack(r.signature);
    if(r.userHandle)response.userHandle=pack(r.userHandle);
  }
  return {id:credential.id,rawId:pack(credential.rawId),type:credential.type,
    clientExtensionResults:credential.getClientExtensionResults(),response};
}
function errorMessage(error){
  if(["AbortError","NotAllowedError"].includes(error.name) || error.code==="cancel")
    return "A confirmação foi cancelada ou não há uma chave disponível.";
  if(error.name==="InvalidStateError")return "Este dispositivo já tem uma chave para a conta.";
  if(error.code && typeof error.code==="string" && error.code!=="unavailable")return error.message;
  return "Não foi possível usar a chave agora. Use o Google ou seu e-mail.";
}
export async function signWithKey(accept,report){
  if(active || savedSession()?.token)return;
  const controller=active=new AbortController();
  try{
    const options=await resetRequest("passkey-options",{});
    if(active!==controller)return;
    const response=await ceremony(options,false,controller.signal);
    if(active===controller && !savedSession()?.token)await accept({challenge:options.challenge,response});
  }catch(error){
    if(active===controller)report(errorMessage(error));
  }finally{
    if(active===controller)active=null;
  }
}
export async function keyPanel(show,back){
  const token=savedSession()?.token;
  if(!token)return;
  show("Chaves de acesso",`<div class="rx-security key-settings">
  <p class="help">Entre com o desbloqueio do aparelho. O sistema pode pedir Face ID, digital ou PIN. O RevolutX não recebe sua biometria.</p>
  <button type="button" class="primary" data-create-key disabled>Criar chave de acesso</button>
  <div class="key-list"></div><p class="help" role="status">Consultando chaves…</p>
  <button type="button" class="textlink" data-key-back>Voltar</button></div>`);
  const root=document.querySelector(".key-settings"),list=root.querySelector(".key-list"),
    result=root.querySelector("[role=status]"),create=root.querySelector("[data-create-key]");
  const valid=()=>root.isConnected && root.closest("dialog")?.open && token===savedSession()?.token;
  const lock=value=>root.querySelectorAll("button").forEach(b=>b.disabled=value);
  root.querySelector("[data-key-back]").onclick=back;
  async function refresh(message=""){
    const {keys}=await manageKeys("list");
    if(!valid())return;
    list.replaceChildren();
    for(const k of keys){
      const row=document.createElement("div");
      const remove=document.createElement("button");
      row.textContent="Criada em "+new Date(k.created).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
      remove.type="button";remove.className="textlink";remove.textContent="Remover";
      remove.onclick=async()=>{
        if(!valid())return;
        if(!remove.hasAttribute("data-confirm")){
          remove.dataset.confirm="1";
          remove.textContent="Confirmar remoção";
          return;
        }
        lock(true);
        try{
          await manageKeys("remove",{id:k.id});
          if(valid())await refresh("Chave removida da conta. Você pode excluí-la também no gerenciador do aparelho.");
        }catch(e){if(valid())result.textContent=errorMessage(e)}
        finally{lock(false)}
      };
      row.append(remove);
      list.append(row);
    }
    result.textContent=message || (keys.length?"":"Nenhuma chave cadastrada.");
    lock(false);
  }
  create.onclick=async()=>{
    if(active || !valid())return;
    const controller=active=new AbortController();
    lock(true);
    result.textContent="Confirme no seu aparelho.";
    try{
      const options=await manageKeys("start");
      if(!valid() || controller!==active)return;
      const response=await ceremony(options,true,controller.signal);
      if(!valid() || controller!==active)return;
      await manageKeys("finish",{response});
      if(valid())await refresh("Chave cadastrada. Na próxima entrada, escolha “Usar chave de acesso”.");
    }catch(error){if(valid())result.textContent=errorMessage(error)}
    finally{if(active===controller)active=null;lock(false)}
  };
  try{await refresh()}catch(e){if(valid())result.textContent=errorMessage(e)}
}
