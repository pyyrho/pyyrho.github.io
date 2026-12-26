// Feedback follows a committed action. The layer never handles input, moves
// the document or decides when navigation, saving or deletion is finished.
const ease = "cubic-bezier(.22,.78,.21,1)";
let current;
function clear() {
  current?.remove();
  current = null;
}
function play(node, frames, duration, delay = 0) {
  const anim = node.animate(frames, {
    duration,
    delay,
    easing:
      node.classList.contains("rx-gesture") || node.closest(".rx-can")
        ? "linear"
        : ease,
    fill: "both",
  });
  return anim;
}
function stage(anchor, size, life, html) {
  clear();
  if (
    !document.body.animate || document.body.classList.contains("still") ||
    document.hidden ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const rect = anchor?.getBoundingClientRect();
  const x = rect ? rect.left + rect.width / 2 : innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : innerHeight - 126;
  const left = Math.max(8, Math.min(innerWidth - size - 8, x - size / 2));
  const top = Math.max(8, Math.min(innerHeight - size - 8, y - size / 2));
  const el = document.createElement("div");
  el.className = "rx-gesture";
  el.setAttribute("aria-hidden", "true");
  el.style.cssText =
    "width:" +
    size +
    "px;height:" +
    size +
    "px;left:" +
    left +
    "px;top:" +
    top +
    "px";
  el.innerHTML = html;
  const modal = document.querySelector("dialog[open]");
  (modal || document.body).append(el);
  // A modal is in the browser's top layer. Keep the visual above it, inert.
  if (modal && el.showPopover) {
    el.popover = "manual";
    try { el.showPopover(); } catch { el.removeAttribute("popover"); }
  }
  current = el;
  const end = () => {
    el.remove();
    if (el === current) current = null;
  };
  const fade = play(
    el,
    [
      { opacity: 0, transform: "scale(.5) rotateX(-47deg)" },
      { opacity: 1, transform: "scale(1.04) rotateX(6deg)", offset: 0.2 },
      { opacity: 1, transform: "scale(1) rotateX(0)", offset: 0.74 },
      { opacity: 0, transform: "scale(.68) rotateX(30deg) translateY(-8px)" },
    ],
    life,
  );
  fade.onfinish = end;
  setTimeout(end, life + 80);
  return el;
}
export function eclipse(target, dark) {
  const el = stage(
    target?.querySelector(".sample"),
    86,
    1370,
    `
 <svg viewBox="0 0 100 100" focusable="false">
   <defs>
    <radialGradient id="rx-sky" fx=".35" fy=".1"><stop stop-color="#454c60"/><stop offset="1" stop-color="#131621"/></radialGradient>
    <radialGradient id="rx-gold" cx=".35" cy=".25" r=".8"><stop stop-color="#fffbd8"/><stop offset=".66" stop-color="#ffca66"/><stop offset="1" stop-color="#e88730"/></radialGradient>
    <radialGradient id="rx-pearl" cx=".2" cy=".2" r=".9"><stop stop-color="#fff"/><stop offset="1" stop-color="#b6c9e2"/></radialGradient>
    <mask id="rx-eclipse"><circle cx="50" cy="50" r="21" fill="white"/><circle class="shadow" cx="60" cy="41" r="20" fill="black"/></mask>
   </defs>
   <circle cx="50" cy="50" r="43" fill="url(#rx-sky)" stroke="#b4bdcc" stroke-width=".65"/>
   <ellipse class="orbit" cx="50" cy="50" rx="48" ry="27" fill="none" stroke="#fae6bc" stroke-width=".6"/>
   <circle class="rays" cx="50" cy="50" r="29" fill="none" stroke="#ffd873" stroke-width="9" stroke-dasharray="2.9 12.28"/>
   <circle cx="50" cy="50" r="21" fill="url(#rx-pearl)" mask="url(#rx-eclipse)"/>
   <circle class="sun" cx="50" cy="50" r="21" fill="url(#rx-gold)"/>
   <path class="stars" fill="#fff" d="M66 24l1.6 6.3L74 32l-6.4 1.7L66 40l-1.7-6.3L58 32l6.3-1.7ZM73 44l1.2 3.8L78 49l-3.8 1.2L73 54l-1.2-3.8L68 49l3.8-1.2ZM34 20l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/>
 </svg>`,
  );
  if (!el) return;
  const run = (s, frames) =>
    play(el.querySelector(s), dark ? frames : frames.reverse(), 830, 144);
  run(".shadow", [
    { transform: "translate(40px,-12px)" },
    { transform: "translate(0,0)" },
  ]);
  run(".sun", [{ opacity: 1 }, { opacity: 0 }]);
  run(".stars", [
    { opacity: 0, transform: "scale(.3)" },
    { opacity: 1, transform: "scale(1)" },
  ]);
  run(".rays", [
    { opacity: 1, transform: "rotate(0)" },
    { opacity: 0, transform: "rotate(95deg) scale(.5)" },
  ]);
  run(".orbit", [
    { transform: "rotate(-28deg) rotateY(0)" },
    { transform: "rotate(140deg) rotateY(180deg)" },
  ]);
}
export function discard(anchor) {
  const toast = document.querySelector("#toast.show");
  const el = stage(
    anchor?.isConnected ? anchor : toast,
    96,
    1220,
    `<div class="rx-can">
 <div class="rx-sheet"></div>
 <div class="rx-lid"></div><div class="rx-bin"></div></div>`,
  );
  if (!el) return;
  if (toast && !anchor?.isConnected) {
    const rect = toast.getBoundingClientRect();
    const top = rect.top < innerHeight / 2 ? rect.bottom + 12 : rect.top - 100;
    el.style.top = Math.max(8, Math.min(top, innerHeight - 92)) + "px";
  }
  const sheet = el.querySelector(".rx-sheet"),
    lid = el.querySelector(".rx-lid");
  play(
    lid,
    [
      { transform: "rotate(0)" },
      { transform: "rotate(-107deg)", offset: 0.23 },
      { transform: "rotate(-103deg)", offset: 0.7 },
      { transform: "rotate(4deg)", offset: 0.9 },
      { transform: "rotate(0)" },
    ],
    976,
    120,
  );
  play(
    sheet,
    [
      {
        transform: "translate3d(23px,-21px,20px) rotate(24deg) rotateY(65deg)",
        opacity: 0,
      },
      {
        transform: "translate3d(7px,-27px,15px) rotate(-13deg) rotateY(-22deg)",
        opacity: 1,
        offset: 0.34,
      },
      {
        transform: "translate3d(0,19px,-3px) rotate(7deg) scale(.77)",
        opacity: 1,
        offset: 0.92,
      },
      { transform: "translateY(21px)", opacity: 0 },
    ],
    669,
    206,
  );
  play(
    el.querySelector(".rx-can"),
    [
      { transform: "rotateY(-29deg)" },
      { transform: "rotateY(12deg)", offset: 0.62 },
      { transform: "rotateY(5deg) translateY(5px)", offset: 0.78 },
      { transform: "rotateY(0)" },
    ],
    1040,
    100,
  );
}
export function revealThread() {
  const list = document.querySelector(".chat-frame .messages");
  if (!list?.animate) return;
  play(
    list,
    [
      {
        transform:
          "perspective(900px) translate3d(23px,0,-40px) rotateY(-6deg)",
      },
      {
        transform: "perspective(900px) translate3d(0,0,0) rotateY(0)",
      },
    ],
    415,
  ).onfinish = (event) => event.target.cancel();
}
for (const ev of ["resize", "pagehide", "scroll", "pointerdown"])
  globalThis.addEventListener?.(ev, clear, { passive: true });
globalThis.document?.addEventListener("visibilitychange", clear);

const symbols = {
  login: '<path class="shackle" fill="none" stroke="#ffe7b1" stroke-width="7" d="M36 48V35a14 14 0 0 1 28 0v13"/><rect fill="#f7b957" x="26" y="43" width="48" height="36" rx="10"/><path class="trace" d="m40 60 7 7 14-15"/>',
  saved: '<path fill="#ccdaff" d="M29 20h31l12 13v44H29z"/><path fill="#7998ee" d="M60 20v13h12z"/><path class="trace" d="m37 53 9 9 16-18"/>',
  pin: '<path fill="#ffc775" d="m53 16 30 30-8 3-13-4-11 16-2 12-23-23 12-2 16-12-4-12z"/><path class="trace" stroke="#ffe3b2" d="M40 60 21 79"/>',
  star: '<path fill="#ffcc69" d="m50 18 10 20 23 4-17 16 4 23-20-11-20 11 4-23-17-16 23-4z"/>',
};
export function celebrate(kind, anchor) {
  if (!Object.hasOwn(symbols, kind)) return;
  const el = stage(anchor?.isConnected ? anchor : null, 74, 1030,
    '<svg class="rx-celebrate" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#222837"/><circle class="sparkles" cx="50" cy="50" r="46" stroke="#ffce86" fill="none" stroke-width="5" stroke-dasharray="3 21.1"/><g class="badge">' + symbols[kind] + '</g></svg>');
  if (!el) return;
  play(el.querySelector(".badge"), [
    {transform:kind === "pin" ? "translate(18px,-18px)" : "rotate(-24deg) scale(.45)"},
    {transform:"rotate(5deg) scale(1.08)",offset:.64},
    {transform:"none"},
  ], 520, 75);
  play(el.querySelector(".sparkles"), [
    {transform:"scale(.6)",opacity:0}, {opacity:1,offset:.45},
    {transform:"scale(1.28) rotate(20deg)",opacity:0},
  ], 500, 290);
  const lock = el.querySelector(".shackle"), trace = el.querySelector(".trace");
  if (lock) play(lock, [{transform:"translateY(-9px) rotate(-14deg)"},{transform:"none"}],360,210);
  if (trace) play(trace,[{strokeDashoffset:45},{strokeDashoffset:0}],295,472);
}

// Small independent scenes use the same disposable layer as the sun and moon.
const skies = {
  galaxy: ["#59379b", "#140e38",
    `<g class="spiral">
      <path d="M14 53C12 3 88 3 79 46C74 70 35 69 39 47C31 63 63 81 91 48C83 100 6 97 21 50C30 27 66 35 61 55C73 30 27 24 14 53" fill="url(#rx-nebula)"/>
      <g fill="none" stroke="#ffe8ff" stroke-width="1.3" stroke-linecap="round">
        <path d="M26 26C55-1 99 51 54 58M74 74C45 101 1 49 46 42"/>
        <circle cx="50" cy="50" r="36" stroke-dasharray="1 5 1 23"/>
      </g>
      <circle cx="50" cy="50" r="9" fill="#fff2ff"/>
    </g>
    <path class="twinkle" d="M68 9l3 10 10 3-10 3-3 10-3-10-10-3 10-3ZM24 63l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z" fill="#fff"/> `],
  cyan: ["#169fb9", "#033752",
    `<g class="ripples" fill="none" stroke="#8affff"><ellipse cx="50" cy="67" rx="34" ry="12" stroke-width="1.5"/><ellipse cx="50" cy="67" rx="23" ry="8" stroke-width="3"/></g>
    <g class="drop">
      <path d="M50 16C44 29 31 39 31 50a19 19 0 0 0 38 0C69 39 56 29 50 16Z" fill="url(#rx-water)" stroke="#ceffff" stroke-width="1.5"/>
      <path d="M45 36Q35 48 40 54" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="4"/>
    </g>
    <g class="spray" fill="#baffff"><circle cx="23" cy="41" r="3"/><circle cx="74" cy="29" r="4"/><circle cx="79" cy="43" r="2"/></g>`],
  navy: ["#2c5be3", "#061535",
    `<g clip-path="url(#rx-horizon)">
      <path d="M37 17a12 12 0 1 0 7 19a13 13 0 0 1-7-19Z" fill="#fff3cc"/>
      <path d="M64 12l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM77 30l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" fill="white"/>
      <g class="sail"><path d="M51 26V59H28Q43 47 51 26Z" fill="#fff"/><path d="M54 32V59H70Z" fill="#95deff"/>
      <path d="M25 62H76L67 73H34Z" fill="#ffcfa7"/></g>
      <path class="swell" d="M-27 69q13-9 26 0t26 0t26 0t26 0t26 0t26 0V110H-27Z" fill="#2a72df" stroke="#95e4ff" stroke-width="2"/>
      <path class="surf" d="M-25 78q12-8 24 0t24 0t24 0t24 0t24 0t24 0t24 0V105H-25Z" fill="#0b2e84" stroke="#58b6ff" stroke-width="2"/>
    </g>`],
};

export function themeEffect(target, palette, dark) {
  if (!Object.hasOwn(skies, palette)) return eclipse(target, dark);
  const [light, deep, scene] = skies[palette];
  const layer = stage(target?.querySelector(".sample"), 96, 1380, `
    <svg viewBox="0 0 100 100" focusable="false" data-scene="${palette}">
      <defs>
        <radialGradient id="rx-night" cx=".4" cy=".3" r=".75"><stop stop-color="${light}"/><stop offset="1" stop-color="${deep}"/></radialGradient>
        <linearGradient id="rx-nebula" x2=".85" y2="1"><stop stop-color="#8ac9ff"/><stop offset=".5" stop-color="#a487ff"/><stop offset="1" stop-color="#ffb3ee"/></linearGradient>
        <linearGradient id="rx-water" x2=".25" y2="1"><stop stop-color="#ecffff"/><stop offset=".6" stop-color="#4deaf9"/><stop offset="1" stop-color="#0085d5"/></linearGradient>
        <clipPath id="rx-horizon"><circle cx="50" cy="50" r="43"/></clipPath>
      </defs>
      <circle cx="50" cy="50" r="43" fill="url(#rx-night)" stroke="#cfe2ff" stroke-width=".8"/>${scene}
    </svg>`);
  if (!layer) return;
  function move(part, transforms, ms, delay = 0, origin = "50px 50px") {
    const node = layer.querySelector("." + part);
    node.style.transformOrigin = origin;
    play(node, transforms.map(transform => ({ transform })), ms, delay);
  }
  if (palette === "galaxy") {
    move("spiral", ["rotate(-135deg) scale(.45)", "rotate(124deg) scale(1)"], 1360);
    move("twinkle", ["scale(.3)", "scale(1.1)", "scale(.8)", "scale(1)"], 960, 170);
  } else if (palette === "cyan") {
    move("drop", ["translateY(-29px)", "translateY(5px) scale(1.16,.8)", "translateY(-7px)", "translateY(0px)"], 1050, 50);
    move("ripples", ["scale(.1)", "scale(1.15)", "scale(.9)"], 820, 340, "50px 67px");
    move("spray", ["translateY(19px) scale(.45)", "translateY(-5px)", "translateY(8px)"], 740, 330);
  } else {
    move("sail", ["translateX(-24px) rotate(-14deg)", "translateX(0px) rotate(7deg)", "translateX(7px) rotate(-5deg)", "translateX(14px)"], 1350);
    move("swell", ["translateX(-12px)", "translateX(24px)"], 1350);
    move("surf", ["translateX(12px)", "translateX(-26px)"], 1350);
  }
}
