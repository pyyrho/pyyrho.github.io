// Loaded only from the signed Android package. No global Java object is
// exposed to child frames, project previews, or content opened in Chrome.
(() => {
  if (window !== top) return;
  const root = document.documentElement;
  root.dataset.android = "true";
  root.dataset.installed = "true";
  let port,
    ready = false,
    previous = "",
    observing = false;
  function send(type, data = {}) {
    if (!port) return;
    port.postMessage(JSON.stringify({ type, ...data }));
  }
  function state() {
    if (!document.body || !port || !ready) return;
    const view = document.querySelector("#main .view");
    const page = view?.dataset.page || "";
    const hidden =
      !page ||
      ["chat", "nova"].includes(page) ||
      !!document.querySelector(".brand-intro") ||
      root.hasAttribute("data-launch");
    const motion =
      !document.body.classList.contains("still") &&
      !matchMedia("(prefers-reduced-motion:reduce)").matches;
    const config = {
      page,
      tab: view?.dataset.tab || page,
      hidden,
      overlay: document.body.classList.contains("menu-open") ||
        document.body.classList.contains("dragging-menu") || !!document.querySelector("dialog[open]"),
      light: root.dataset.theme === "light",
      palette: root.dataset.palette || "system",
      opening: root.dataset.opening || "always",
      motion,
    };
    const key = JSON.stringify(config);
    if (previous !== key) {
      previous = key;
      send("state", config);
    }
  }
  function observe() {
    if (!ready || observing || !port) return;
    observing = true;
    // Observe only top-level navigation, theme and dialog changes. Replacing
    // options on the same observer/element previously discarded class changes.
    let queued = false;
    const onChange = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        state();
      });
    };
    const observer = new MutationObserver(onChange);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme", "data-palette", "data-launch", "data-opening"],
    });
    observer.observe(document.body, {
      childList: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    new MutationObserver(onChange).observe(document.body, {
      attributes: true,
      attributeFilter: ["open"],
      subtree: true,
    });
    observer.observe(document.getElementById("main"), {
      attributeFilter: ["data-screen"],
      childList: true,
    });
    matchMedia("(prefers-reduced-motion:reduce)").addEventListener(
      "change",
      onChange,
    );
    state();
  }
  // The port is handed to the trusted main document only. No JS interface
  // or secret is installed in the sandboxed project frames.
  let attach,
    seq = 0;
  const attached = new Promise((resolve) => (attach = resolve));
  const replies = new Map();
  function vault(type, value) {
    const id = String(++seq);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        replies.delete(id);
        reject(Error("Tempo de espera da sessão esgotado."));
      }, 12000);
      replies.set(id, (reply) => {
        clearTimeout(timer);
        replies.delete(id);
        if (reply) resolve(reply);
        else reject(Error("Sessão indisponível."));
      });
      attached.then(() => {
        if (replies.has(id)) send(type, { id, value });
      });
    });
  }
  // Keep an identity result private to the initiating document and attempt.
  let identity;
  function cancelGoogle() {
    if (!identity) return;
    send("cancelGoogle");
    identity.finish({ state: "cancel" });
  }
  function chooseIdentity(kind,options) {
    if (identity || !port || !ready) return Promise.reject(Error("Seletor ocupado."));
    const id = String(++seq);
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        send("cancelGoogle");
        identity?.finish({ state: "timeout" });
      }, 120000);
      identity = {
        id, kind,
        finish({ state, credential }) {
          clearTimeout(timeout);
          identity = null;
          if (state === "cancel") resolve(null);
          else if (state === "ok" && credential) resolve(credential);
          else reject(Object.assign(Error("A conta não foi confirmada."), {code: state}));
        },
      };
      send(kind, { id, ...options });
    });
  }
  let voice;
  function recordVoice(receive) {
    if (!port || !ready || voice) throw Error("Microfone indisponível.");
    const id = String(++seq);
    const cancel = () => {
      if (voice?.id !== id) return;
      clearTimeout(voice.timer);
      voice = null;
      send("cancelVoice", { id });
    };
    voice = { id, receive, timer: setTimeout(() => {
      if (voice?.id !== id) return;
      cancel();
      receive("error");
    }, 10000) };
    send("recordVoice", { id });
    return { cancel, finish() {
      if (voice?.id === id) send("finishVoice", { id });
    }};
  }
  window.RxAndroid = {
    recordVoice,
    chooseGoogle: () => chooseIdentity("chooseGoogle"),
    passkey: (create,options) => chooseIdentity("usePasskey",{create,options}),
    cancelGoogle,
    seal: (value) => vault("seal", value),
    unseal: (value) => vault("unseal", value),
    get ready() {
      return !!port && ready;
    },
    send,
    async save(blob, name) {
      if (!port || blob.size > 16000000) {
        send("notice", { message: "Este arquivo excede 16 MB." });
        return;
      }
      const reader = new FileReader();
      reader.onload = () =>
        send("save", {
          name,
          mime: blob.type.split(";")[0],
          data: reader.result.split(",")[1],
        });
      reader.onerror = () =>
        send("notice", { message: "Não foi possível ler o arquivo." });
      reader.readAsDataURL(blob);
    },
    bind(handler) {
      this.handle = handler;
      ready = true;
      observe();
    },
  };
  addEventListener("message", (e) => {
    if (
      port ||
      e.source !== null ||
      e.data !== "rx-mobile-port-v1" ||
      e.ports.length !== 1
    )
      return;
    port = e.ports[0];
    port.onmessage = ({ data }) => {
      const value = JSON.parse(data);
      if (value.type === "dockInset") {
        const height = Number(value.height);
        if (Number.isFinite(height) && height >= 0 && height <= 240)
          root.style.setProperty("--native-dock", height + "px");
        return;
      }
      if (value.type === "firstFrame") {
        window.dispatchEvent(new Event("rx-visual-ready"));
        return;
      }
      if (value.type === "voiceInput") {
        if (!voice || value.id !== voice.id) return;
        const current = voice;
        if (value.state === "start") clearTimeout(current.timer);
        if (["error", "cancel", "done"].includes(value.state)) {
          clearTimeout(current.timer);
          voice = null;
        }
        current.receive(value.state, value.data);
        return;
      }
      if (value.type === "googleResult" || value.type === "passkeyResult") {
        if (identity && value.id === identity.id && (identity.kind==="usePasskey")===(value.type==="passkeyResult")) identity.finish(value);
        return;
      }
      if (value.type === "vaultReply") {
        replies.get(value.id)?.(value.value);
        return;
      }
      if (value.type === "back") {
        const dialog = [...document.querySelectorAll("dialog[open]")].at(-1);
        if (dialog) {
          if (dialog.dispatchEvent(new Event("cancel", { cancelable: true })))
            dialog.close();
          return;
        }
        if (document.body.classList.contains("menu-open")) {
          document.querySelector("#scrim").click();
          return;
        }
        if (history.state?.rxPreview) {
          history.back();
          return;
        }
      }
      window.RxAndroid.handle?.(value);
    };
    attach();
    observe();
  });
  addEventListener(
    "click",
    async (e) => {
      const a = e.target.closest?.("a[download]");
      if (!a || !port || !a.href.match(/^(?:blob:|data:)/)) return;
      e.preventDefault();
      try {
        await window.RxAndroid.save(
          await (await fetch(a.href)).blob(),
          a.download,
        );
      } catch {
        send("notice", { message: "Não foi possível salvar o arquivo." });
      }
    },
    true,
  );
  window.print = () => send("print");
})();
