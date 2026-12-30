import {temporary,temporaryId} from "./temporary.js";
import { syncData, savedSession, batchSync } from "./hosting.js";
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
// Invalidate the recency index only for changes affecting conversation rows.
export let threadRevision = 0;
function putRecord(key, row) {
  if ((row.kind === "thread" || row.kind === "msg") && records.get(key)?.version !== row.version)
    threadRevision++;
  records.set(key, row);
}
let generation = 0,
  ongoing = null,
  again = false;

export const own = (kind, id) => temporary.own(kind,id) || records.get(kind + "/" + id)?.data || null;
export const all = (kind) =>
  [...records.values()]
    .filter((r) => r.kind === kind && r.data)
    .map((r) => r.data);
export async function useScope(value) {
  const cycle = ++generation;
  scope = value;
  records = new Map();
  threadRevision++;
  const list = await run(await database, "readonly", (s) =>
    s.getAll(IDBKeyRange.bound(value + "/", value + "/\uffff")),
  );
  if (cycle === generation)
    for (const row of list) putRecord(row.kind + "/" + row.id, row);
}
export async function write(kind, id, data, checkpoint = false) {
  if(temporaryId(id) || temporaryId(data?.thread))return temporary.write(kind,id,data);
  const version =
    Date.now().toString(36).padStart(10, "0") + "-" + crypto.randomUUID();
  const row = {
    key: scope + "/" + kind + "/" + id,
    kind,
    id,
    data: data === null ? null : { ...data, id },
    version,
    dirty: !checkpoint && scope !== "guest",
  };
  const g = scope,
    cycle = generation,
    db = await database;
  if (cycle !== generation) return;
  await run(db, "readwrite", (s) => s.put(row));
  if (scope !== g || cycle !== generation) return;
  putRecord(kind + "/" + id, row);
  if (!checkpoint && scope !== "guest")
    queueMicrotask(() => sync().catch(() => {}));
}
// Mark the thread and its messages deleted in one IndexedDB transaction.
// An interrupted write must not leave a partially deleted conversation.
export async function deleteThread(id, ids) {
  const cycle = generation,
    active = scope;
  const rows = [["thread", id], ...ids.map((id) => ["msg", id])].map(
    ([kind, id]) => ({
      key: active + "/" + kind + "/" + id,
      kind,
      id,
      data: null,
      dirty: active !== "guest",
      version:
        Date.now().toString(36).padStart(10, "0") + "-" + crypto.randomUUID(),
    }),
  );
  const db = await database;
  if (cycle !== generation) return;
  await run(db, "readwrite", (s) => {
    let req;
    for (const row of rows) req = s.put(row);
    return req;
  });
  if (cycle !== generation) return;
  for (const row of rows) putRecord(row.kind + "/" + row.id, row);
  if (active !== "guest") queueMicrotask(() => sync().catch(() => {}));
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
  let changed = false;
  const cursorKey = active + "/_sync/cursor";
  let cursor = records.get("_sync/cursor")?.cursor || 0;
  const pending = [...records.values()].filter((item) => item.dirty);
  const encoder = new TextEncoder();
  for (let offset = 0; offset < pending.length;) {
    if (!current()) return;
    const batch = [];
    let bytes = 0;
    while (offset < pending.length && batch.length < (batchSync ? 96 : 1)) {
      const { id, kind, data, version } = pending[offset];
      const row = { id, kind, data, version };
      const size = encoder.encode(JSON.stringify(row)).length + 1;
      if (batch.length && bytes + size > 540000) break;
      batch.push(row);
      bytes += size;
      offset++;
    }
    const result = await syncData(
      batch.length > 1 ? { batch } : { row: batch[0] },
    );
    if (!result.ok || (batch.length > 1 && result.accepted !== batch.length))
      throw Error("Sincronização não confirmada.");
    for (const row of batch) {
      if (!current()) return;
      const name = row.kind + "/" + row.id;
      const winner = await mergeRecord(db, {
        ...row,
        key: active + "/" + name,
        dirty: false,
      });
      if (current()) putRecord(name, winner);
    }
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
      if (current()) {
        if (records.get(key)?.version !== winner.version) changed = true;
        putRecord(key, winner);
      }
    }
    if (!current()) return;
    if (!page.rows.length) break;
    cursor = page.cursor;
    const meta = { key: cursorKey, id: "cursor", kind: "_sync", cursor };
    await run(db, "readwrite", (s) => s.put(meta));
    if (current()) records.set("_sync/cursor", meta);
    if (!page.more) break;
  }
  if (changed && current()) window.dispatchEvent(new Event("rx-remote"));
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
  if (scope === "guest") return;
  if (!navigator.onLine) {
    window.dispatchEvent(new CustomEvent("rx-sync", { detail: "pending" }));
    return;
  }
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
    threadRevision++;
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
