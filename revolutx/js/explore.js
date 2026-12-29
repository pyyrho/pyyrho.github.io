// Offline reference views, loaded on deliberate activation. The response
// supplies bounded data, never drawing operations, shaders or event handlers.
import { esc } from "./icons.js";

const symbols = (
  "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr " +
  "Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn " +
  "Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og"
).split(" ");
function position(z) {
  const row = 1 + [2, 10, 18, 36, 54, 86].filter((n) => n < z).length;
  const i = z - [0, 2, 10, 18, 36, 54, 86][row - 1];
  const offset = row === 1 ? 16 : row <= 3 ? 10 : row >= 6 ? -14 : 0;
  const f = row >= 6 && i >= 3 && i <= 17;
  return {
    row,
    line: f ? row + 2 : row,
    col: f ? i : i > 2 || z === 2 ? i + offset : i,
    f,
  };
}
const ref = (url, title) =>
  `<a href="${url}" target="_blank" rel="noopener noreferrer">${title} ↗</a>`;
function elements(stage) {
  function description(z) {
    const { row, col, f } = position(z);
    return (
      symbols[z - 1] +
      " · Número atômico " +
      z +
      " · Período " +
      row +
      " · " +
      (f ? (row === 6 ? "Lantanídeos" : "Actinídeos") : "Grupo " + col)
    );
  }
  stage.innerHTML =
    '<output aria-live="polite"></output><div class="vk-grid" tabindex="0" aria-label="Tabela periódica com rolagem horizontal">' +
    symbols
      .map((symbol, i) => {
        const { col, line, f } = position(i + 1);
        return `<button type="button" data-z="${i + 1}" aria-pressed="${i === 0}" aria-label="${description(i + 1)}" style="grid-column:${col};grid-row:${line}" class="vk-c${f ? 2 : col > 12 ? 1 : 0}"><small>${i + 1}</small>${symbol}</button>`;
      })
      .join("") +
    "</div><small>Deslize para ver os outros grupos. " +
    ref("https://iupac.org/what-we-do/periodic-table-of-elements/", "IUPAC") +
    "</small>";
  stage.querySelector("output").textContent = description(1);
  stage.addEventListener("click", (e) => {
    const b = e.target.closest("[data-z]");
    if (!b) return;
    stage
      .querySelector('[aria-pressed="true"]')
      .setAttribute("aria-pressed", "false");
    b.setAttribute("aria-pressed", "true");
    stage.querySelector("output").textContent = description(
      Number(b.dataset.z),
    );
  });
}

const planets = [
  "Sol",
  "Mercúrio",
  "Vênus",
  "Terra",
  "Marte",
  "Júpiter",
  "Saturno",
  "Urano",
  "Netuno",
];
const periods = [0, 87.97, 224.7, 365.26, 686.98, 4332.6, 10759, 30687, 60190];
const palette = [
  "#ffb33b",
  "#ad9a8d",
  "#dca451",
  "#488bff",
  "#e2603d",
  "#d6aa84",
  "#debd8f",
  "#7ccbc5",
  "#536ee4",
];
function scene(o) {
  const atom = (name, xyz, size, color, parent = 0) => ({
    name,
    xyz,
    size,
    color,
    parent,
  });
  if (o.model === "solar")
    return planets.map((name, i) =>
      atom(
        name,
        [i, 0, 0],
        [0.56, 0.18, 0.23, 0.24, 0.21, 0.45, 0.38, 0.29, 0.28][i],
        palette[i],
      ),
    );
  if (o.model === "custom")
    return o.points.map((p, i) => ({ ...p, color: palette[(i + 3) % 9] }));
  const oxygen = (xyz) => atom("Oxigênio", xyz, 0.46, "#ee534c", 1);
  const hydrogen = (xyz) => atom("Hidrogênio", xyz, 0.31, "#bbd9ed", 1);
  const carbon = atom("Carbono", [0, 0, 0], 0.47, "#8792ac");
  if (o.model === "carbonDioxide")
    return [carbon, oxygen([-1, 0, 0]), oxygen([1, 0, 0])];
  if (o.model === "methane")
    return [
      carbon,
      ...[
        [1, 1, 1],
        [-1, -1, 1],
        [1, -1, -1],
        [-1, 1, -1],
      ].map((x) => hydrogen(x.map((a) => a / Math.sqrt(3)))),
    ];
  const angle = (52.25 * Math.PI) / 180;
  return [
    { ...oxygen([0, 0.22, 0]), parent: 0 },
    ...[-1, 1].map((sign) =>
      hydrogen([sign * Math.sin(angle), 0.22 - Math.cos(angle), 0]),
    ),
  ];
}
const tau = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const w = 740,
  h = 480;
