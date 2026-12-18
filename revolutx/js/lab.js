// Optional packages. Never accept URLs or package names from a program.
const files = {
  "mermaid.min.js": [
    "npm/mermaid@11.12.2/dist/",
    "d0830a6c05546e9edb8fe20a8f545f3e0dc7c4c3134d584bad9c13a99d7a71e0",
    2754895,
  ],
  "mpmath-1.3.0-py3-none-any.whl": [
    "pyodide/v0.27.7/full/",
    "5c8b3c27ea61c54b90c56a5adf9ddb07d7c3591b80e9f83d4f03009bba6f5ac5",
    418000,
  ],
  "numpy-2.0.2-cp312-cp312-pyodide_2024_0_wasm32.whl": [
    "pyodide/v0.27.7/full/",
    "ebb61241d962b98b21597d7ce43b67668a6d5bab3acec4fbe958657320d7cd08",
    3061133,
  ],
  "openblas-0.3.26.zip": [
    "pyodide/v0.27.7/full/",
    "787ea9a8a5cd160204388d03324b3b7ce5c9aea14b5680cec987f837e76c5198",
    6117592,
  ],
  "plotly-basic.min.js": [
    "npm/plotly.js-basic-dist-min@3.1.0/",
    "80d756297ee4b5e701cee4e5c88aa52ec822c3ed84fd23bda6e20b03d10492a6",
    1036463,
  ],
  "pyodide-lock.json": [
    "pyodide/v0.27.7/full/",
    "9c45b916001a750f4102fc287494f3eab215909c7535c626a20db80fd6333e2c",
    112205,
  ],
  "pyodide.asm.js": [
    "pyodide/v0.27.7/full/",
    "6b4c90de5b7172873f04f21884d0e9d2274e305fe32116558fe3e4fbe3618d51",
    1255688,
  ],
  "pyodide.asm.wasm": [
    "pyodide/v0.27.7/full/",
    "a50dd1843f805a0b7c45b61037ee0d7b26dfe85efe0e18ef95a34ad24e401f5f",
    10105545,
  ],
  "pyodide.js": [
    "pyodide/v0.27.7/full/",
    "b4cb23a53aba19c221659b9fb40a2f18281d685691dc06647fb0afd0681baf98",
    14913,
  ],
  "python_stdlib.zip": [
    "pyodide/v0.27.7/full/",
    "16611534726e5d8ac2bd8f926410b2dcb8d6f49aa24913463533b457a2115c16",
    2360737,
  ],
  "scipy-1.14.1-cp312-cp312-pyodide_2024_0_wasm32.whl": [
    "pyodide/v0.27.7/full/",
    "997c50a61564a8ce6a56ea98a42e7f4427e5eb98475a73233e83df6a184f415c",
    13477451,
  ],
  "swipl-z3.cjs": [
    "npm/prolog-z3-wasm@0.1.0/dist/",
    "1a15f0b461ca75d6c7b6b6826fcc862cc7c159bdcd913243fdd5397d17f903dd",
    316690,
  ],
  "swipl-z3.data": [
    "npm/prolog-z3-wasm@0.1.0/dist/",
    "df45f41d7ede6268c9cc9684451e7ebbbaa7d4def0a902a740062e64a7daff38",
    3898745,
  ],
  "swipl-z3.wasm": [
    "npm/prolog-z3-wasm@0.1.0/dist/",
    "069d88ee2bdf35b27bc7a9e910a5ccd4e531cd8b83f88275a113b95c04110de8",
    19932912,
  ],
  "sympy-1.13.3-py3-none-any.whl": [
    "pyodide/v0.27.7/full/",
    "f36c07ec53e3992f8d02ea833e4e277c51138791f07b508677dd37ef5c2965dd",
    4119974,
  ],
  "three.core.min.js": [
    "npm/three@0.180.0/build/",
    "61ba0df005b05991361d040d8ff670e1aadfd0ce7aeebd1fdb0725957a8957de",
    381124,
  ],
  "three.module.min.js": [
    "npm/three@0.180.0/build/",
    "e2b5ee6bccd38fd6d8a2428546b83c5f2426d84b152ef82be8055556e3b40eb6",
    338908,
  ],
};

