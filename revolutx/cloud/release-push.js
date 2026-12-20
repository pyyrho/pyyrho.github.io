// Payload-free Web Push for new public releases only. VAPID identity is scoped
// to one Durable Object and is never sent to clients or to a model.
import {ServiceError} from "./billing.js";
import {activeSessions} from "./identity.js";

const interval = 12 * 3600000;
const official = "https://pyyrho.github.io/revolutx/";
const format = /^[1-9]\d{0,3}\.\d{1,3}(?:\.\d{1,3})?$/;
const rank = v => v.split(".").reduce((n,x,i)=>n+Number(x)*1000**(2-i),0);
const text = value => new TextEncoder().encode(value);
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=+$/,"").replaceAll("+","-").replaceAll("/","_");
const encode = item => b64(text(JSON.stringify(item)));
const algorithm = { name:"ECDSA", namedCurve:"P-256" };
function init(sql){
  sql.exec("CREATE TABLE IF NOT EXISTS web_push_identity (id INTEGER PRIMARY KEY, signing TEXT NOT NULL, public TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS web_push_devices (hash TEXT PRIMARY KEY REFERENCES sessions(hash) ON DELETE CASCADE, url TEXT UNIQUE NOT NULL, version TEXT NOT NULL, due INTEGER NOT NULL)");
}
export function validPushURL(value){
  if(typeof value!=="string" || value.length>1900) return false;
  // Never accept user-controlled hosts, ports, escapes, queries or redirects.
  return /^https:\/\/(?:web\.push\.apple\.com\/|fcm\.googleapis\.com\/fcm\/send\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/)[a-zA-Z0-9_:=.-]{20,1750}$/.test(value);
}
async function identity(sql) {
  const read=()=>sql.exec("SELECT signing,public FROM web_push_identity WHERE id=1").toArray()[0];
  let row=read();
  if(!row){
    const pair=await crypto.subtle.generateKey(algorithm,true,["sign","verify"]);
    const secret=JSON.stringify(await crypto.subtle.exportKey("jwk",pair.privateKey));
    const key=b64(await crypto.subtle.exportKey("raw",pair.publicKey));
    sql.exec("INSERT OR IGNORE INTO web_push_identity VALUES(1,?,?)",secret,key);
    row=read();
  }
  return row;
}
const exists=sql=>!!sql.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='web_push_devices'").toArray().length;
export function removeDisabled(sql){
  if(!exists(sql))return;
  const r=sql.exec("SELECT data FROM records WHERE kind='pref' AND id='alerts-updates'").toArray()[0];
  if(r && JSON.parse(r.data)?.value!==true)sql.exec("DELETE FROM web_push_devices");
}
export async function pushSettings(storage,request,hash){
  if(!hash)throw new ServiceError(401,"login","Entre para configurar os avisos.");
  const sql=storage.sql;
  const input=await request.json().catch(()=>null);
  init(sql);
  if(input?.action==="key"){
    const {public:key}=await identity(sql);
    return Response.json({key});
  }
  if(input?.action==="remove"){
    sql.exec("DELETE FROM web_push_devices WHERE hash=?",hash);
    return Response.json({ok:true});
  }
  if(input?.action!=="subscribe" || !validPushURL(input.url) ||
      typeof input.version!=="string" || !format.test(input.version) ||
      typeof input.key!=="string" || input.key!==sql.exec("SELECT public FROM web_push_identity WHERE id=1").toArray()[0]?.public)
    throw new ServiceError(400,"push","Não foi possível confirmar esta inscrição de avisos.");
  const due=Date.now()+interval;
  const alarm=await storage.getAlarm();
  if(alarm==null || alarm>due)await storage.setAlarm(due);
  sql.exec("INSERT OR REPLACE INTO web_push_devices(hash,url,version,due) VALUES(?,?,?,?)",hash,input.url,input.version,due);
  return Response.json({ok:true});
}
async function authorization(row,aud,now){
  // RFC 8292, ES256 with the standard Web Crypto API.
  const input=encode({typ:"JWT",alg:"ES256"})+"."+encode({aud,exp:Math.floor(now/1000)+43200,sub:official});
  const key=await crypto.subtle.importKey("jwk",JSON.parse(row.signing),algorithm,false,["sign"]);
  const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,text(input));
  return "vapid t="+input+"."+b64(signature)+", k="+row.public;
}
async function currentRelease(){
  const response=await fetch(official,{redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(6500)});
  if(!response.ok)return "";
  return (await response.text()).match(/<meta name="rx-release" content="([0-9.]+)"/)?.[1]||"";
}
export async function checkPush(storage, now=Date.now()){
  const sql=storage.sql;
  if(!exists(sql))return null;
  activeSessions(sql);
  removeDisabled(sql);
  const devices=sql.exec("SELECT * FROM web_push_devices WHERE due<=? LIMIT 12",now).toArray();
  if(devices.length) {
    const version=await currentRelease().catch(()=>"");
    const signing=sql.exec("SELECT signing,public FROM web_push_identity WHERE id=1").toArray()[0];
    const headers=new Map();
    await Promise.all(devices.map(async d=>{
      try{
        sql.exec("UPDATE web_push_devices SET due=? WHERE hash=? AND url=?",now+interval,d.hash,d.url);
        if(!signing || !format.test(version) || rank(version)<=rank(d.version) || !validPushURL(d.url))return;
        const origin=new URL(d.url).origin;
        if(!headers.has(origin))headers.set(origin,authorization(signing,origin,now));
        const auth=await headers.get(origin);
        if(!sql.exec("SELECT 1 FROM web_push_devices WHERE hash=? AND url=? AND version=?",d.hash,d.url,d.version).toArray().length)return;
        const result=await fetch(d.url,{method:"POST",body:new Uint8Array(0),redirect:"error",credentials:"omit",signal:AbortSignal.timeout(6500),
          headers:{Authorization:auth,TTL:"28800",Urgency:"normal",Topic:"revolutx-release"}});
        if(result.ok)sql.exec("UPDATE web_push_devices SET version=? WHERE hash=? AND url=?",version,d.hash,d.url);
        if([404,410].includes(result.status))sql.exec("DELETE FROM web_push_devices WHERE hash=? AND url=?",d.hash,d.url);
        await result.body?.cancel();
      }catch{ /* Never log subscription URLs, private keys or bearer tokens. */ }
    }));
  }
  return sql.exec("SELECT min(due) AS due FROM web_push_devices").toArray()[0].due;
}