function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, tau);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  } else ctx.stroke();
}
function sphere(ctx, p, selected) {
  const { x, y, r, color } = p;
  if (selected) {
    ctx.strokeStyle = "#ecfcff";
    ctx.lineWidth = 2.5;
    circle(ctx, x, y, r + 6);
  }
  const grad = ctx.createRadialGradient(x - 0.38 * r, y - 0.4 * r, 0, x, y, r);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.36, color);
  grad.addColorStop(0.7, color);
  grad.addColorStop(1, "#131f36");
  circle(ctx, x, y, r, grad);
}
function controls(points, map, solar) {
  const opt = points
    .map(
      ({ name }, i) => `<option value="${i}">${i + 1} · ${esc(name)}</option>`,
    )
    .join("");
  return `<canvas width="740" height="480" role="img" aria-label="${map ? "Mapa-múndi" : "Modelo tridimensional"}. Arraste ou use os controles abaixo."></canvas>
  <select aria-label="Selecionar ${map ? "local" : "componente"}">${opt}</select>
  <output aria-live="polite"></output><div class="vk-actions">${map ? "" : '<button type="button" data-dir="1">Girar</button><button type="button" data-dir="2">Inclinar</button>'}<button type="button" data-dir="0">Restaurar</button></div>
  <label>Zoom<input data-zoom aria-label="Zoom" type="range" min="${map ? 1 : 0.65}" max="${map ? 20 : 2}" step=".05" value="1"></label>
  ${solar ? '<label>Tempo simulado · <span>0 dias</span><input aria-label="Dias simulados" data-days type="range" min="0" max="3650" value="0"></label>' : ""}`;
}