async function dependency(name, signal) {
  const [prefix, digest, size] = files[name],
    url = "https://cdn.jsdelivr.net/" + prefix + name;
  let cache;
  try {
    cache = await caches.open("rx-libraries-v1");
  } catch {}
  for (let i = 0; i < 2; i++) {
    const res =
      i === 0
        ? await cache?.match(url).catch(() => null)
        : await fetch(url, {
            signal,
            credentials: "omit",
            referrerPolicy: "no-referrer",
          });
    if (!res?.ok) continue;
    const bytes = await res.arrayBuffer();
    if (
      bytes.byteLength !== size ||
      Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (x) => x.toString(16).padStart(2, "0"),
      ).join("") !== digest
    ) {
      if (i) throw Error("O pacote não passou na verificação de integridade.");
      await cache?.delete(url).catch(() => {});
      continue;
    }
    if (i) await cache?.put(url, new Response(bytes)).catch(() => {});
    return bytes;
  }
  throw Error("Biblioteca indisponível. Confira sua internet.");
}

function scienceWorker() {
  self.onmessage = async ({ data: { kind, source, assets, modules } }) => {
    let result = "";
    const log = (x) => {
      if (result.length < 15000) result += String(x).slice(0, 15000) + "\n";
    };
    try {
      if (kind === "logic") {
        const Z = await SWIPL({
          noInitialRun: true,
          wasmBinary: new Uint8Array(assets["swipl-z3.wasm"]),
          getPreloadedPackage: () => assets["swipl-z3.data"],
          print: log,
          printErr: log,
        });
        result = "";
        const cfg = Z._Z3_mk_config(),
          ctx = Z._Z3_mk_context(cfg);
        Z._Z3_del_config(cfg);
        const out = Z.ccall(
          "Z3_eval_smtlib2_string",
          "string",
          ["number", "string"],
          [ctx, source],
        );
        log(out);
      } else {
        self.fetch = async (u) => {
          const name = String(u?.url || u)
            .split("/")
            .pop();
          if (!Object.hasOwn(assets, name))
            throw Error("Pacote indisponível. Use import no início da linha.");
          return new Response(assets[name], {
            headers: {
              "Content-Type": name.endsWith(".wasm")
                ? "application/wasm"
                : "application/octet-stream",
            },
          });
        };
        const py = await loadPyodide({
          indexURL: "https://local.invalid/",
          stdout: log,
          stderr: log,
        });
        if (modules.length)
          await py.loadPackage(modules, {
            messageCallback: () => {},
            errorCallback: log,
          });
        const last = await py.runPythonAsync(source);
        if (last !== undefined) log(String(last));
      }
      postMessage(result.trim().slice(0, 16000) || "Concluído sem saída.");
    } catch (e) {
      postMessage((result + "\n" + String(e)).trim().slice(0, 16000));
    }
  };
}

