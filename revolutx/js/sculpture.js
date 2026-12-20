// The home screen and the plan card use the existing metallic studio render.
// Keep the compositor animation across ordinary redraws. No render loop,
// canvas, shader compilation or GPU context is needed during startup.
let current, observer;
export function updateSculpture(box, enabled) {
  if (current && box && current !== box) {
    box.replaceWith(current);
    box = current;
  }
  if (box !== current) {
    observer?.disconnect();
    current = box;
    if (box && "IntersectionObserver" in window) {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.target === current)
            entry.target.classList.toggle("out-of-view", !entry.isIntersecting);
        }
      });
      observer.observe(box);
    }
  }
  box?.classList.toggle("paused", !enabled);
}
