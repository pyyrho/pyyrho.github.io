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
    lastPage = "",
    observing = false;
  function send(type, data = {}) {
    if (!port) return;
    port.postMessage(JSON.stringify({ type, ...data }));
  }
  function state() {
    if (!document.body || !port || !ready) return;
    const page = document.querySelector("#main .view")?.dataset.page || "";
    const hidden =
      !page ||
      ["chat", "nova"].includes(page) ||
      document.body.matches(".menu-open") ||
      !!document.querySelector("dialog[open],.brand-intro") ||
      root.hasAttribute("data-launch");
    const motion =
      !document.body.classList.contains("still") &&
      !matchMedia("(prefers-reduced-motion:reduce)").matches;
    const config = {
      page,
      hidden,
      guest: !document.querySelector("#topbar [data-act=account]"),
      light: root.dataset.theme === "light",
      motion,
    };
    if (previous !== JSON.stringify(config)) {
      previous = JSON.stringify(config);
      send("state", config);
    }
    if (!hidden && lastPage !== page) {
      const view = document.querySelector("#main .view");
      if (motion && lastPage && view)
        view.animate(
          [
            {
              transform:
                "perspective(950px) rotateY(-24deg) translate3d(15%,0,-96px)",
              opacity: 0.32,
            },
            {
              transform:
                "perspective(950px) rotateY(1deg) translate3d(-.35%,0,2px)",
              opacity: 1,
              offset: 0.77,
            },
            { transform: "none", opacity: 1 },
          ],
          { duration: 640, easing: "cubic-bezier(.2,.82,.24,1)" },
        );
      lastPage = page;
    }
  }
  function observe() {
    if (!ready || observing || !port) return;
    observing = true;
    const observer = new MutationObserver(state);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme", "data-launch"],
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["open"],
      subtree: true,
    });
    observer.observe(document.body, { childList: true });
    observer.observe(document.getElementById("topbar"), {
      childList: true,
      attributes: true,
      subtree: true,
    });
    observer.observe(document.getElementById("main"), {
      attributes: true,
      attributeFilter: ["data-screen"],
      childList: true,
    });
    state();
  }
  window.RxAndroid = {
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
