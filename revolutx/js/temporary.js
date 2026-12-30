// This store is independent of IndexedDB, sync, search, exports and normal drafts.
// A discarded scope remains recognizable so late writes can never fall back to disk.
export const temporaryId = value => typeof value==="string" && value.startsWith("temp:");
export const idleLimit = 30 * 60 * 1000;
export function temporaryStore() {
  let active="", deadline=0;
  const objects=new Map(), media=new Map();
  function clear(){
    active="";
    deadline=0;
    objects.clear();
    media.clear();
  }
  return {
    get id(){return active},
    get deadline(){return deadline},
    start(now=Date.now()){
      clear();
      active="temp:"+crypto.randomUUID();
      deadline=now+idleLimit;
      objects.set("thread/"+active,{id:active,mode:"geral",title:"Chat temporário"});
      return active;
    },
    touch(now=Date.now()){
      if(active && now<deadline)deadline=now+idleLimit;
    },
    expired(now=Date.now()){return !!active && now>=deadline},
    own(kind,id){return objects.get(kind+"/"+id) || null},
    messages(thread){
      return active && thread===active ? Array.from(objects.values()).filter(m=>m.thread===thread) : [];
    },
    write(kind,id,data){
      if(!active || (kind==="msg" ? data?.thread!==active : kind!=="thread" || id!==active))return;
      objects.set(kind+"/"+id,{...data,id});
    },
    asset(thread,id,action,value){
      if(!active || active!==thread)return;
      if(action==="put")media.set(id,value);
      else if(action==="delete")media.delete(id);
      else return media.get(id);
    },
    clear,
  };
}
export const temporary = temporaryStore();
