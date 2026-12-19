import { asset } from "./project-files.js";

// Inert parsing first. Even the sanitized page runs in a separate opaque origin
// with scripting, forms, nested navigation, downloads and network disabled.
export function showSite(container, source) {
  const t = document.createElement("template");
  t.innerHTML = source;
  const tags = new Set(
    "title style header footer nav aside article section main h1 h2 h3 h4 h5 h6 p div span small b strong em i u a img figure figcaption picture label time address cite ul ol li dl dt dd table caption tbody thead tfoot tr th td br hr q blockquote pre code abbr del ins details summary button input select option textarea fieldset legend output form progress meter dialog search mark sup sub kbd samp ruby rt wbr bdi bdo s var svg g rect circle ellipse polygon path polyline line text tspan defs lineargradient radialgradient stop clippath mask pattern".split(
      " ",
    ),
  );
  for (const e of t.content.querySelectorAll("*")) {
    if (!tags.has(e.localName.toLowerCase())) {
      e.remove();
      continue;
    }
    for (const { name, value } of [...e.attributes]) {
      if (name === "href" && e.localName === "a" && /^#[\w-]+$/.test(value))
        continue;
      if (
        name === "src" &&
        e.localName === "img" &&
        /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)
      )
        continue;
      if (
        !/^(?:class|id|role|aria-[\w-]+|data-[\w-]+|alt|style|lang|dir|title|open|for|disabled|checked|selected|placeholder|rows|cols|colspan|rowspan|value|min|max|step|width|height|type|hidden|tabindex|viewbox|preserveaspectratio|d|r|rx|ry|cx|cy|[xy][12]?|points|offset|fill|fill-opacity|stroke|stroke-width|stroke-linecap|stroke-linejoin|opacity|transform|stop-color|stop-opacity|text-anchor|font-size|font-weight|clip-path|mask)$/i.test(
          name,
        )
      )
        e.removeAttribute(name);
    }
    if (
      e.localName === "input" &&
      !["checkbox", "radio", "range", "color", "button", "submit"].includes(
        e.type,
      )
    )
      e.setAttribute("disabled", "");
    if (e.localName === "textarea") e.setAttribute("disabled", "");
  }
  const frame = document.createElement("iframe");
  frame.title = "Prévia isolada do site";
  frame.setAttribute("sandbox", "");
  frame.referrerPolicy = "no-referrer";
  frame.srcdoc =
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html{overflow-wrap:anywhere}img,svg{max-width:100%}</style>' +
    t.innerHTML;
  container.replaceChildren(frame);
}

// Only this fixed bridge runs in the sandboxed frame. User programs run in a
// disposable blob worker behind it. No app globals, cookie access, fetch or DOM.
function bridge() {
  addEventListener(
    "message",
    (e) => {
      if (e.source !== parent || !e.ports.length) return;
      const port = e.ports[0];
      const w = new Worker(
        URL.createObjectURL(
          new Blob([e.data.runtime], { type: "text/javascript" }),
        ),
      );
      w.onerror = () => {
        port.postMessage("O interpretador não pôde iniciar.");
        w.terminate();
      };
      w.onmessage = ({ data }) => {
        if (typeof data === "string") port.postMessage(data.slice(0, 16000));
        w.terminate();
      };
      w.postMessage(e.data.program);
    },
    { once: true },
  );
}
function interpreter() {
  self.onmessage = async ({ data }) => {
    try {
      let out = "";
      const write = (s) => {
        if (out.length + s.length > 15000) throw Error("Saída muito longa.");
        out += s;
      };
      // Files are strings inside a new worker, never URLs or host paths.
      // Only root-level .py modules are exposed. Built-ins stay authoritative.
      const modules = new Map(data.modules);
      Sk.configure({
        output: write,
        execLimit: 4000,
        __future__: Sk.python3,
        inputfun: () => {
          throw Error("Defina os valores no código antes de executar.");
        },
        read: (name) => {
          const file = /^(?:\.\/|src\/lib\/)?([a-zA-Z]\w{0,80}\.py)$/.exec(
            name,
          )?.[1];
          if (
            file &&
            modules.has(file) &&
            ![
              "sys.py",
              "os.py",
              "builtins.py",
              "browser.py",
              "document.py",
              "javascript.py",
            ].includes(file) &&
            !["src/lib/", "src/builtin/"].some((base) =>
              [
                file,
                file.slice(0, -3) + ".js",
                file.slice(0, -3) + "/__init__.py",
              ].some((lib) => Object.hasOwn(Sk.builtinFiles.files, base + lib)),
            )
          )
            return modules.get(file);
          if (
            !/^src\/(?:lib|builtin)\/(?:math|random|time|re|collections|itertools|operator|string|functools|copy|keyword|sys|_collections|_random|__future__)(?:\/__init__)?\.(?:js|py)$/.test(
              name,
            ) ||
            !Object.hasOwn(Sk.builtinFiles.files, name)
          )
            throw Error("Módulo indisponível neste ambiente.");
          return Sk.builtinFiles.files[name];
        },
      });
      try {
        await Sk.misceval.asyncToPromise(() =>
          Sk.importMainWithBody("<projeto>", false, data.code, true),
        );
        postMessage(
          out || "Concluído sem saída. Use print() para exibir um resultado.",
        );
      } catch (err) {
        postMessage((out + "\n" + String(err)).trim().slice(0, 16000));
      }
    } catch (e) {
      postMessage(String(e));
    }
  };
}
let libraries;
export function runPython(program, container, done, files = []) {
  const frame = document.createElement("iframe"),
    { port1, port2 } = new MessageChannel(),
    abort = new AbortController();
  let ended = false,
    timer;
  const finish = (text) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    abort.abort();
    port1.close();
    port2.close();
    frame.remove();
    done(text);
  };
  timer = setTimeout(
    () => finish("Tempo esgotado ao carregar o interpretador."),
    22000,
  );
  (async () => {
    libraries ??= (
      await Promise.all(
        ["skulpt.min.js", "skulpt-stdlib.js"].map(async (path) => {
          const r = await fetch(asset(path), {
            credentials: "omit",
            signal: abort.signal,
          });
          if (!r.ok || r.headers.get("content-type")?.includes("text/html"))
            throw Error();
          return r.text();
        }),
      )
    ).join("\n");
    if (ended) return;
    frame.hidden = true;
    frame.title = "Cálculo isolado";
    frame.setAttribute("sandbox", "allow-scripts");
    port1.onmessage = ({ data }) => finish(data);
    frame.onload = () => {
      if (ended) return;
      clearTimeout(timer);
      timer = setTimeout(
        () => finish("Execução interrompida após 6 segundos."),
        6000,
      );
      frame.contentWindow.postMessage(
        {
          runtime: libraries + "\n;(" + interpreter.toString() + ")();",
          program: {
            code: program,
            modules: files
              .filter(
                (f) =>
                  /^[a-zA-Z]\w{0,80}\.py$/.test(f.path) &&
                  typeof f.content === "string",
              )
              .slice(0, 12)
              .map((f) => [f.path, f.content]),
          },
        },
        "*",
        [port2],
      );
    };
    frame.srcdoc =
      "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'\"><script>(" +
      bridge.toString() +
      ")();<\/script>";
    container.append(frame);
  })().catch(() =>
    finish(
      "Não foi possível abrir o Python. Conecte o aparelho e tente novamente.",
    ),
  );
  return () => finish("Execução interrompida.");
}