// This function is serialized into an opaque, networkless iframe. A program
// only receives a disposable worker. Declarative charts never receive JS input.
function isolated() {
  addEventListener(
    "message",
    async (e) => {
      if (e.source !== parent || !e.ports.length) return;
      const port = e.ports[0],
        p = e.data;
      const text = (name) => new TextDecoder().decode(p.assets[name]);
      const url = (s) =>
        URL.createObjectURL(new Blob([s], { type: "text/javascript" }));
      const done = (msg) => port.postMessage(String(msg).slice(0, 16000));
      try {
        if (p.kind !== "visual") {
          const names =
            p.kind === "logic"
              ? ["swipl-z3.cjs"]
              : ["pyodide.asm.js", "pyodide.js"];
          const code =
            names.map(text).join("\n;\n") + "\n;(" + p.worker + ")();";
          for (const k of names) delete p.assets[k];
          const w = new Worker(url(code));
          w.onmessage = ({ data }) => {
            w.terminate();
            done(typeof data === "string" ? data : "Saída inválida.");
          };
          w.onerror = (ev) => {
            w.terminate();
            done(
              "Execução interrompida. " +
                (ev.message || "Verifique o suporte a WebAssembly."),
            );
          };
          w.postMessage(p, Object.values(p.assets));
          return;
        }
        const node = document.querySelector("main"),
          v = p.spec;
        const script = (path) =>
          new Promise((ok, fail) => {
            const s = document.createElement("script");
            s.src = url(text(path));
            s.onload = ok;
            s.onerror = () => fail(Error("Biblioteca indisponível."));
            document.head.append(s);
          });
        if (v.type === "diagram") {
          await script("mermaid.min.js");
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            theme: "neutral",
            maxEdges: 150,
            htmlLabels: false,
            flowchart: { htmlLabels: false },
            suppressErrorRendering: true,
          });
          const { svg } = await mermaid.render("design", v.source);
          node.innerHTML = svg;
          for (const el of node.querySelectorAll(
            "a,script,foreignObject,image",
          ))
            el.remove();
        } else if (v.type === "chart") {
          await script("plotly-basic.min.js");
          await Plotly.newPlot(
            node,
            [
              {
                x: v.labels,
                y: v.values,
                type: v.style === "bar" ? "bar" : "scatter",
                mode: "lines+markers",
                marker: { color: "#35669e", size: 8 },
              },
            ],
            {
              margin: { t: 38, b: 64, l: 50, r: 20 },
              title: { text: v.title, font: { size: 15 } },
              xaxis: { automargin: true },
              yaxis: { automargin: true },
            },
            { responsive: true, displayModeBar: false, scrollZoom: false },
          );
        } else {
          const core = url(text("three.core.min.js"));
          const T = await import(
            url(
              text("three.module.min.js").replaceAll(
                "./three.core.min.js",
                core,
              ),
            )
          );
          const scene = new T.Scene(),
            camera = new T.PerspectiveCamera(40, 1, 0.1, 60);
          const canvas = document.createElement("canvas");
          if (!canvas.getContext("webgl2", { antialias: true }))
            throw Error(
              "Ative a aceleração gráfica ou use um aparelho com WebGL 2.",
            );
          const renderer = new T.WebGLRenderer({ canvas, antialias: true });
          renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
          node.append(canvas);
          camera.position.z = 6;
          scene.background = new T.Color(0x131926);
          const group = new T.Group();
          scene.add(group);
          for (const m of v.objects) {
            const g =
              m.form === "cube"
                ? new T.BoxGeometry(1.5, 1.5, 1.5)
                : m.form === "ring"
                  ? new T.TorusGeometry(1.45, 0.09, 20, 96)
                  : m.form === "knot"
                    ? new T.TorusKnotGeometry(0.8, 0.25, 128, 24)
                    : new T.SphereGeometry(1, 48, 32);
            const obj = new T.Mesh(
              g,
              new T.MeshStandardMaterial({
                color: m.color,
                metalness: 0.38,
                roughness: 0.28,
              }),
            );
            obj.position.set(...m.xyz);
            obj.scale.setScalar(m.size);
            if (m.form === "ring") obj.rotation.x = 1.1;
            group.add(obj);
          }
          scene.add(new T.HemisphereLight(0xe5eaff, 0x664466, 1.5));
          const sun = new T.DirectionalLight(0xffecdc, 3.5);
          sun.position.set(4, 4, 2);
          scene.add(sun);
          const edge = new T.DirectionalLight(0x8cc9ff, 3);
          edge.position.set(-2, 1, -2);
          scene.add(edge);
          const draw = () => renderer.render(scene, camera);
          const resize = () => {
            camera.aspect = node.clientWidth / Math.max(node.clientHeight, 1);
            camera.position.z = 6 / Math.max(0.05, Math.min(1, camera.aspect));
            camera.updateProjectionMatrix();
            renderer.setSize(node.clientWidth, node.clientHeight);
            draw();
          };
          new ResizeObserver(resize).observe(node);
          resize();
          let start = performance.now(),
            playing = !matchMedia("(prefers-reduced-motion: reduce)").matches,
            last;
          const btn = document.createElement("button");
          document.body.append(btn);
          btn.style =
            "position:absolute;top:12px;right:12px;border:0;border-radius:22px;padding:12px 17px;background:#f8f8fa;color:#17181a";
          const label = () => (btn.textContent = playing ? "Pausar" : "Girar");
          label();
          const tick = (t) => {
            if (!playing) return;
            group.rotation.y += Math.min(
              0.055,
              Math.max(0, t - start) * 0.0008,
            );
            group.rotation.x = 0.35 * Math.sin(t * 0.00072);
            start = t;
            draw();
            requestAnimationFrame(tick);
          };
          if (playing) requestAnimationFrame(tick);
          btn.onclick = () => {
            playing = !playing;
            label();
            if (playing) requestAnimationFrame(tick);
          };
          canvas.style.touchAction = "none";
          canvas.onpointerdown = (e) => {
            playing = false;
            label();
            last = e;
            canvas.setPointerCapture(e.pointerId);
          };
          canvas.onpointermove = (e) => {
            if (last && canvas.hasPointerCapture(e.pointerId)) {
              group.rotation.y += (e.clientX - last.clientX) * 0.015;
              group.rotation.x += (e.clientY - last.clientY) * 0.015;
              last = e;
              draw();
            }
          };
        }
        done("");
      } catch (err) {
        done(
          "Não foi possível renderizar. " +
            String(err.message || err).slice(0, 320),
        );
      }
    },
    { once: true },
  );
}

