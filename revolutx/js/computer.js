import { discard } from "./gestures.js";
import {esc,icon} from "./icons.js";
import {fileText,parseFiles,previewPage,maxWorkspace,fileLimit} from "./workspace.js";
import {terminal,systemStats,workspaceDiff,checkProject} from "./terminal.js";
import {showSite,runPython} from "./project-sandbox.js";
import {runLab} from "./lab.js";

export const supportsComputer = k=>["workspace","site","python"].includes(k);
const fmt=n=>n.toLocaleString("pt-BR");
const button=(op,title,ico,label="")=>'<button type="button" data-pc="'+op+'" aria-label="'+esc(title)+'" title="'+esc(title)+'">'+(ico?icon(ico,16):"")+esc(label)+'</button>';
const list=(el,arr,selected)=>{el.replaceChildren(...arr.map(key=>new Option(key,key)));el.value=selected};
const option=(k,raw)=>k==="workspace"?parseFiles(raw,true):[{path:k==="site"?"index.html":"main.py",content:raw}];
export function mountComputer(root,{kind,read,initial,replace,report}){
  const multi=kind==="workspace", $=s=>root.querySelector(s), action=id=>$('[data-pc="'+id+'"]');
  let files=option(kind,read()), base=option(kind,initial), cwd="", current=files[0].path, address="", back=[], next=[], undo=[], commands=[], cursor=0, lastEdit=0, cancel, started, count=0, rendered;
  const home=()=>files.find(f=>f.path==="index.html")?.path||files.find(f=>/\.html$/i.test(f.path))?.path||"";
  address=home();let view=address?"web":"code";
  root.innerHTML='<div class="pc-top"><div class="pc-local">'+icon("monitor",18)+'<strong>Local</strong></div><div class="pc-switch">'+button("web","Navegador do projeto","globe","Prévia")+button("code","Editar arquivos","code","Código")+button("shell","Ampliar terminal","terminal","Terminal")+'</div><span class="pc-numbers"></span></div>'+
   '<div class="pc-main"><div class="pc-files"><div>Arquivos '+(multi?button("add","Novo arquivo","plus"):"")+'</div><div class="pc-tree"></div><div class="pc-meta"></div></div>'+
   '<div class="pc-body"><div class="pc-web"><div class="pc-path">'+button("back","Voltar uma página","back")+button("forward","Avançar uma página","chevron")+button("reload","Atualizar prévia","refresh")+'<label>'+icon("lock",14)+'<select aria-label="Endereço local"></select></label>'+button("phone","Alternar largura da prévia","smartphone")+'</div><div class="pc-site"></div><div class="pc-links"></div></div>'+
   '<div class="pc-edit"><div class="pc-path"><select aria-label="Arquivo do computador"></select>'+(multi?button("add","Criar novo arquivo","plus"):"")+button("undo","Desfazer edição","back")+button("run","Executar arquivo Python","play","Rodar")+'</div><textarea spellcheck="false" autocapitalize="off" autocorrect="off" aria-label="Código do arquivo"></textarea><div class="pc-detail"></div></div></div></div>'+
   '<div class="pc-term"><div class="pc-bar"><b>'+icon("terminal",16)+' Terminal</b><div class="pc-shortcuts">'+["ls","check","test all","test","deps","fix","diff","help"].map(c=>button("cmd-"+c.replace(" ","-"),c,"",c)).join("")+'</div>'+button("expand","Expandir ou recolher terminal","expand")+'</div>'+
   '<pre role="log" aria-label="Saída do terminal" tabindex="0"></pre><div class="pc-process" hidden><pre></pre></div>'+
   '<div class="pc-line"><span></span><input aria-label="Comando do terminal" placeholder="Digite help para ver os comandos" autocomplete="off" spellcheck="false" autocapitalize="off" autocorrect="off" maxlength="1500" enterkeyhint="go">'+button("enter","Executar comando","arrow")+'</div></div>';
  const log=$(".pc-term > pre"), field=$(".pc-edit textarea"), cmd=$(".pc-line input"), page=$(".pc-site"), task=$(".pc-process"), filePicker=$(".pc-edit select"), pagePicker=$(".pc-web select");
  const active=()=>files.find(f=>f.path===current);
  function output(s){
    const value=(log.textContent?log.textContent+"\n":"")+s;
    log.textContent=value.length>44000?"…\n"+value.slice(-43000):value;
    log.scrollTop=log.scrollHeight;
  }
  const stop=()=>{cancel?.();cancel=null};
  const syncMeta=()=>{
    const n=workspaceDiff(files,base).length;
    $(".pc-numbers").textContent=systemStats(files);
    $(".pc-meta").textContent=n?n+(n===1?" alteração":" alterações")+" · Salve para manter":"Versão salva";
    $(".pc-detail").textContent=fmt(active().content.split("\n").length)+" linhas · "+fmt(active().content.length)+" caracteres";
    $(".pc-line span").textContent="/"+cwd+" $";
    action("undo").disabled=!undo.length;
    action("run").hidden=!current.endsWith(".py");
    action("web").disabled=!home();
    field.maxLength=Math.max(0,maxWorkspace-(multi?fileText(files).length-active().content.length:0));
  };
  function selectView(mode){
    if(mode==="web"&&!address)mode="code";
    view=mode;root.dataset.view=view;
    root.querySelectorAll(".pc-switch button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.pc===mode)));
    if(mode==="web")renderSite();
    if(mode==="shell"){log.scrollTop=log.scrollHeight;cmd.focus({preventScroll:true})}
  }
  function renderSite(force=false){
    if(!address)return;
    list(pagePicker,files.filter(f=>/\.html$/i.test(f.path)).map(f=>f.path),address);
    action("back").disabled=!back.length;
    action("forward").disabled=!next.length;
    const source=previewPage(files,address);
    // Reuse the isolated document, including its scroll position, across tabs.
    if(!force && rendered?.path===address && rendered.source===source && page.firstChild)return;
    rendered={path:address,source};
    showSite(page,source);
    // Keep the frame script-free. Only pre-existing local HTML pages are
    // available in the trusted navigation strip. No URL is opened on the host.
    const links=$(".pc-links");
    links.replaceChildren();
    const template=document.createElement("template");template.innerHTML=source;
    const seen=new Set();
    for(const link of template.content.querySelectorAll("a[href]")){
      const href=link.getAttribute("href").split(/[?#]/)[0];
      if(!href||!/^[-.\w/]+$/i.test(href)||href.startsWith("//"))continue;
      let path;
      try{path=new URL(href,"https://local.invalid/"+address).pathname.slice(1)}catch{continue}
      if(seen.has(path)||!files.some(f=>f.path===path&&/\.html$/i.test(f.path)))continue;
      seen.add(path);
      const jump=document.createElement("button");jump.type="button";jump.textContent=(link.textContent.trim()||path).slice(0,55)+" →";jump.title=path;jump.onclick=()=>navigate(path);links.append(jump);
    }
    if(!links.childElementCount)links.textContent="HTML e CSS locais · Scripts e rede desativados";
    else links.prepend("Links locais");
  }
  function navigate(path,record=true){
    if(!files.some(f=>f.path===path&&/\.html$/i.test(f.path)))return;
    if(record&&address&&address!==path){back.push(address);back=back.slice(-36);next=[]}
    address=path;selectView("web")
  }
  function refresh(){
    if(!active())current=files[0].path;
    if(!files.some(f=>f.path===address))address=home();
    if(!address&&view==="web")view="code";
    if(cwd&&!files.some(f=>f.path.startsWith(cwd+"/")))cwd="";
    const available=path=>files.some(f=>f.path===path);
    back=back.filter(available);next=next.filter(available);
    list(filePicker,files.map(f=>f.path),current);
    $(".pc-tree").innerHTML=files.map(f=>'<button type="button" data-path="'+esc(f.path)+'" aria-pressed="'+(f.path===current)+'" title="'+esc(f.path)+'">'+icon(/\.html$/.test(f.path)?"globe":"file",14)+'<span>'+esc(f.path)+'</span></button>').join("");
    field.value=active().content;syncMeta();selectView(view);
  }
  function remember(){
    undo.push({files,current});if(undo.length>12)undo.shift();
  }
  function apply(changes,entry,typing=false,restoring=false){
    if(!multi&&(changes.length!==1||changes[0].path!==files[0].path))throw Error("Para criar mais arquivos, abra Ferramentas → Criar projeto → Estúdio de código no chat.");
    if(changes.some(f=>/^@@file\b/m.test(f.content)||f.content.includes("\0")))throw Error("O marcador @@file é reservado.");
    const raw=multi?fileText(changes):changes[0].content;
    if(multi)parseFiles(raw,true);
    if(raw.length>maxWorkspace)throw Error("O projeto atingiu o limite de caracteres.");
    stop();
    if(!restoring && (!typing || Date.now()-lastEdit>850)) remember();
    lastEdit=typing?Date.now():0;
    files=changes;
    if(entry)current=entry;
    if(!active())current=files[0].path;
    replace(raw,current);
    if(!typing)refresh();else syncMeta();
    report(workspaceDiff(files,base).length?"Alterações pendentes":"");
  }
  field.oninput=()=>{
    try{
      apply(files.map(f=>f===active()?{...f,content:field.value}:f),current,true);
    }catch(e){field.value=active().content;report(e.message,true)}
  };
  const codeFor=path=>{
    current=path;lastEdit=0;view="code";refresh();
    if(/\.html$/i.test(path))address=path;
  };
  filePicker.onchange=()=>codeFor(filePicker.value);
  pagePicker.onchange=()=>navigate(pagePicker.value);
  function program(p, suite=null){
    const scientific = f => /\b(?:import|from)\s+(?:sympy|scipy|numpy|mpmath)\b/.test(f.content);
    if (suite?.some(scientific)) return output("Execute testes científicos separadamente com test nome.py.");
    const science = scientific(p);
    if(science&&!confirm("Usar Python científico? O primeiro download pode chegar a 42 MB. Este modo executa só o arquivo atual."))return output("Cancelado.");
    const queue = suite || [p];
    let halted=false, interrupt, index=0;
    cmd.disabled=true;
    const enter=action("enter");
    enter.innerHTML=icon("stop",16);
    enter.setAttribute("aria-label","Parar execução");
    enter.title="Parar execução";
    started=performance.now();count++;
    task.hidden=false;
    const finish=()=>{
      task.hidden=true;cancel=null;cmd.disabled=false;
      enter.innerHTML=icon("arrow",16);enter.setAttribute("aria-label","Executar comando");enter.title="Executar comando";
      output("["+Math.round(performance.now()-started)+" ms · execução "+count+"]");
    };
    const run=()=>{
      const file=queue[index++];
      const title = "["+index+"/"+queue.length+"] "+file.path;
      task.querySelector("pre").textContent="Executando "+title+"…";
      const done=result=>{
        if(halted)return;
        output((suite?title+"\n":"")+result);
        if(index<queue.length)run();
        else finish();
      };
      interrupt=science?runLab("science",file.content,task,done):runPython(file.content,task,done,files.filter(f=>f!==file));
    };
    cancel=()=>{
      halted=true;
      interrupt?.();
      output("Execução interrompida.");
      finish();
    };
    run();
  }
  function execute(input){
    if(cancel)return;
    const line=input.trim(); if(!line)return;
    output("/"+cwd+" $ "+line);
    if(commands.at(-1)!==line)commands.push(line);
    commands=commands.slice(-50);cursor=commands.length;
    try {
      const r=terminal(line,files,cwd,base);
      if(r.clear){log.textContent="";return}
      if(r.undo){
        const prev=undo.pop();
        if(!prev)return output("Sem edições para desfazer nesta sessão.");
        apply(prev.files,prev.current,false,true);return output("Edição desfeita.");
      }
      if(r.confirm&&!confirm(r.confirm))return output("Cancelado.");
      if(r.cwd!==undefined){cwd=r.cwd;syncMeta()}
      if(r.next){
        const removed = r.next.length < files.length;
        apply(r.next,r.entry);
        if(removed) discard(cmd);
      }
      if(r.open){if(/\.html$/i.test(r.open))navigate(r.open);else codeFor(r.open);output("Aberto · "+r.open)}
      if(r.text)output(r.text);
      if(r.program)program(r.program);
      if(r.suite)program(r.suite[0],r.suite);
    }catch(e){output("! "+e.message)}
  }
  function submit(){
    if(cancel)return stop();
    const line=cmd.value;cmd.value="";execute(line);
    if(!cmd.disabled && !line.startsWith("open "))cmd.focus({preventScroll:true});
  }
  cmd.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==="Enter"){e.preventDefault();submit()}
    if(e.key==="ArrowUp"||e.key==="ArrowDown"){
      e.preventDefault();cursor=Math.min(commands.length,Math.max(0,cursor+(e.key==="ArrowUp"?-1:1)));cmd.value=commands[cursor]||"";cmd.setSelectionRange(cmd.value.length,cmd.value.length);
    }
  };
  let beforeTerminal=view;
  root.onclick=e=>{
    const b=e.target.closest("button");if(!b||!root.contains(b))return;
    if(b.dataset.path)return codeFor(b.dataset.path);
    const a=b.dataset.pc;if(!a)return;
    if(a.startsWith("cmd-"))return execute(a==="cmd-test-all"?"test all":a.slice(4));
    if(a==="enter")return submit();
    if(a==="web"||a==="code")return selectView(a);
    if(a==="expand"||a==="shell"){
      if(view!=="shell"){beforeTerminal=view;selectView("shell")}else selectView(beforeTerminal);
      return;
    }
    if(a==="add"){
      if(files.length>=fileLimit)return report("Limite de 12 arquivos.",true);
      const input=prompt("Nome do novo arquivo ou caminho, por exemplo src/cores.css");
      if(!input)return;
      const path=input.trim().replace(/^\//,"");
      if(!/^[\w./-]+$/.test(path)||path.includes(".."))return report("Use um caminho local válido.",true);
      execute("touch /"+path);
      if(files.some(f=>f.path===path)){codeFor(path);field.focus()}
    }
    if(a==="phone"){const on=page.toggleAttribute("data-narrow");b.setAttribute("aria-pressed",String(on))}
    if(a==="undo")execute("undo");
    if(a==="run")execute("python /"+current);
    if(a==="reload")renderSite(true);
    if(a==="back"&&back.length){next.push(address);navigate(back.pop(),false)}
    if(a==="forward"&&next.length){back.push(address);navigate(next.pop(),false)}
  };
  const review=()=>{
    const result=checkProject(files);
    output("/ $ check\n"+result.text);
    return result;
  };
  output("Terminal do projeto · Digite help para ver os comandos.");
  refresh();review();
  return {stop,show(){const latest=option(kind,read());if(workspaceDiff(latest,files).length){files=latest;lastEdit=0;undo=[];output("Arquivos atualizados pelo editor.")}refresh()},
    saved(raw){base=option(kind,raw);syncMeta();output("Versão salva · "+systemStats(base))},
    issues(){return review().notes}
  };
}
