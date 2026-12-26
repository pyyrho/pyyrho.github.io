(() => {
  try {
    const saved = JSON.parse(localStorage.getItem("rx-appearance") || "{}");
    const theme = saved.theme || "system";
    const root = document.documentElement;
    root.dataset.theme =
      theme === "system"
        ? matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : ["light", "cyan"].includes(theme) ? "light" : "dark";
    root.dataset.palette = ["cyan", "navy", "galaxy"].includes(theme) ? root.dataset.theme : theme;
    if (saved.accent) root.dataset.accent = saved.accent;
    if (saved.font) root.dataset.font = saved.font;
  } catch {}
})();
