// Buffer uneven network chunks. The original response is retained independently
// from the visible prefix, so speeding up the display never drops content.
export function createReveal(request, paint, motion) {
  let frame = 0,
    last = 0,
    paintCost = 0,
    done = false,
    closed = false,
    resolve;
  const settled = new Promise((r) => (resolve = r));
  const signal = request.controller.signal;
  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", visibility);
    signal.removeEventListener("abort", close);
    resolve();
  }
  function reveal(end) {
    if (
      end < request.text.length &&
      /[\uD800-\uDBFF]/.test(request.text[end - 1])
    )
      end++;
    request.visible = request.text.slice(0, end);
    const before = performance.now();
    paint();
    paintCost = paintCost * 0.6 + (performance.now() - before) * 0.4;
  }
  function visibility() {
    if (document.hidden && done) {
      request.visible = request.text;
      close();
    } else if (!document.hidden) schedule();
  }
  function tick(now) {
    frame = 0;
    if (closed) return;
    const start = request.visible.length;
    const backlog = request.text.length - start;
    if (!backlog) {
      if (done) close();
      return;
    }
    const elapsed = last ? Math.min(100, now - last) : 36;
    // Reserve time for input on slower WebViews as Markdown gets longer.
    const interval = Math.min(96, Math.max(start > 8000 ? 80 : 32, 3 * paintCost));
    if (last && elapsed < interval) {
      schedule();
      return;
    }
    last = now;
    // Larger buffered answers catch up faster. Keep short responses readable.
    const paid = ["apex", "prisma"].includes(request.activity?.tier);
    const speed = Math.max(
      paid ? (request.activity.mode === "instant" ? 175 : 112) : 76,
      backlog / 1.3,
      done ? request.text.length / (paid ? 3.5 : 6) : 0,
    );
    let end = motion()
      ? Math.min(
          request.text.length,
          start + Math.max(1, Math.round((speed * elapsed) / 1000)),
        )
      : request.text.length;
    if (end < request.text.length && /\s/.test(request.text[end])) end++;
    reveal(end);
    if (request.visible.length < request.text.length) schedule();
    else if (done) close();
  }
  function schedule() {
    if (!frame && !closed && !document.hidden)
      frame = requestAnimationFrame(tick);
  }
  signal.addEventListener("abort", close, { once: true });
  document.addEventListener("visibilitychange", visibility);
  return {
    schedule,
    close,
    finish() {
      done = true;
      if (
        document.hidden ||
        !motion() ||
        request.visible.length >= request.text.length
      ) {
        if (!closed && request.visible !== request.text) {
          if (document.hidden) request.visible = request.text;
          else reveal(request.text.length);
        }
        close();
      } else schedule();
      return settled;
    },
  };
}

// Keep already rendered blocks in place, including scroll positions on wide code.
export function paintBlocks(target, html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const blocks = template.content.childNodes;
  let i = 0;
  while (i < blocks.length && target.childNodes[i]?.isEqualNode(blocks[i])) i++;
  if (i === blocks.length && i === target.childNodes.length) return;
  const nodes = Array.from(blocks).slice(i);
  while (target.childNodes.length > i) target.lastChild.remove();
  target.append(...nodes);
}
