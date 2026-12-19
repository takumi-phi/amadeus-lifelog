// 統合規則（Biblioscopeの merge() を一般化したもの）。DOMにもIndexedDBにも依存しない純粋関数。
// - 同じIDは更新日時 updated が新しい方を採用する
// - 削除記録（墓標）の削除日時が更新日時以降なら削除が勝ち、古いバックアップから復活させない

export const isDate = s => typeof s === 'string' && s !== '' && !Number.isNaN(Date.parse(s));

// 記録として最低限の形をしているか（id と updated が必須）。中身の検査は各ストアの normalize に任せる
export function isRecord(x) {
  return !!x && typeof x === 'object' && typeof x.id === 'string' && x.id !== '' && isDate(x.updated);
}

// a が b より新しいか（同時刻なら false = 既存を残す）
export const newer = (a, b) => !b || a.updated > b.updated;

// 1件を入れてよいか：既存より新しく、かつ墓標に負けない
export function accepts(incoming, existing, tombstone) {
  if (tombstone && tombstone >= incoming.updated) return false;
  return newer(incoming, existing);
}

// 墓標 {id: 削除日時} の統合。新しい削除日時を残す
export function mergeDeleted(a, b) {
  const out = {...a};
  for (const [id, t] of Object.entries(b || {})) if (isDate(t) && (!out[id] || t > out[id])) out[id] = t;
  return out;
}

// 記録の配列どうしを統合する
export function mergeRecords(aList, aDel, bList, bDel) {
  const deleted = mergeDeleted(aDel, bDel);
  const m = new Map();
  for (const r of [...aList, ...bList]) if (newer(r, m.get(r.id))) m.set(r.id, r);
  const records = [];
  for (const r of m.values()) if (!(deleted[r.id] && deleted[r.id] >= r.updated)) records.push(r);
  return {records, deleted};
}
