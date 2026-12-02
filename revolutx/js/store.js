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
const prefix = "revolutx-v1/";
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
    db = await database,
    kv = window.puter?.kv;
  if (!kv || active === "guest" || !navigator.onLine) return;
  const current = () => cycle === generation && active === scope;
  const entries = await kv.list(prefix + "*", true);
  if (!current()) return;
  const cloud = new Map();
  for (const { key, value } of entries) {
    if (
      !value ||
      typeof value.version !== "string" ||
      !["thread", "msg", "memory", "pref", "favorite"].includes(value.kind) ||
      key !== prefix + value.kind + "/" + value.id
    )
      continue;
    cloud.set(value.kind + "/" + value.id, value);
  }
  for (const [key, remote] of cloud) {
    if (!current()) return;
    const local = records.get(key);
    if (!local || remote.version > local.version) {
      const row = { ...remote, key: active + "/" + key, dirty: false };
      await run(db, "readwrite", (s) => s.put(row));
      if (
        current() &&
        (!records.get(key) || records.get(key).version < row.version)
      )
        records.set(key, row);
    }
  }
  for (const [key, item] of [...records]) {
    if (!current()) return;
    if (!item.dirty) continue;
    const { id, kind, data, version } = item;
    if (cloud.get(key)?.version !== version)
      await kv.set(prefix + key, { id, kind, data, version });
    if (!current() || records.get(key)?.version !== version) continue;
    const clean = { ...item, dirty: false };
    await run(db, "readwrite", (s) => s.put(clean));
    if (current() && records.get(key)?.version === version)
      records.set(key, clean);
  }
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
