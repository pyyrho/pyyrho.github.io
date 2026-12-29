// The same RP serves Safari, other web clients and the signed Android app.
// Only verification data is stored here. The authenticator performs user verification.
import { generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { digest, createSession, personOf, random } from "./identity.js";
import { ServiceError } from "./billing.js";

const rpID = "pyyrho.github.io";
const fromHex = s => Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const decode = s => Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const cert = "dc53a8abb863b182482a7f3c9730617c6caf91f6402a40d3cc78a0571e3737da";
const verification = {
  expectedRPID:rpID, expectedOrigin:["https://"+rpID,"android:apk-key-hash:"+encode(fromHex(cert))],
  requireUserVerification:true,
};
const fail=()=>{throw new ServiceError(400,"passkey","Não foi possível confirmar a chave. Tente de novo ou use outro método de entrada.")};
const timeout=60000;
const validId=id=>typeof id==="string" && /^[a-f0-9]{64}$/.test(id);
const validHandle=s=>typeof s==="string" && /^[A-Za-z0-9_-]{64}$/.test(s);
function checkResponse(r) {
  if(typeof r?.id!=="string" || !/^[a-zA-Z0-9_-]{1,1400}$/.test(r.id) ||
    r.id!==r.rawId || r.type!=="public-key" || !r.response)fail();
}

// Reserve and atomically consume short-lived challenges in a separate pool.
// The browser never supplies an account id or a session when logging in.
async function ticket(env,challenge,issue) {
  if(typeof challenge!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(challenge))fail();
  const id=await digest("webauthn-login:"+challenge);
  const store=env.ACCOUNTS.get(env.ACCOUNTS.idFromName("webauthn:"+id[0]));
  const res=await store.fetch("https://account.internal/android-ticket",{
    method:"POST",body:JSON.stringify({id,challenge,payload:issue?"issued":null})
  });
  if(!res.ok)fail();
}
export async function passkeyLogin(env,form,issue) {
  if(issue){
    const options=await generateAuthenticationOptions({rpID,timeout,userVerification:"required"});
    await ticket(env,options.challenge,true);
    return Response.json(options);
  }
  const r=form?.response;
  checkResponse(r);
  const handle=r.response.userHandle;
  if(!validHandle(handle))fail();
  await ticket(env,form.challenge,false);
  // An opaque Durable Object id is only a routing hint. The owning object
  // checks the full, resettable handle, registered key, challenge and origin.
  let target;
  try{ target=env.ACCOUNTS.idFromString(hex(decode(handle).slice(0,32))) }catch{fail()}
  return env.ACCOUNTS.get(target).fetch("https://account.internal/passkey-login",{
    method:"POST",body:JSON.stringify({response:r,challenge:form.challenge})
  });
}

function init(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, handle TEXT, owner TEXT, public_key TEXT, counter INTEGER, created INTEGER)");
  sql.exec("CREATE TABLE IF NOT EXISTS passkey_pending (session TEXT PRIMARY KEY, handle TEXT, challenge TEXT, expires INTEGER)");
}
export function clearPasskeys(sql){
  init(sql);
  sql.exec("DELETE FROM passkeys");
  sql.exec("DELETE FROM passkey_pending");
}
export async function verifyPasskey(sql,form) {
  init(sql);
  const r=form.response;
  checkResponse(r);
  const key=sql.exec("SELECT * FROM passkeys WHERE id=? AND handle=?",r.id,r.response.userHandle).toArray()[0];
  if(!key || !validId(key.owner) || !personOf(sql) ||
     sql.exec("SELECT name FROM identity_meta WHERE name='redirect'").toArray().length)fail();
  let result;
  try{
    result=await verifyAuthenticationResponse({
      ...verification,response:r,expectedChallenge:form.challenge,
      credential:{id:key.id,publicKey:decode(key.public_key),counter:key.counter}
    });
  }catch{fail()}
  if(!result.verified || !result.authenticationInfo.userVerified)fail();
  sql.exec("UPDATE passkeys SET counter=? WHERE id=?",result.authenticationInfo.newCounter,key.id);
  return createSession(sql,key.owner);
}

export async function managePasskeys(a,session,owner,form) {
  const sql=a.ctx.storage.sql, person=personOf(sql);
  if(!session || !validId(owner) || !person)fail();
  init(sql);
  const now=Date.now();
  const keys=sql.exec("SELECT id, handle, created FROM passkeys ORDER BY created DESC").toArray();
  if(form?.action==="list")
    return Response.json({keys:keys.map(({id,created})=>({id,created}))});
  const active=sql.exec("SELECT created FROM sessions WHERE hash=?",session).toArray()[0];
  if(!active || now-active.created>300000 || active.created>now)
    throw new ServiceError(403,"recent","Por segurança, saia e entre novamente antes de alterar suas chaves de acesso.");
  if(form?.action==="remove"){
    if(!keys.some(k=>k.id===form.id))fail();
    sql.exec("DELETE FROM passkeys WHERE id=?",form.id);
    sql.exec("DELETE FROM passkey_pending");
    return Response.json({ok:true});
  }
  if(keys.length>=8)throw new ServiceError(400,"limit","Remova uma chave antiga antes de cadastrar outra.");
  sql.exec("DELETE FROM passkey_pending WHERE expires<=?",now);
  if(form?.action==="start"){
    const instance=a.ctx.id.toString();
    if(!validId(instance))fail();
    const handle=keys[0]?.handle || encode(fromHex(instance+random().slice(0,32)));
    const options=await generateRegistrationOptions({
      rpID,rpName:"RevolutX",userID:decode(handle),userName:person.email,userDisplayName:person.email,
      timeout,attestationType:"none",supportedAlgorithmIDs:[-7,-257],
      authenticatorSelection:{residentKey:"required",requireResidentKey:true,userVerification:"required"},
      excludeCredentials:keys.map(({id})=>({id})),
    });
    sql.exec("INSERT OR REPLACE INTO passkey_pending VALUES(?,?,?,?)",session,handle,options.challenge,now+90000);
    return Response.json(options);
  }
  if(form?.action!=="finish")fail();
  const pending=sql.exec("DELETE FROM passkey_pending WHERE session=? AND expires>? RETURNING *",session,now).toArray()[0];
  if(!pending || (keys.length && keys[0].handle!==pending.handle))fail();
  checkResponse(form.response);
  let result;
  try{
    result=await verifyRegistrationResponse({...verification,expectedChallenge:pending.challenge,
      response:form.response,supportedAlgorithmIDs:[-7,-257],requireUserPresence:true});
  }catch{fail()}
  if(!result.verified || !result.registrationInfo?.userVerified)fail();
  const {id,publicKey,counter}=result.registrationInfo.credential;
  if(id!==form.response.id || keys.some(k=>k.id===id))fail();
  sql.exec("INSERT INTO passkeys VALUES(?,?,?,?,?,?)",id,pending.handle,owner,encode(publicKey),counter,now);
  return Response.json({ok:true});
}