export async function mount(stage, o) {
  if (o.type === "elements") return elements(stage);
  const map = o.type === "map",
    solar = o.model === "solar";
  const points = map ? o.points : scene(o);
  const land = map ? new Path2D((await import("./land.js")).land) : null;
  const size = map
    ? 1
    : Math.max(...points.map((p) => Math.hypot(...p.xyz) + p.size));
  const note = map
    ? "Mapa de referência · " +
      ref("https://www.naturalearthdata.com/", "Natural Earth")
    : solar
      ? "Órbitas circulares ilustrativas. Posições iniciais, distâncias e tamanhos fora de escala. " +
        ref(
          "https://science.nasa.gov/learn/basics-of-space-flight/chapter1-2/",
          "NASA",
        )
      : "Modelo esquemático, fora de escala. Arraste para girar e toque para selecionar.";
  stage.innerHTML =
    controls(points, map, solar) + "<small>" + note + "</small>";
  const $ = (s) => stage.querySelector(s);
  const canvas = $("canvas"),
    ctx = canvas.getContext("2d");
  if (!ctx) throw Error("canvas");
  const pick = $("select"),
    zoom = $("[data-zoom]"),
    days = $("[data-days]");
  let yaw = 0,
    pitch = solar ? 0.8 : -0.22,
    lon = 0,
    lat = 0,
    hits = [],
    start;
  function draw() {
    const n = Number(pick.value),
      z = Number(zoom.value),
      t = Number(days?.value || 0);
    ctx.fillStyle = "#0e1b2d";
    ctx.fillRect(0, 0, w, h);
    hits = [];
    const p = points[n];
    if (map) {
      const k = (z * w) / 360;
      lon = clamp(lon, -180 + 180 / z, 180 - 180 / z);
      const bound = Math.max(0, 90 - h / (2 * k));
      lat = clamp(lat, -bound, bound);
      const left = w / 2 - (lon + 180) * k,
        top = h / 2 - (90 - lat) * k;
      ctx.save();
      ctx.translate(left, top);
      ctx.scale(k, k);
      ctx.fillStyle = "#18344d";
      ctx.fillRect(0, 0, 360, 180);
      ctx.fillStyle = "#537a7b";
      ctx.fill(land, "evenodd");
      ctx.lineWidth = 1 / k;
      ctx.strokeStyle = "#bcd9dc32";
      for (let x = 0; x <= 360; x += 30) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 180);
        ctx.stroke();
      }
      for (let y = 0; y <= 180; y += 30) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(360, y);
        ctx.stroke();
      }
      ctx.restore();
      hits = points
        .map((pt, i) => ({
          x: left + (180 + pt.lon) * k,
          y: top + (90 - pt.lat) * k,
          i,
          r: 16,
        }))
        .sort((a, b) => Number(a.i === n) - Number(b.i === n));
      for (const a of hits) {
        if (a.i === n) {
          ctx.lineWidth = 3;
          ctx.strokeStyle = "#fff";
          circle(ctx, a.x, a.y, 21);
        }
        circle(ctx, a.x, a.y, 16, a.i === n ? "#ffc267" : "#bbffef");
        ctx.fillStyle = "#10283a";
        ctx.font = "bold 19px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(a.i + 1), a.x, a.y + 7);
      }
      $("output").textContent = p.name + " · " + p.lat + "°, " + p.lon + "°";
      return;
    }
    function project([x, y, d]) {
      const u = x * Math.cos(yaw) - d * Math.sin(yaw),
        v = x * Math.sin(yaw) + d * Math.cos(yaw);
      const depth = y * Math.sin(pitch) + v * Math.cos(pitch);
      const k = ((solar ? 300 : 196) * z) / (size - depth / 4);
      return {
        x: w / 2 + u * k,
        y: h / 2 - (y * Math.cos(pitch) - v * Math.sin(pitch)) * k,
        k,
        depth,
      };
    }
    const orbit = (i, angle) => [i * Math.cos(angle), 0, i * Math.sin(angle)];
    if (solar) {
      ctx.strokeStyle = "#9fbdeb60";
      ctx.lineWidth = 1.4;
      for (let j = 1; j < points.length; j++) {
        ctx.beginPath();
        for (let i = 0; i <= 120; i++) {
          const a = project(orbit(j, (tau * i) / 120));
          ctx.lineTo(a.x, a.y);
        }
        ctx.stroke();
      }
      $("[data-days]").previousElementSibling.textContent =
        t + (t === 1 ? " dia" : " dias");
    }
    const projected = points.map((pt, i) => {
      const pos = project(
        solar && i ? orbit(i, i * 2.36 + (tau * t) / periods[i]) : pt.xyz,
      );
      return { ...pos, i, color: pt.color, r: Math.max(5, pt.size * pos.k) };
    });
    ctx.lineCap = "round";
    ctx.strokeStyle = "#a2afc5";
    ctx.lineWidth = 13 * z;
    points.forEach((pt, i) => {
      if (!pt.parent) return;
      const a = projected[i],
        b = projected[pt.parent - 1];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    });
    hits = projected.sort((a, b) => a.depth - b.depth);
    hits.forEach((a) => sphere(ctx, a, a.i === n));
    $("output").textContent =
      p.name +
      (solar && n
        ? " · Período orbital de aproximadamente " +
          periods[n].toLocaleString("pt-BR") +
          " dias"
        : p.parent
          ? " · Ligação com " + points[p.parent - 1].name
          : "");
  }
  function focus() {
    if (map) {
      const point = points[Number(pick.value)];
      if (Number(zoom.value) < 2) zoom.value = 2;
      lon = point.lon;
      lat = point.lat;
    }
    draw();
  }
  pick.onchange = focus;
  zoom.oninput = draw;
  if (days) days.oninput = draw;
  stage.querySelectorAll("[data-dir]").forEach(
    (b) =>
      (b.onclick = () => {
        if (b.dataset.dir === "1") yaw += Math.PI / 6;
        else if (b.dataset.dir === "2") pitch += Math.PI / 6;
        else {
          yaw = lon = lat = 0;
          pitch = solar ? 0.8 : -0.22;
          zoom.value = 1;
          pick.value = "0";
          if (days) days.value = 0;
        }
        draw();
      }),
  );
  canvas.onpointerdown = (e) => {
    if (start) return;
    canvas.setPointerCapture(e.pointerId);
    start = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      yaw,
      pitch,
      lon,
      lat,
      moved: false,
    };
  };
  canvas.onpointermove = (e) => {
    if (start?.id !== e.pointerId) return;
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) < 4 && !start.moved) return;
    start.moved = true;
    if (map) {
      const k = 360 / (canvas.clientWidth * Number(zoom.value));
      lon = clamp(start.lon - dx * k, -180, 180);
      lat = clamp(start.lat + dy * k, -90, 90);
    } else {
      yaw = start.yaw + dx * 0.014;
      pitch = start.pitch + dy * 0.014;
    }
    draw();
  };
  canvas.onlostpointercapture = canvas.onpointercancel = () => {
    start = null;
  };
  canvas.onpointerup = (e) => {
    if (e.pointerId !== start?.id) return;
    if (!start.moved) {
      const rect = canvas.getBoundingClientRect();
      const x = (w * (e.clientX - rect.left)) / rect.width,
        y = (h * (e.clientY - rect.top)) / rect.height;
      const hit = [...hits]
        .reverse()
        .find((p) => Math.hypot(p.x - x, p.y - y) <= Math.max(p.r, 22));
      if (hit) {
        pick.value = String(hit.i);
        draw();
      }
    }
    start = null;
  };
  draw();
}
