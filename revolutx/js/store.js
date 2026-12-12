import { syncData, savedSession } from "./hosting.js";
// Each message has its own record. A reply on another device cannot replace the thread.
const database = new Promise((resolve, reject) => {
  const open = indexedDB.open("revolutx-studio-v1", 1);
  open.onupgradeneeded = () =>
    open.result.createObjectStore("records", { keyPath: "key" });
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
function run(db, mode, job) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("records", mode),
      request = job(tx.objectStore("records"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Gravação interrompida."));
  });
}
export let scope = "guest",
  records = new Map();
let generation = 0,
  ongoing = null,
  again = false;

export const own = (kind, id) => records.get(kind + "/" + id)?.data || null;
export const all = (kind) =>
  [...records.values()]
    .filter((r) => r.kind === kind && r.data)
    .map((r) => r.data);
export async function useScope(value) {
  const cycle = ++generation;
  scope = value;
  records = new Map();
  const list = await run(await database, "readonly", (s) =>
    s.getAll(IDBKeyRange.bound(value + "/", value + "/\uffff")),
  );
  if (cycle === generation)
    for (const row of list) records.set(row.kind + "/" + row.id, row);
}
export async function write(kind, id, data) {
  const version =
    Date.now().toString(36).padStart(10, "0") + "-" + crypto.randomUUID();
  const row = {
    key: scope + "/" + kind + "/" + id,
    kind,
    id,
    data: data === null ? null : { ...data, id },
    version,
    dirty: scope !== "guest",
  };
  const db = await database,
    g = scope;
  await run(db, "readwrite", (s) => s.put(row));
  if (scope !== g) return;
  records.set(kind + "/" + id, row);
  if (scope !== "guest") queueMicrotask(() => sync().catch(() => {}));
}
export function savePref(id, value) {
  return write("pref", id, { value });
}
export function pref(id, fallback) {
  return own("pref", id)?.value ?? fallback;
}
async function transfer() {
  const active = scope,
    cycle = generation,
    db = await database;
  if (active === "guest" || !navigator.onLine) return;
  const current = () =>
    cycle === generation &&
    active === scope &&
    active === "user-" + savedSession()?.user?.uuid;
  const cursorKey = active + "/_sync/cursor";
  let cursor = records.get("_sync/cursor")?.cursor || 0;
  for (const item of [...records.values()]) {
    if (!current()) return;
    if (!item.dirty) continue;
    const { id, kind, data, version } = item;
    await syncData({ row: { id, kind, data, version } });
    if (!current()) return;
    const winner = await mergeRecord(db, { ...item, dirty: false });
    if (current()) records.set(kind + "/" + id, winner);
  }
  while (current()) {
    const page = await syncData({ after: cursor });
    for (const row of page.rows) {
      if (!current()) return;
      const key = row.kind + "/" + row.id;
      const winner = await mergeRecord(db, {
        ...row,
        key: active + "/" + key,
        dirty: false,
      });
      if (current()) records.set(key, winner);
    }
    if (!current() || !page.rows.length) return;
    cursor = page.cursor;
    const meta = { key: cursorKey, id: "cursor", kind: "_sync", cursor };
    await run(db, "readwrite", (s) => s.put(meta));
    if (current()) records.set("_sync/cursor", meta);
    if (!page.more) return;
  }
}
function mergeRecord(db, incoming) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("records", "readwrite"),
      table = tx.objectStore("records");
    const read = table.get(incoming.key);
    let winner;
    read.onsuccess = () => {
      winner = read.result?.version > incoming.version ? read.result : incoming;
      if (winner === incoming) table.put(winner);
    };
    tx.oncomplete = () => resolve(winner);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export async function sync() {
  if (scope === "guest" || !navigator.onLine) return;
  if (ongoing) {
    again = true;
    return ongoing;
  }
  ongoing = (async () => {
    try {
      do {
        again = false;
        await transfer();
      } while (again);
      window.dispatchEvent(new CustomEvent("rx-sync", { detail: "ok" }));
    } catch (e) {
      window.dispatchEvent(new CustomEvent("rx-sync", { detail: "pending" }));
      throw e;
    } finally {
      ongoing = null;
    }
  })();
  return ongoing;
}

export async function eraseScope(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) return;
  const value = "user-" + id;
  if (scope === value) {
    generation++;
    records = new Map();
    scope = "guest";
  }
  await run(await database, "readwrite", (s) =>
    s.delete(IDBKeyRange.bound(value + "/", value + "/\uffff")),
  );
  localStorage.removeItem("rx-portrait:" + id);
  localStorage.removeItem("rx-notify:" + value);
  for (const key of Object.keys(localStorage))
    if (key.startsWith("rx-draft:" + value + ":")) localStorage.removeItem(key);
  sessionStorage.removeItem("rx-launch:" + id);
}

export async function importLocalRecords(from, to) {
  if (![from, to].every((id) => /^[a-f0-9]{64}$/.test(id)) || from === to)
    return;
  const db = await database,
    prefix = "user-" + from + "/",
    dest = "user-" + to + "/";
  const rows = await run(db, "readonly", (s) =>
    s.getAll(IDBKeyRange.bound(prefix, prefix + "\uffff")),
  );
  for (const row of rows) {
    if (row.kind === "_sync") continue;
    await mergeRecord(db, { ...row, key: dest + row.kind + "/" + row.id });
  }
  const old = "rx-draft:user-" + from + ":";
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(old)) continue;
    const next = "rx-draft:user-" + to + ":" + key.slice(old.length);
    if (localStorage.getItem(next) === null)
      localStorage.setItem(next, localStorage.getItem(key));
  }
  await eraseScope(from);
}
