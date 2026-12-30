const paths = {
  temporary:'<path stroke-dasharray="3 3" d="M21 11.5a9 9 0 0 1-12.6 8.3L3 21l1.3-5.1A9 9 0 1 1 21 11.5Z"/><path d="M12 7v5l3 1.5"/>',
  house: '<path d="m3 10 8-7a1.5 1.5 0 0 1 2 0l8 7v9a2 2 0 0 1-2 2h-4v-6a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v6H5a2 2 0 0 1-2-2z"/>',
  apps: '<g fill="currentColor" stroke="none"><circle cx="7" cy="7" r="4"/><circle cx="17" cy="7" r="4"/><circle cx="7" cy="17" r="4"/><circle cx="17" cy="17" r="4"/></g>',
  gear: '<path d="m10 2-.8 2.2-2.1 1.2-2.3-.3-2.1 3.6 1.4 1.9V13.4l-1.4 1.9 2.1 3.6 2.3-.3 2.1 1.2L10 22h4l.8-2.2 2.1-1.2 2.3.3 2.1-3.6-1.4-1.9v-2.8l1.4-1.9-2.1-3.6-2.3.3-2.1-1.2L14 2Z"/><circle cx="12" cy="12" r="3.6"/>',
  bell: '<path d="M18 9a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8M10 20q2 2 4 0"/>',
  logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 7l5 5-5 5M8 12h11"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="3"/><path d="M8 21h8m-4-4v4"/>',
  terminal: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m6 9 3 3-3 3m6 0h5"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/>',
  speaker: '<path d="M11 4 6 8H3v8h3l5 4zM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><circle cx="6" cy="12" r="3"/><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4"/>',
  more: '<circle cx="12" cy="5" r="1.15" fill="currentColor"/><circle cx="12" cy="12" r="1.15" fill="currentColor"/><circle cx="12" cy="19" r="1.15" fill="currentColor"/>',
  compose:
    '<path d="M13 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M9 15l1-4 9-9 3 3-9 9z"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0 0 14 0m-7 7v5m-4 0h8"/>',
  image:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m4 18 6-6 4 3 3-5 4 7"/>',
  home: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  chat: '<path d="M20 12a8 8 0 0 1-8 8H5l-3 2 1-6A8 8 0 1 1 20 12Z"/><path d="M7 10h9m-9 4h6"/>',
  library: '<path d="m3 5 3-1 5 15-3 1zM11 4h4v15h-4zm7 1h3v14h-3z"/>',
  memory:
    '<rect x="6" y="6" width="12" height="12" rx="3"/><rect x="10" y="10" width="4" height="4" rx="1"/><path d="M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  settings:
    '<path d="M4 7h5m4 0h7M4 17h9m4 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  install: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  user: '<circle cx="12" cy="8" r="3.3"/><path d="M5 20v-2a7 6 0 0 1 14 0v2"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  clip: '<path d="m8 14 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9a4 4 0 0 1 6 0"/>',
  send: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  wave: '<path d="M3 12h3l3-7 5 14 3-7h4"/>',
  code: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-14-3 18"/>',
  pen: '<path d="m4 16 11-11 4 4L8 20l-5 1zM13 7l4 4"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  spark:
    '<path d="m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6z"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  trash: '<path d="M3 6h18m-15 0 1 15h10l1-15M9 6V3h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v13h5"/>',
  pin: '<path d="m15 3 6 6-3 1-4 5-2 1-2-2-6 6m6-6-2-2 1-2 5-4z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  login: '<path d="M13 4h7v16h-7M3 12h12m-5-5 5 5-5 5"/>',
  folder: '<path d="M3 6h7l2 3h9v11H3z"/>',
  sliders:
    '<path d="M6 3v7m0 4v7m6-18v12m0 4v2m6-18v4m0 4v10M3 10h6m0 5h6m0-8h6"/>',
  command:
    '<path d="M8 8V5a3 3 0 1 0-3 3h14a3 3 0 1 0-3-3v14a3 3 0 1 0 3-3H5a3 3 0 1 0 3 3z"/>',
  pause: '<path d="M8 5v14m8-14v14"/>',
  play: '<path d="m7 4 13 8-13 8z"/>',
  smartphone:
    '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M10 18h4"/>',
  refresh: '<path d="M19 8a8 8 0 1 0 1 7M19 3v5h-5"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
};
export function icon(name, size = 18) {
  return (
    '<svg class="ico" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (paths[name] || "") +
    "</svg>"
  );
}
export const mark = '<span class="mark" aria-hidden="true"></span>';
export function esc(value = "") {
  return String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
