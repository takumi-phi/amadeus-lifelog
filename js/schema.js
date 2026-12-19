// データの形。JSONバックアップの schema 版番号もここで管理する。
// 生活データはリポジトリに入れない（端末のIndexedDBとJSONバックアップだけに置く）。
import {isDate} from './merge.js';
import {isDay} from './life.js';

export const APP = 'amadeus-lifelog';
export const SCHEMA = 1;            // JSONバックアップの形式版。形を変えたら上げ、migrate() に変換を足す
export const DB_NAME = 'amadeus-lifelog';
export const DB_VERSION = 1;        // IndexedDBの版。ストアを増やしたら上げる
export const STORES = ['memos', 'activities', 'spans', 'cards']; // バックアップ・統合の対象
export const BACKUP_WARN_DAYS = 7;  // 最終書き出しからこの日数を超えたら警告
export const CARDS_APP = 'amadeus-lifelog-cards'; // Notion Life Log の日次カードを渡すJSONの印

// 初めて開いたときの活動（あとで足す・名前を変える・隠すことができる）
export const DEFAULT_ACTIVITIES = ['研究', '読書', '開発', '仕事', '学習', '筋トレ', '家事', '休憩'];
export const ENERGY = ['余裕あり', '普通', '余力なし', '不明']; // Notion Life Log の「余力」と同じ

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

const str = v => typeof v === 'string' ? v : '';
const base = x => {
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id) throw Error('IDがない');
  return {id: x.id, created: isDate(x.created) ? x.created : '', updated: isDate(x.updated) ? x.updated : ''};
};

// 一言メモ（R3）：at は書いた時刻。生活日は表示のたびに at と区切り時刻から決める
function normalizeMemo(x) {
  const m = base(x);
  m.at = isDate(x.at) ? x.at : m.created;
  m.text = str(x.text);
  if (!isDate(m.at) || !m.text.trim()) throw Error('メモの形が不正');
  return m;
}

// 活動（Tempo のボタン）
function normalizeActivity(x) {
  const a = base(x);
  a.name = str(x.name).trim();
  if (!a.name) throw Error('活動名がない');
  a.order = Number.isFinite(x.order) ? x.order : 0;
  a.hidden = x.hidden === true;
  return a;
}

// 計測区間：1区間1件。end が空なら計測中。name は計測したときの活動名（あとで活動名を変えても過去の集計は変わらない）
function normalizeSpan(x) {
  const s = base(x);
  s.activityId = str(x.activityId);
  s.name = str(x.name).trim();
  s.start = isDate(x.start) ? x.start : '';
  s.end = isDate(x.end) ? x.end : '';
  if (!s.name || !s.start || (s.end && s.end < s.start)) throw Error('区間の形が不正');
  return s;
}

// Notion Life Log の日次カード（取り込んだもの。この端末では読むだけ）
export function normalizeCard(x) {
  const c = base(x);
  c.day = isDay(x.day) ? x.day : '';
  if (!c.day) throw Error('生活日がない');
  c.title = str(x.title);
  c.summary = str(x.summary);
  c.note = str(x.note);
  c.tags = Array.isArray(x.tags) ? x.tags.filter(t => typeof t === 'string' && t).slice(0, 20) : [];
  c.energy = ENERGY.includes(x.energy) ? x.energy : '';
  c.url = /^https:\/\/(app\.notion\.com|www\.notion\.so)\//.test(str(x.url)) ? x.url : '';
  return c;
}

export const NORMALIZE = {memos: normalizeMemo, activities: normalizeActivity, spans: normalizeSpan, cards: normalizeCard};

// 古い schema のバックアップを現在の形へ変換する
export function migrate(data) {
  if (data.schema === SCHEMA) return data;
  throw Error('対応していない形式版です（schema ' + data.schema + '）');
}
