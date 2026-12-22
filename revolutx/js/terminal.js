// The shell only sees the current project's text files. It never evaluates the
// command line as code, follows system paths or shares state between dialogs.
import {fileText,parseFiles,pathAllowed,inspectFiles,maxWorkspace,fileLimit} from "./workspace.js";
const fmt = n => n.toLocaleString("pt-BR");
const fail = text => { throw new Error(text); };
const redirect=Symbol("redirect"),appendTo=Symbol("append");
const help = [
  "Arquivos   pwd · ls · tree · cd pasta · cat nome · head nome · tail nome",
  "Busca      find termo · grep texto [arquivo] · wc nome · diff [nome]",
  "Edição     touch nome · cp de para · mv de para · rm nome · undo",
  'Texto      echo "Olá" > nota.txt · echo "outra linha" >> nota.txt',
  "Projeto    open nome · check · fix · deps · json nome · status · clear",
  "Execução   python main.py · python -c 'print(3*7)' · test [teste.py] · test all",
  "Crie pastas ao salvar um caminho como src/dados.json. Use aspas para espaços.",
  "Os comandos atuam no projeto aberto. Salvar cria uma versão. Não há shell do sistema.",
].join("\n");
function words(line) {
  if(typeof line !== "string" || line.length>1500 || /[\0\r\n]/.test(line)) fail("Digite um comando de cada vez.");
  const args = [];
  let value="",quote="",active=false;
  const push=()=>{if(active) args.push(value);active=false;value=""};
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(quote){
      if(c===quote){quote="";continue}
      if(c==="\\" && line[i+1]===quote){value+=line[++i];continue}
      value+=c;
    }else if(c==="'"||c==='"'){quote=c;active=true}
    else if(/\s/.test(c))push();
    else if(c===">"){push();args.push(line[i+1]===">"?(i++,appendTo):redirect)}
    else if(/[|;&`<$]/.test(c))fail("Use aspas para texto. O terminal aceita um comando por vez.");
    else {active=true;value+=c}
  }
  if(quote)fail("Feche as aspas.");
  push();return args;
}
function resolve(cwd,arg){
  if(!arg || /[^a-zA-Z0-9_./-]/.test(arg) || arg.includes("//"))fail("Caminho inválido.");
  const parts=arg.startsWith("/")?[]:cwd.split("/").filter(Boolean);
  for(const part of arg.split("/")){
    if(!part || part===".")continue;
    if(part===".."){
      if(!parts.length)fail("O caminho sai do projeto.");
      parts.pop();
    }else parts.push(part);
  }
  return parts.join("/");
}
export function workspaceDiff(files,base){
  const a=new Map(base.map(f=>[f.path,f.content])), b=new Map(files.map(f=>[f.path,f.content]));
  return [...new Set([...a.keys(),...b.keys()])].flatMap(path=>{
    if(a.get(path)===b.get(path))return [];
    const change=!a.has(path)?"+":!b.has(path)?"−":"~";
    const delta=(b.get(path)?.length||0)-(a.get(path)?.length||0);
    return [change+" "+path+"  ("+(delta>0?"+":"")+fmt(delta)+" car.)"];
  });
}
// Compare one bounded hunk without allocating a quadratic line matrix.
function fileDiff(name, files, base) {
  const a = base.find(f => f.path === name);
  const b = files.find(f => f.path === name);
  if (!a && !b) fail("Arquivo ausente · " + name);
  if (a?.content === b?.content) return "Sem alterações em " + name;
  const old = a ? a.content.split("\n") : [], now = b ? b.content.split("\n") : [];
  let i = 0, left = old.length, right = now.length;
  while (i < left && i < right && old[i] === now[i]) i++;
  while (left > i && right > i && old[left - 1] === now[right - 1]) { left--; right--; }
  const lines = [name + " · a partir da linha " + (i + 1)];
  for (const [rows, end, sign] of [[old, left, "-"], [now, right, "+"]]) {
    for (let j = i; j < Math.min(end, i + 40); j++) {
      const value = rows[j];
      lines.push(sign + " " + (j + 1) + "  " + (value.length > 360 ? value.slice(0, 360) + "…" : value));
    }
    if (end - i > 40) lines.push("… mais " + (end - i - 40) + " linhas");
  }
  return lines.join("\n");
}
const isTest = f => /(^|\/)(test_\w+|test|teste|\w+_test)\.py$/.test(f.path);
export function systemStats(files){
  return files.length+"/"+fileLimit+" arquivos · "+fmt(fileText(files).length)+"/"+fmt(maxWorkspace)+" car.";
}
export function checkProject(files) {
  const notes=inspectFiles(files);
  const count=files.filter(f=>/\.html$/i.test(f.path)).length;
  const disabled=files.some(f=>/\.[jt]sx?$/i.test(f.path)||(/\.html$/i.test(f.path)&&/<script\b/i.test(f.content)));
  return {notes, text:[systemStats(files),...notes.map(n=>"! "+n),...(!notes.length?["Estrutura conferida. Nenhuma pendência nas verificações locais."]:[]),
    count?count+(count===1?" página HTML":" páginas HTML")+" · prévia isolada":"",disabled?"Scripts do site não são executados na prévia.":"", "Esta conferência não compila nem executa programas."].filter(Boolean).join("\n")};
}
export function listDependencies(files){
  const libs=new Set(), local=new Set(files.map(f=>f.path));
  for(const f of files){
    if(/\.py$/i.test(f.path)){
      for(const m of f.content.matchAll(/^[ \t]*(?:import|from)\s+([a-zA-Z_]\w*)/gm)){
        const name=m[1], place=local.has(name+".py")?"módulo do projeto":/^(numpy|sympy|scipy|mpmath)$/.test(name)?"pacote científico opcional":/^(math|time|random|string|operator|itertools|collections|re)$/.test(name)?"Python básico":"verifique a disponibilidade";
        libs.add(name+" · "+place)
      }
    }
    if(/(^|\/)package\.json$/.test(f.path)){
      try {
        const j=JSON.parse(f.content);
        for(const name of [...Object.keys(j.dependencies||{}),...Object.keys(j.devDependencies||{})].slice(0,30)){
          if(/^[a-zA-Z0-9@_./-]{1,100}$/.test(name)) libs.add(name+" · requer Node externo");
        }
      }catch{libs.add(f.path+" · JSON inválido")}
    }
  }
  return [...libs].slice(0,40).join("\n")||"Sem importações Python ou dependências de package.json identificadas.";
}
export function repairPages(files){
  return files.map(f=>{
    if(!/\.html$/i.test(f.path)||!/<html\b/i.test(f.content)||!/<body\b/i.test(f.content)||/<(?:script|template|noscript|textarea)\b|<!--/i.test(f.content))return f;
    let html=f.content;
    if(!/name\s*=\s*["']?viewport/i.test(html)) {
      const tag='<meta name="viewport" content="width=device-width,initial-scale=1">';
      html=/<head\b[^>]*>/i.test(html)?html.replace(/<head\b[^>]*>/i,'$&'+tag):html.replace(/<html\b[^>]*>/i,'$&<head>'+tag+'</head>')
    }
    if(!/<\/body\s*>/i.test(html))html=/<\/html\s*>/i.test(html)?html.replace(/<\/html\s*>/i,"</body>$&"):html+"\n</body>";
    if(!/<\/html\s*>/i.test(html))html+="\n</html>";
    return {...f,content:html};
  })
}
export function terminal(line,files,cwd="",base=files){
  const [op,...args]=words(line);
  const operators=args.filter(a=>typeof a==="symbol");
  if(typeof op==="symbol" || (operators.length && (op!=="echo" || operators.length!==1)))fail("Use > ou >> somente com echo.");
  const text=t=>({text:t});
  const argsOK=(min,max=min)=>{if(args.length<min||args.length>max)fail("Confira os parâmetros com help.")};
  const path=a=>{const p=resolve(cwd,a);if(!pathAllowed(p))fail("Use um caminho de arquivo permitido dentro do projeto.");return p};
  const get=a=>{const name=path(a);return files.find(f=>f.path===name)||fail("Arquivo ausente · "+name)};
  const directory=arg=>{const d=resolve(cwd,arg);if(d&&!files.some(f=>f.path.startsWith(d+"/")))fail("Pasta ausente · "+d);return d};
  const change=(next,msg,entry="",confirm="")=>{
    if(!next.length)fail("Mantenha pelo menos um arquivo.");
    if(next.some(f=>/^@@file\b/m.test(f.content)))fail("O marcador @@file é reservado.");
    const checked=parseFiles(fileText(next),true);
    if(checked.length!==next.length||checked.some((f,i)=>f.content!==next[i].content))fail("Não foi possível preservar o formato.");
    return {next:checked,text:msg,entry,confirm}
  };
  const write=(name,s,append=false)=>{
    const prior=files.find(f=>f.path===name);
    const file={path:name,content:append&&prior?prior.content+s:s};
    return change(prior?files.map(f=>f===prior?file:f):[...files,file],name+" · "+fmt(file.content.length)+" car.",name,prior&&!append&&prior.content!==s?"Substituir o conteúdo de "+name+" nesta edição?":"");
  };
  switch(op){
    case undefined:case "help":case "ajuda":return text(help);
    case "clear":case "limpar":return {clear:true};
    case "pwd":return text("/"+cwd);
    case "cd":{argsOK(0,1);const dir=directory(args[0]||"/");return {cwd:dir,text:"/"+dir}}
    case "ls":case "tree":case "arquivos":{
      argsOK(0,1);const d=directory(args[0]||"."), prefix=d?d+"/":"";
      const paths=files.filter(f=>f.path.startsWith(prefix)).map(f=>f.path.slice(prefix.length));
      return text([...new Set(paths.map(path=>op==="tree"?path:path.replace(/\/.*/,"/")))].sort().join("\n"));
    }
    case "head":case "tail":case "cat":case "ver":case "wc":{
      argsOK(1);const {content,path:p}=get(args[0]),rows=content.split("\n");
      if(op==="wc")return text(p+" · "+(content?rows.length-(content.endsWith("\n")?1:0):0)+" linhas · "+(content.match(/\S+/g)||[]).length+" palavras · "+new TextEncoder().encode(content).length+" bytes");
      return text(op==="head"?rows.slice(0,10).join("\n"):op==="tail"?rows.slice(-10).join("\n"):content||"(vazio)")
    }
    case "find":case "grep":{
      argsOK(1,op==="grep"?2:1);if(!args[0])fail("Informe um termo.");
      const needle=args[0].toLowerCase(), results=[];
      for(const f of args[1]?[get(args[1])]:files.filter(f=>!cwd||f.path.startsWith(cwd+"/"))){
        if(op==="find"){if(f.path.toLowerCase().includes(needle))results.push(f.path)}
        else for(const [i,s] of f.content.split("\n").entries()){
          if(s.toLowerCase().includes(needle))results.push(f.path+":"+(i+1)+"  "+s.slice(0,240));
          if(results.length>=80)break;
        }
        if(results.length>=80)break;
      }
      return text(results.join("\n")||"Nenhum resultado.")
    }
    case "touch":{argsOK(1);const name=path(args[0]);return files.some(f=>f.path===name)?text("Arquivo já existe."):write(name,"")}
    case "echo":{
      const i=args.findIndex(x=>typeof x==="symbol");
      if(i===-1)return text(args.join(" "));
      if(i!==args.length-2)fail("Use echo \"texto\" > arquivo.txt");
      return write(path(args.at(-1)),args.slice(0,i).join(" ")+"\n",args[i]===appendTo);
    }
    case "cp":case "mv":{
      argsOK(2);const f=get(args[0]), dest=path(args[1]);
      if(files.some(s=>s.path===dest))fail("O destino já existe.");
      const copy={...f,path:dest};
      return change(op==="mv"?files.map(t=>t===f?copy:t):[...files,copy],f.path+" → "+dest,dest);
    }
    case "rm":{
      argsOK(1);const f=get(args[0]);
      return change(files.filter(t=>t!==f),"Removido · "+f.path,"","Remover "+f.path+" desta edição?");
    }
    case "undo":case "desfazer":return {undo:true};
    case "check":case "conferir": return {...checkProject(files),checked:true};
    case "fix":{argsOK(0);const next=repairPages(files),diff=workspaceDiff(next,files);return !diff.length?text("Sem correções automáticas disponíveis. Use check para revisar."):change(next,diff.join("\n")+"\n"+checkProject(next).text,"","Ajustar viewport e fechamentos HTML nestes arquivos?\n"+diff.join("\n"))}
    case "deps":return text(listDependencies(files));
    case "status":return text(systemStats(files)+"\n"+workspaceDiff(files,base).length+" alterações desde a versão aberta.");
    case "diff":{
      argsOK(0,1);
      return args.length ? text(fileDiff(path(args[0]),files,base))
        : text(workspaceDiff(files,base).join("\n")||"Sem alterações desde a versão aberta.");
    }
    case "json":{
      argsOK(1);
      const file = get(args[0]);
      try {
        const parsed = JSON.parse(file.content);
        const type = Array.isArray(parsed) ? "lista com " + parsed.length + " itens" :
          parsed === null ? "null" : typeof parsed === "object" ? "objeto" : typeof parsed;
        return text(file.path + " · JSON válido · " + type);
      } catch { fail("JSON inválido em " + file.path + ". Confira aspas, vírgulas e chaves."); }
    }
    case "open":case "abrir":{argsOK(1);return {open:get(args[0]).path}}
    case "python":case "python3":case "run":case "test":{
      if(op!=="test" && args[0]==="-c" && args.length===2) return {program:{path:"<linha>",content:args[1]}};
      argsOK(0,1);
      if (op === "test" && args[0] === "all") {
        const suite = files.filter(isTest);
        if (!suite.length) fail("Nenhum teste encontrado. Crie um arquivo como test_exemplo.py.");
        if (suite.some(f => !f.content.trim())) fail("Há um teste vazio. Preencha o arquivo antes de executar.");
        return {suite};
      }
      const f=args.length?get(args[0]):op==="test"?files.find(isTest):files.find(f=>f.path==="main.py")||files.find(f=>f.path.endsWith(".py"));
      if(!f&&op==="test")return {...checkProject(files),checked:true};
      if(!f||!f.path.endsWith(".py")||!f.content.trim())fail("Escolha um arquivo .py com código.");
      return {program:f}
    }
    default:fail("Comando indisponível. Digite help para ver as opções locais.");
  }
}
