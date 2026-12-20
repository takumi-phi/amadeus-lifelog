// JSONバックアップと復元（Amadeus と同じ規則）。
// 形式：{app: 'amadeus-lifelog', schema, exported, data: {memos, activities, spans, cards}, deleted: {ストア名: [{id, deleted}]}}
import * as store from './store.js';
import {APP, SCHEMA, STORES, NORMALIZE, BACKUP_WARN_DAYS, CARDS_APP, migrate, normalizeCard, now} from './schema.js';
import {isRecord, isDate, mergeRecords} from './merge.js';

const LAST_BACKUP = 'lastBackup';
const LAST_CHANGE = 'lastChange';

export async function buildBackup() {
  const data = {}, deleted = {};
  const tombs = await store.getDeleted();
  for (const s of STORES) {
    data[s] = await store.getAll(s);
    deleted[s] = Object.entries(tombs[s]).map(([id, t]) => ({id, deleted: t}));
  }
  return {app: APP, schema: SCHEMA, exported: now(), data, deleted};
}

// iPadのSafari・ファイルアプリがShift_JISと誤判定しないよう先頭にBOMを付ける（Biblioscopeと同じ）
export function download(content, name, type) {
  const u = URL.createObjectURL(new Blob(['\uFEFF' + content], {type})), a = document.createElement('a');
  a.href = u; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
export const stamp = () => new Date().toLocaleDateString('sv-SE');

export async function exportJSON() {
  const b = await buildBackup();
  download(JSON.stringify(b, null, 2), 'amadeus-lifelog-' + stamp() + '.json', 'application/json;charset=utf-8');
  await store.setMeta(LAST_BACKUP, b.exported);
  return b;
}

// 読み込んだJSONを検査して、取り込み計画（件数）を作る。まだ書かない
export async function planImport(text) {
  let data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!data || data.app !== APP || typeof data.schema !== 'number' || !data.data || typeof data.data !== 'object') throw Error('Amadeus Life Logのバックアップではありません');
  data = migrate(data);
  const plan = {stores: {}, bad: 0, total: 0};
  const cur = await store.getDeleted();
  for (const s of STORES) {
    const ok = [];
    for (const x of Array.isArray(data.data[s]) ? data.data[s] : []) {
      try { const r = NORMALIZE[s](x); if (!isRecord(r)) throw Error(); ok.push(r); } catch { plan.bad++; }
    }
    const inDel = {};
    for (const t of Array.isArray(data.deleted?.[s]) ? data.deleted[s] : []) if (t && typeof t.id === 'string' && isDate(t.deleted)) inDel[t.id] = t.deleted;
    const have = await store.getAll(s);
    const before = new Map(have.map(r => [r.id, r]));
    const m = mergeRecords(have, cur[s], ok, inDel);
    const after = new Map(m.records.map(r => [r.id, r]));
    let added = 0, updated = 0, blocked = 0;
    for (const r of ok) {
      if (!after.has(r.id)) { if (m.deleted[r.id]) blocked++; continue; }
      if (after.get(r.id) !== r) continue;
      before.has(r.id) ? updated++ : added++;
    }
    const removed = [...before.keys()].filter(id => !after.has(id)).length;
    plan.stores[s] = {records: ok, deleted: inDel, added, updated, removed, blocked};
    plan.total += ok.length;
  }
  return plan;
}

export async function applyImport(plan) {
  for (const [s, p] of Object.entries(plan.stores)) {
    await store.removeMany(s, p.deleted);
    await store.putMany(s, p.records);
  }
  await markChanged();
}

export const markChanged = () => store.setMeta(LAST_CHANGE, now());

// 最終書き出しからの経過日数で警告する
export async function backupState() {
  const last = await store.getMeta(LAST_BACKUP), changed = await store.getMeta(LAST_CHANGE);
  const days = last ? Math.floor((Date.now() - Date.parse(last)) / 86400000) : null;
  const dirty = !!changed && (!last || changed > last);
  return {last, days, warn: dirty && (last === undefined || days >= BACKUP_WARN_DAYS), dirty};
}

// Notion Life Log の日次カードを取り込む。手で貼るJSON（importCards）と自動同期（js/sync.js）で同じ判定を使う。
// 渡し方は {app: 'amadeus-lifelog-cards', cards: [...]} か、カードの配列そのもの。
// 1枚：{id, day: 'YYYY-MM-DD', title, summary, note, tags: [], energy, url, updated}
// 日次カードの正本は Notion の Life Log DB で、この端末では書き換えない。だから中身が違えば Notion 側に合わせる。
// 中身が同じなら何もしない（何度取り込んでも増えない）。生活日のない週次カード（R4）は数えずに除く。
// 1回の取り込みで同じ生活日に別のカードが2枚あれば、その日は自動で上書きせず conflict に数える。

// JSONの文字列を読んで形を確かめる。返り値：{cards: [正規化したカード], bad, weekly}
export function parseCards(text) {
  let data = typeof text === 'string' ? JSON.parse(text.replace(/^\uFEFF/, '').trim()) : text;
  if (Array.isArray(data)) data = {app: CARDS_APP, cards: data};
  if (!data || data.app !== CARDS_APP || !Array.isArray(data.cards)) throw Error('Life Logの日次カードのJSONではありません');
  const fallback = isDate(data.exported) ? data.exported : now();
  const cards = [];
  let bad = 0, weekly = 0;
  for (const x of data.cards) {
    if (x && typeof x === 'object' && !x.day) { weekly++; continue; }
    try {
      const c = normalizeCard({...x, id: typeof x?.id === 'string' && x.id ? x.id : 'day:' + x?.day, updated: isDate(x?.updated) ? x.updated : fallback});
      if (!c.created) c.created = c.updated;
      cards.push(c);
    } catch { bad++; }
  }
  return {cards, bad, weekly};
}

// 端末のカードに統合する。返り値：{added, updated, same, conflict}
export async function mergeCards(cards) {
  const have = new Map((await store.getAll('cards')).map(c => [c.id, c]));
  const byDay = new Map();
  for (const c of cards) byDay.set(c.day, (byDay.get(c.day) || 0) + 1);
  const body = r => JSON.stringify([r.day, r.title, r.summary, r.note, r.tags, r.energy, r.url]);
  const ok = [];
  let added = 0, updated = 0, same = 0, conflict = 0;
  for (const c of cards) {
    if (byDay.get(c.day) > 1) { conflict++; continue; }
    const old = have.get(c.id);
    if (!old) added++;
    else if (body(c) === body(old)) { same++; continue; }
    else {   // 端末の記録より新しい updated にしないと統合の規則（新しい方が勝つ）で入らない
      updated++;
      if (c.updated <= old.updated) { const t = now(); c.updated = t > old.updated ? t : new Date(Date.parse(old.updated) + 1).toISOString(); }
      c.created = old.created || c.created;
    }
    ok.push(c);
  }
  const n = await store.putMany('cards', ok);
  if (n) await markChanged();
  return {added, updated, same, conflict};
}

// 手で貼るJSON。返り値：{added, updated, same, conflict, bad, weekly}
export async function importCards(text) {
  const {cards, bad, weekly} = parseCards(text);
  return {...await mergeCards(cards), bad, weekly};
}
