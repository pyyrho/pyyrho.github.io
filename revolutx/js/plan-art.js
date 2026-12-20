// One small projected scene per visible card. The silver mark uses the
// same extruded mesh and WebGL context as the studio home screen.
const palette = [
  ["#ffe0a3", "#ffb580", "#aa76d0"],
  ["#ffc3d8", "#ff8dcb", "#855bd4"],
  ["#d7c2ff", "#a593ff", "#6257bd"],
  ["#9cf3ff", "#75c6fc", "#4978e7"],
  ["#a3ffdb", "#66ebcf", "#6893fa"],
];
const metal = ["#f9fbff", "#c5cfe2", "#65718b"];
const sin = Math.sin,
  cos = Math.cos;

// Cut each level from two square cross sections. Painter's ordering is
// local to a convex, separated level. The camera stays above the horizon.
function render(ctx, prisma, t, light) {
  const size = ctx.canvas.width;
  ctx.setTransform(size / 100, 0, 0, size / 100, 0, 0);
  ctx.clearRect(0, 0, 100, 100);
  ctx.translate(50, 50 + sin(t) * 2);
  const tilt = 0.32 + 0.12 * sin(t);
  const roll = prisma ? 0.43 + 0.27 * sin(t) : 0.06 * sin(t);
  const turn = prisma ? 0.53 + t : 0.62 + t;
  const gap = 0.5 - 0.5 * cos(t);
  function point(x, y, z) {
    const Y = y * cos(tilt) + z * sin(tilt);
    const depth = z * cos(tilt) - y * sin(tilt);
    const scale = 300 / (300 - depth);
    return [
      (x * cos(roll) - Y * sin(roll)) * scale,
      (x * sin(roll) + Y * cos(roll)) * scale,
      depth,
    ];
  }
  function ring(r, y, a) {
    return Array.from({ length: 4 }, (_, n) => {
      const k = a + Math.PI * (n / 2 + 0.25);
      return point(r * sin(k), y, r * cos(k));
    });
  }
  function face(poly, colors, brightness) {
    const xs = poly.map((p) => p[0]),
      ys = poly.map((p) => p[1]);
    const grad = ctx.createLinearGradient(
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys),
    );
    grad.addColorStop(0, colors[2]);
    grad.addColorStop(0.32 + 0.24 * sin(t * 2 + brightness), colors[0]);
    grad.addColorStop(1, colors[1]);
    ctx.beginPath();
    poly.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = "rgba(10,13,31," + brightness + ")";
    ctx.fill();
    ctx.lineWidth = 0.54;
    ctx.strokeStyle = light ? "#39446564" : "#dbeaff9c";
    ctx.stroke();
    ctx.lineWidth = 0.78;
    ctx.strokeStyle = "#ffffffaa";
    ctx.beginPath();
    ctx.moveTo(...poly[0].slice(0, 2));
    ctx.lineTo(...poly[1].slice(0, 2));
    ctx.stroke();
  }
  ctx.save();
  ctx.rotate(-0.36);
  ctx.scale(1, 0.32);
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = light ? "#67789b45" : "#bdceff54";
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  for (let i = 4; i >= 0; i--) {
    const a = turn + (i - 2) * sin(t) * 0.16;
    const y = (i - 2) * (12.4 + gap * 2.4);
    const color = prisma ? palette[i] : metal;
    const top = ring(prisma ? 28 : i * 6.8, y - 4.3, a);
    const low = ring(prisma ? 28 : i * 6.8 + 5.6, y + 4.3, a);
    const faces = top.map((p, j) => {
      const k = (j + 1) % 4;
      const poly = [p, top[k], low[k], low[j]];
      const normal = cos(a + (Math.PI * (j + 1)) / 2);
      return {
        poly,
        z: poly.reduce((s, v) => s + v[2], 0),
        shade: prisma
          ? 0.43 - 0.35 * normal
          : 0.78 - 0.74 * Math.max(0, cos(a + (Math.PI * (j + 1)) / 2 - 0.58)),
      };
    });
    if (prisma || i)
      faces.push({
        poly: top,
        z: top.reduce((s, v) => s + v[2], 0),
        shade: prisma ? 0.05 : 0.18,
      });
    faces
      .sort((l, r) => l.z - r.z)
      .forEach((f) => face(f.poly, color, f.shade));
  }
  const a = t * 2;
  ctx.beginPath();
  ctx.arc(
    43 * cos(a) + 5 * sin(a),
    -16 * cos(a) + 14 * sin(a),
    1.6,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = light ? "#67779a" : "#eef5ff";
  ctx.fill();
}

let scene;
export function updatePlanArt(motion) {
  const root = document.querySelector(".plan-grid");
  if (scene?.root !== root) {
    scene?.dispose();
    scene = null;
  }
  if (!root) return;
  if (scene) return scene.set(motion);
  const cards = [];
  for (const canvas of root.querySelectorAll("canvas[data-plan]")) {
    const pixels = Math.min(240, Math.ceil((canvas.clientWidth || 96)*Math.min(devicePixelRatio || 1,2.5)));
    canvas.width=canvas.height=Math.max(110,pixels);
    const ctx = canvas.getContext("2d");
    if (ctx)
      cards.push({
        ctx,
        prisma: canvas.dataset.plan === "prisma",
        visible: false,
      });
  }
  let frame = 0,
    last = 0,
    time = 0;
  function draw(visibleOnly) {
    const light = document.documentElement.dataset.theme === "light";
    for (const { ctx, prisma, visible } of cards) {
      if (visibleOnly && !visible) continue;
      render(ctx, prisma, time * 0.00084, light);
      if (!visibleOnly) ctx.canvas.parentElement.classList.add("ready");
    }
  }
  function tick(now) {
    if(last && now-last<1000/30-1){
      frame=requestAnimationFrame(tick);
      return;
    }
    if (last) time += Math.min(80, now - last);
    last = now;
    draw(true);
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = 0;
    if (
      motion &&
      root.isConnected &&
      !document.hidden &&
      cards.some((c) => c.visible) &&
      !document.body.matches(".still,.menu-open") &&
      !document.querySelector("dialog[open],.brand-intro,html[data-launch]")
    )
      frame = requestAnimationFrame(tick);
  }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const card = cards.find((c) => c.ctx.canvas === entry.target);
      if (card) card.visible = entry.isIntersecting;
    }
    sync();
  });
  const mo = new MutationObserver(sync);
  mo.observe(document.body, {
    subtree: true,
    attributeFilter: ["open"],
  });
  const cover = new MutationObserver(sync);
  cover.observe(document.body, {attributeFilter:["class"]});
  cards.forEach((c) => io.observe(c.ctx.canvas));
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("rx-launch-end", sync);
  scene = {
    root,
    set(value) {
      motion = value;
      draw(false);
      sync();
    },
    dispose() {
      cancelAnimationFrame(frame);
      io.disconnect();
      mo.disconnect();
      cover.disconnect();
      window.removeEventListener("rx-launch-end", sync);
      document.removeEventListener("visibilitychange", sync);
    },
  };
  scene.set(motion);
}