export function runLab(kind, source, container, done, spec) {
  const frame = document.createElement("iframe"),
    { port1, port2 } = new MessageChannel(),
    abort = new AbortController(),
    out = container.querySelector("pre");
  let ended = false,
    timer;
  const finish = (msg) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    abort.abort();
    port1.close();
    port2.close();
    if (msg || kind !== "visual") frame.remove();
    else {
      frame.hidden = false;
      out.hidden = true;
    }
    done(msg);
  };
  timer = setTimeout(
    () => finish("Tempo de download esgotado. Tente novamente."),
    120000,
  );
  (async () => {
    const modules = ["sympy", "numpy", "scipy", "mpmath"].filter((k) =>
      new RegExp(
        "\\b(?:from|import)\\s+(?:[\\w.]+(?:\\s+as\\s+\\w+)?\\s*,\\s*)*" +
          k +
          "\\b",
      ).test(source),
    );
    const needed = new Set(modules);
    if (needed.has("sympy")) needed.add("mpmath");
    if (needed.has("scipy")) {
      needed.add("numpy");
      needed.add("openblas");
    }
    const names = Object.keys(files).filter((name) =>
      kind === "logic"
        ? name.startsWith("swipl-")
        : kind === "visual"
          ? name.startsWith(
              { diagram: "mermaid", chart: "plotly", scene: "three" }[
                spec.type
              ],
            )
          : /^(pyodide|python_stdlib)/.test(name) ||
            needed.has(name.split("-")[0]),
    );
    const assets = {};
    let count = 0;
    const total = Math.ceil(
      names.reduce((v, k) => v + files[k][2], 0) / 1048576,
    );
    if (!globalThis.crypto?.subtle)
      throw Error("Abra o estúdio em uma conexão segura.");
    const progress = () =>
      (out.textContent =
        "Preparando " +
        count +
        "/" +
        names.length +
        " pacotes · até " +
        total +
        " MB no primeiro uso…");
    progress();
    for (const name of names) {
      assets[name] = await dependency(name, abort.signal);
      if (ended) return;
      count++;
      progress();
    }
    out.textContent = "Executando…";
    clearTimeout(timer);
    timer = setTimeout(
      () => finish("Execução interrompida após 30 segundos."),
      30000,
    );
    frame.hidden = kind !== "visual";
    frame.title =
      kind === "visual" ? "Visualização interativa" : "Cálculo isolado";
    frame.setAttribute("sandbox", "allow-scripts");
    port1.onmessage = ({ data }) => finish(data);
    frame.onload = () => {
      if (ended) return;
      frame.contentWindow.postMessage(
        {
          kind,
          source,
          spec,
          assets,
          modules,
          worker: scienceWorker.toString(),
        },
        "*",
        [port2, ...Object.values(assets)],
      );
    };
    frame.srcdoc =
      "<!doctype html><meta charset=utf-8><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';script-src 'unsafe-inline' 'unsafe-eval' blob:;worker-src blob:;style-src 'unsafe-inline';img-src data:;connect-src 'none';base-uri 'none';form-action 'none'\"><style>*{box-sizing:border-box}html,body,main{height:100%;width:100%;margin:0}main{display:grid;place-items:center;overflow:auto}svg{max-width:100%}canvas{display:block}</style><main></main><script>(" +
      isolated.toString() +
      ")();<\/script>";
    container.append(frame);
  })().catch((err) =>
    finish(
      err.name === "TypeError"
        ? "Falha ao carregar a biblioteca. Confira a conexão e tente de novo."
        : err.message,
    ),
  );
  return () => finish("Execução interrompida.");
}
