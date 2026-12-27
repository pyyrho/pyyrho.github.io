import {checkProject,terminal} from "./terminal.js";
import { esc, icon } from "./icons.js";
import { formats, validKind, maxSource, extractProject } from "./projects.js";
import {
  parseFiles,
  partialText,
  previewPage,
  joinDraft,
  incomplete,
} from "./workspace.js";
import { showSite } from "./project-sandbox.js";
import { specFrom, widget } from "./adaptive.js";
const fmt = (v) => v.toLocaleString("pt-BR");
const isWeb = (k) => ["site", "workspace"].includes(k);
function names(k, raw) {
  if (k === "workspace") {
    try {
      return parseFiles(raw, true);
    } catch {
      // The final header often arrives in two streaming chunks.
      const boundary = raw.lastIndexOf("\n@@");
      if(boundary>0&& !raw.slice(boundary+1).includes("\n")){
        try{return parseFiles(raw.slice(0,boundary),true)}catch{}
      }
      return [];
    }
  }
  const name =
    k === "site"
      ? "index.html"
      : k === "python" || k === "science"
        ? "main.py"
        : "projeto." + formats[k].ext;
  return [{ path: name, content: raw }];
}
function htmlSource(k, raw) {
  if (k === "site") return raw;
  if (k === "workspace") return previewPage(names(k, raw));
  return "";
}
const frame = `<div class="rx-screen" inert aria-hidden="true"></div>`;
const supported=k=>isWeb(k)||k==="python";
function reportFiles(k,files){
  if(!supported(k)||!files.length)return "";
  const {notes,text}=checkProject(files);
  const list=terminal("tree",files).text;
  return '<details class="pc-report"><summary>'+icon("terminal",15)+' '+(notes.length?notes.length+" pontos para revisar":"Verificação local")+'</summary><pre>'+esc("$ tree\n"+list+"\n$ check\n"+text)+'</pre></details>';
}
export function deskView(k, source) {
  const files = names(k, source);
  const visual = k === "visual" && specFrom(source);
  if (visual && visual.type === "chart") return widget(visual);
  if (!isWeb(k) && k !== "python" && k !== "science") return "";
  const html = htmlSource(k, source);
  return `<div class="rx-desk rx-saved"><div class="rx-deskhead"><div class="rx-kicker">${icon("folder", 16)} Estúdio</div><span>Versão salva</span></div>${html ? frame : `<pre>${esc((files[0]?.content || "").split("\n").slice(0, 5).join("\n").slice(0, 340))}</pre>`}<div class="rx-workrow">${icon("code", 15)}<span>${esc(files[0]?.path || "Projeto")}${files.length > 1 ? " + " + (files.length - 1) : ""}</span><span>${fmt(source.length)} car.</span></div>${reportFiles(k,files)}</div>`;
}
export function liveDesk(k) {
  if(supported(k)){
    return `<section class="rx-desk rx-live pc-live"><div class="rx-deskhead"><div class="rx-kicker">${icon("monitor",16)} Computador local</div><span class="pc-stream">Ao vivo</span></div>
    <div class="pc-live-tabs">${isWeb(k)?'<button type="button" data-follow="preview">Prévia</button>':""}<button type="button" data-follow="code">Código</button><button type="button" data-follow="trace">Terminal</button><button type="button" data-follow="expand" aria-label="Ampliar área de trabalho">${icon("expand",15)}</button></div>
    <div class="rx-workrow">${icon("code",16)}<span data-current>Preparando projeto…</span><span data-size></span></div>
    <select aria-label="Arquivo em andamento" hidden></select>${isWeb(k)?frame:""}<pre tabindex="0" hidden></pre>
    <div class="rx-workrow rx-persist">${icon("check",15)}<span data-saved>O rascunho será salvo neste aparelho</span></div></section>`;
  }
  return `<section class="rx-desk rx-live"><div class="rx-deskhead"><div class="rx-kicker">${icon("folder", 16)} Estúdio</div><span>${esc(formats[k].name)}</span></div><div class="rx-workrow">${icon("code", 16)}<span data-current>Preparando projeto…</span><span data-size></span></div>${isWeb(k) ? frame : ""}<pre hidden></pre><div class="rx-workrow rx-persist">${icon("check", 15)}<span data-saved>O rascunho será salvo neste aparelho</span></div></section>`;
}
export function showSaved(desk, request) {
  const label = desk?.querySelector("[data-saved]");
  if (!label) return;
  const text = request.draftError
    ? "Não foi possível salvar o rascunho."
    : request.savedCount
      ? "Rascunho local · " +
        fmt(request.savedCount) +
        (request.savedCount === 1 ? " caractere" : " caracteres")
      : request.text
        ? "Salvando rascunho…"
        : "Aguardando conteúdo";
  if (label.textContent !== text) label.textContent = text;
}
export function paintDesk(node, request) {
  const desk = node.querySelector(".rx-live");
  if (!desk) return;
  const k = request.creation,
    raw = partialText(request.text),
    files = names(k, raw);
  const put = (q, text) => {
    const target = desk.querySelector(q);
    if (target.textContent !== text) target.textContent = text;
  };
  showSaved(desk, request);
  if (!raw.trim() && !supported(k)) return;
  put("[data-current]", files.at(-1)?.path || "Lendo arquivos…");
  put(
    "[data-size]",
    (files.length > 1 ? files.length + " arquivos · " : "") +
      fmt(raw.split("\n").length) +
      (raw.includes("\n") ? " linhas" : " linha"),
  );
  const area = desk.querySelector(".rx-screen"),
    code = desk.querySelector("pre");
  let html = htmlSource(k, raw);
  if(supported(k)){
    const active=request.follow || (isWeb(k)?"preview":"code");
    const select=desk.querySelector("select");
    desk.classList.toggle("pc-tall",!!request.expanded);
    desk.querySelectorAll("[data-follow]").forEach(b=>{
      const mode=b.dataset.follow;
      b.setAttribute("aria-pressed",String(mode==="expand"?!!request.expanded:mode===active));
      b.onclick=()=>{
        if(mode==="expand")request.expanded=!request.expanded;
        else {request.follow=mode;request.followPath="";}
        paintDesk(node,request);
      };
    });
    const choices=files.filter(f=>active==="code"||/\.html$/i.test(f.path));
    const key=active+":"+choices.map(f=>f.path).join(",");
    if(select.dataset.choices!==key){
      select.dataset.choices=key;
      select.replaceChildren(new Option(active==="code"?"Seguir arquivo atual":"Página inicial",""),...choices.map(f=>new Option(f.path,f.path)));
    }
    select.hidden=active==="trace"||choices.length<2;
    select.value=request.followPath||"";
    select.onchange=()=>{request.followPath=select.value;paintDesk(node,request)};
    const file=files.find(f=>f.path===request.followPath)||files.at(-1);
    const fallback=files.at(-1)?.path || "Recebendo arquivos…";
    put("[data-current]",raw.trim()?active==="code"&&file?file.path:fallback:"Preparando projeto…");
    if(!raw.trim())put("[data-size]","");
    if(active==="preview"&&request.followPath&&files.length)html=previewPage(files,request.followPath);
    const ready=!!(active==="preview"&&area&&/<body\b[^>]*>[\s\S]*\S/i.test(html));
    if(area)area.hidden=!ready;
    code.hidden=ready;
    if(!ready){
      let value;
      if(active==="trace"){
        value=files.length ? "$ tree\n"+terminal("tree",files).text+"\n\n$ wc "+files.at(-1).path+"\n"+terminal("wc "+files.at(-1).path,files).text+"\n\n$ check  ·  rascunho em andamento\n"+checkProject(files).text:"Aguardando o primeiro arquivo…";
      }else value=(file?.content||raw||"Aguardando os primeiros trechos…");
      if(code.textContent!==value){
        const follow=code.scrollHeight-code.scrollTop-code.clientHeight<32;
        code.textContent=value;
        if(follow&&!request.followPath&&active!=="trace")code.scrollTop=code.scrollHeight;
      }
    }else if(!area.firstElementChild||request.previewPath!==request.followPath||
      (request.previewSource!==html&&performance.now()-(request.lastPreview||0)>520)){
      showSite(area,html);area.querySelector("iframe").tabIndex=-1;
      request.lastPreview=performance.now();request.previewPath=request.followPath;request.previewSource=html;
    }
    return;
  }
  if (area && /<body\b[^>]*>[\s\S]*\S/i.test(html)) {
    code.hidden = true;
    if (
      !area.firstElementChild ||
      performance.now() - (request.lastPreview || 0) > 750
    ) {
      showSite(area, html);
      area.querySelector("iframe").tabIndex = -1;
      request.lastPreview = performance.now();
    }
  } else {
    code.hidden = false;
    code.textContent = (files.at(-1)?.content || raw)
      .slice(-420)
      .split("\n")
      .slice(-5)
      .join("\n");
  }
}
let observer;
export function attachPreviews(root, read) {
  observer?.disconnect();
  const attach = (box) => {
    if (!box.isConnected || box.firstElementChild) return;
    const key = box.closest("[data-message]")?.dataset.message,
      m = read(key);
    if (!m?.source || !isWeb(m.projectKind)) return;
    showSite(box, htmlSource(m.projectKind, m.source));
    box.querySelector("iframe").tabIndex = -1;
  };
  const boxes = root.querySelectorAll(".rx-saved .rx-screen");
  if (!boxes.length) return;
  if (!globalThis.IntersectionObserver) {
    Array.from(boxes).slice(-2).forEach(attach);
    return;
  }
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) attach(entry.target);
        else entry.target.replaceChildren();
      }
    },
    { rootMargin: "400px" },
  );
  boxes.forEach((box) => observer.observe(box));
}
export function paused(m) {
  return (
    m?.role === "assistant" &&
    m.interrupted &&
    validKind(m.projectKind) &&
    typeof m.text === "string" &&
    m.text.trim() &&
    m.text.length <= maxSource + 1000
  );
}
export function resumable(messages) {
  const last = messages.at(-1);
  if (paused(last)) return last;
  if (last?.role !== "user" || !last.resumeOf) return null;
  const previous = messages.at(-2);
  return paused(previous) &&
    previous.id === last.resumeOf &&
    previous.projectKind === last.creation &&
    previous.thread === last.thread
    ? previous
    : null;
}
// Recovery is restricted to the most recent project request, and never
// concatenates the streamed prefix with the same prefix from the server.
export function recoveryTarget(list, now = Date.now()) {
  const last = list.at(-1);
  const draft = paused(last) ? last : null;
  if (draft && !["stream", "connection", "stopped"].includes(draft.pauseReason))
    return null;
  const turn = draft ? list.at(-2) : last;
  if (
    turn?.role !== "user" ||
    !validKind(turn.creation) ||
    !turn.id ||
    !turn.thread ||
    !Number.isFinite(turn.time) ||
    now - turn.time >= 15 * 60000 ||
    now < turn.time - 60000
  )
    return null;
  if (
    draft &&
    (draft.turnId !== turn.id ||
      draft.thread !== turn.thread ||
      draft.projectKind !== turn.creation)
  )
    return null;
  const prior = turn.resumeOf ? list.at(draft ? -3 : -2) : null;
  if (
    turn.resumeOf &&
    (!paused(prior) ||
      prior.id !== turn.resumeOf ||
      prior.thread !== turn.thread ||
      prior.projectKind !== turn.creation)
  )
    return null;
  return { turn, draft, prior };
}
export function recoverText(target, answer) {
  const { turn, prior, draft } = target;
  if (
    typeof answer !== "string" ||
    !answer.trim() ||
    answer.length > maxSource + 1000
  )
    return null;
  const text = prior ? joinDraft(prior.text, answer) : answer;
  const source = extractProject(turn.creation, text);
  if (
    !source &&
    (!incomplete(turn.creation, text) ||
      (draft &&
        (!text.startsWith(draft.text) || text.length <= draft.text.length)) ||
      (prior && text.length <= prior.text.length))
  )
    return null;
  return { text, source };
}
export function recoveryButton(target) {
  return (
    '<div class="rx-recover"><button type="button" class="outline" data-act="project-recover" data-id="' +
    esc(target.turn.id) +
    '">' +
    icon("refresh", 16) +
    "Recuperar resposta</button><small>Se a resposta estiver pronta, você pode recuperá-la até 15 minutos após o pedido, sem usar outra mensagem.</small></div>"
  );
}
export function pauseView(m, canResume, recover = "") {
  const reason =
    {
      stopped: "Você parou a geração.",
      limit: "O plano atingiu o limite de mensagens.",
      connection: "A resposta foi interrompida.",
      stream: "A conversa foi fechada durante a geração.",
      length: "A resposta terminou antes do fim do arquivo.",
    }[m.pauseReason] || "A criação foi interrompida.";
  const raw = partialText(m.text);
  const files = names(m.projectKind, raw);
  const file = files.at(-1)?.path;
  const progress = files.length > 1 ? files.length + " arquivos · " : "";
  const detail = file
    ? "<span>" + icon("code", 15) + " " + esc(file) + "</span>"
    : "";

  return `<section class="rx-pause"><div class="rx-kicker">${icon("folder", 16)} ${esc(formats[m.projectKind].name)}</div><div class="rx-visual-title">Rascunho preservado</div><div class="rx-workrow">${detail}<span>${progress}${fmt(raw.length)} car.</span></div><small>${esc(reason)}</small>${reportFiles(m.projectKind,files)}${recover}<details><summary>Ver conteúdo parcial</summary><pre>${esc(partialText(m.text))}</pre></details>${canResume ? '<button class="primary" type="button" data-act="project-resume" data-id="' + esc(m.id) + '">' + icon("play", 16) + 'Continuar projeto</button><small>Usa um pedido do plano.</small><details class="rx-batch"><summary>Continuar em etapas</summary><p>Se o arquivo ainda estiver incompleto, o RevolutX pode continuar por até 3 mensagens do seu plano. Mantenha esta conversa aberta. Você pode parar a geração a qualquer momento.</p><button type="button" class="outline" data-act="project-batch" data-id="' + esc(m.id) + '">Usar até 3 mensagens</button></details>' : ""}</section>`;
}
export function draftRecord(r) {
  return {
    role: "assistant",
    interrupted: true,
    projectKind: r.creation,
    pauseReason: "stream",
    turnId: r.turnId,
    text: r.text,
    sources: r.sources || [],
    thread: r.cid,
    time: r.draftTime,
  };
}
export function persistProgress(r, store, update = () => {}) {
  if (!r.creation) return;
  r.draftTime = store
    .all("msg")
    .reduce(
      (time, m) => (m.thread === r.cid ? Math.max(time, m.time + 1) : time),
      Date.now(),
    );
  let last = 0,
    savedText = "",
    pending = null,
    closed = false,
    timer,
    urgent = false;
  // Keep at most one IndexedDB write in flight. Also save the trailing chunk
  // if streaming stops for a while and drain it when the tab loses visibility.
  const save = (force = false) => {
    if (
      closed ||
      r.scope !== store.scope ||
      !store.own("thread", r.cid) ||
      !r.text.trim() ||
      r.text.length > maxSource + 1000 ||
      r.text === savedText
    )
      return;
    if (pending) {
      urgent ||= force;
      return;
    }
    // Coalesce token bursts, but persist isolated chunks immediately.
    const interval = Math.min(480, 100 + Math.floor(r.text.length / 90));
    const delay = last + interval - Date.now();
    if (!force && delay > 0) {
      timer ??= setTimeout(() => {
        timer = undefined;
        save();
      }, delay);
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    last = Date.now();
    const data = draftRecord(r);
    // Interim records stay local. Explicit stops and completed versions are
    // synchronized separately, using the same key after this write finishes.
    pending = store
      .write("msg", r.session, data, true)
      .then(() => {
        savedText = data.text;
        r.savedCount = savedText.length;
        r.draftError = false;
      })
      .catch(() => {
        r.draftError = true;
      })
      .finally(() => {
        pending = null;
        const immediate = urgent;
        urgent = false;
        if (!closed && r.scope === store.scope) {
          if (r.text !== data.text) save(immediate);
          update();
        }
      });
  };
  const hide = () => {
    if (document.hidden) save(true);
  };
  const leave = () => save(true);
  document.addEventListener("visibilitychange", hide);
  window.addEventListener("pagehide", leave);
  r.checkpoint = save;
  r.flushDraft = async () => {
    closed = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", hide);
    window.removeEventListener("pagehide", leave);
    await pending;
  };
}
