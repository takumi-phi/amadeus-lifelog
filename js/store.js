// ブラウザ内保存（IndexedDB）。Biblioscopeの保存規則を引き継ぐ：
// - 書き込みは記録単位。既存より新しいときだけ上書きする（別タブの新しい変更を消さない）
// - 削除は墓標（deleted ストア）を同じトランザクションで書く。古いJSONから復活させない
// - IndexedDBが使えないときはメモリ上の一時保存に切り替え、書き出しを促す
import {accepts, mergeDeleted} from './merge.js';
import {DB_NAME, DB_VERSION, STORES, now} from './schema.js';

const META = 'meta';       // {key, value}：lastBackup など
const DELETED = 'deleted'; // {key: 'ストア名:ID', store, id, deleted}
const channel = 'BroadcastChannel' in self ? new BroadcastChannel('amadeus-lifelog.store') : null;

let db = null;
let memory = null;        // IndexedDBが使えないときの一時保存
export let storageOK = true;

const req = r => new Promise((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
const done = tx => new Promise((ok, ng) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => ng(tx.error || Error('保存を中止しました')); });
const tkey = (store, id) => store + ':' + id;
// 同じトランザクション内の2つの読み取りが揃ったら fn を呼ぶ
function both(a, b, fn) {
  let n = 0; const go = () => { if (++n === 2) fn(a.result, b.result); };
  a.onsuccess = go; b.onsuccess = go;
}

export async function open() {
  try {
    if (!self.indexedDB) throw Error('IndexedDBなし');
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, {keyPath: 'id'});
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, {keyPath: 'key'});
      if (!d.objectStoreNames.contains(DELETED)) d.createObjectStore(DELETED, {keyPath: 'key'});
    };
    r.onblocked = () => console.warn('古い版のAmadeus Life Logが別のタブで開いています');
    db = await req(r);
    db.onversionchange = () => { db.close(); location.reload(); }; // 新しい版が開かれたら譲る
    storageOK = true;
    // Safariの自動削除（7日制限）を避けられるよう永続化を頼む。ホーム画面アプリでは通りやすい
    navigator.storage?.persist?.().catch(() => {});
  } catch (e) {
    db = null; storageOK = false;
    memory = {[META]: new Map(), [DELETED]: new Map(), ...Object.fromEntries(STORES.map(s => [s, new Map()]))};
  }
  return storageOK;
}

export async function getAll(store) {
  if (!db) return [...memory[store].values()];
  return req(db.transaction(store).objectStore(store).getAll());
}

export async function get(store, id) {
  if (!db) return memory[store].get(id);
  return req(db.transaction(store).objectStore(store).get(id));
}

// 1件を保存する。updated を付け直し、既存の方が新しければ書かない（false を返す）
export async function put(store, rec, {touch = true} = {}) {
  if (touch) rec = {...rec, updated: now()};
  if (!rec.created) rec.created = rec.updated;
  return putMany(store, [rec]).then(n => n === 1);
}

// 複数件を一つのトランザクションで入れる。入った件数を返す
export async function putMany(store, recs) {
  if (!db) {
    let n = 0;
    for (const r of recs) if (accepts(r, memory[store].get(r.id), memory[DELETED].get(tkey(store, r.id))?.deleted)) { memory[store].set(r.id, r); n++; }
    return n;
  }
  const tx = db.transaction([store, DELETED], 'readwrite');
  const os = tx.objectStore(store), ds = tx.objectStore(DELETED);
  let n = 0;
  // await を挟むとSafariの古い版でトランザクションが閉じるため、コールバックだけで読む→比べる→書く
  for (const r of recs) both(os.get(r.id), ds.get(tkey(store, r.id)), (old, tomb) => {
    if (accepts(r, old, tomb?.deleted)) { os.put(r); n++; }
  });
  await done(tx);
  if (n) channel?.postMessage({store});
  return n;
}

// 削除：墓標を書いてから消す（同じトランザクション）
export async function remove(store, id, at = now()) {
  return removeMany(store, {[id]: at});
}
export async function removeMany(store, tombs) {
  const entries = Object.entries(tombs);
  if (!entries.length) return;
  if (!db) {
    for (const [id, t] of entries) { memory[DELETED].set(tkey(store, id), {key: tkey(store, id), store, id, deleted: t}); const r = memory[store].get(id); if (r && t >= r.updated) memory[store].delete(id); }
    return;
  }
  const tx = db.transaction([store, DELETED], 'readwrite');
  const os = tx.objectStore(store), ds = tx.objectStore(DELETED);
  for (const [id, t] of entries) both(os.get(id), ds.get(tkey(store, id)), (old, tomb) => {
    if (!tomb || t > tomb.deleted) ds.put({key: tkey(store, id), store, id, deleted: t});
    if (old && t >= old.updated) os.delete(id);
  });
  await done(tx);
  channel?.postMessage({store, ids: entries.map(e => e[0])});
}

// 墓標をストアごとに {id: 削除日時} で返す
export async function getDeleted() {
  const all = db ? await req(db.transaction(DELETED).objectStore(DELETED).getAll()) : [...memory[DELETED].values()];
  const out = Object.fromEntries(STORES.map(s => [s, {}]));
  for (const t of all) if (out[t.store]) out[t.store] = mergeDeleted(out[t.store], {[t.id]: t.deleted});
  return out;
}

export async function getMeta(key) {
  const r = db ? await req(db.transaction(META).objectStore(META).get(key)) : memory[META].get(key);
  return r?.value;
}
export async function setMeta(key, value) {
  if (!db) { memory[META].set(key, {key, value}); return; }
  const tx = db.transaction(META, 'readwrite');
  tx.objectStore(META).put({key, value});
  await done(tx);
}

// 別のタブで保存されたら知らせる
export function onChange(fn) { if (channel) channel.onmessage = e => fn(e.data); }
