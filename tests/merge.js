// 統合規則の単体試験（ブラウザ不要）: node tests/merge.js
const {ok, finish} = require('./helpers.js');
(async () => {
  const {mergeRecords, accepts, mergeDeleted} = await import('../js/merge.js');
  const r = (id, updated, v) => ({id, updated, v});
  const T1 = '2026-12-01T00:00:00.000Z', T2 = '2026-12-02T00:00:00.000Z', T3 = '2026-12-03T00:00:00.000Z';
  let m = mergeRecords([r('a', T1, 'old')], {}, [r('a', T2, 'new')], {});
  ok(m.records.length === 1 && m.records[0].v === 'new', '新しい更新日時が勝つ');
  m = mergeRecords([r('a', T2, 'new')], {}, [r('a', T1, 'old')], {});
  ok(m.records[0].v === 'new', '古いバックアップで上書きしない');
  m = mergeRecords([], {a: T2}, [r('a', T1, 'x')], {});
  ok(m.records.length === 0, '削除後の古い記録は復活しない');
  m = mergeRecords([], {a: T1}, [r('a', T2, 'x')], {});
  ok(m.records.length === 1, '削除より後に更新された記録は残る');
  ok(mergeDeleted({a: T1}, {a: T3, b: 'bad'}).a === T3 && !('b' in mergeDeleted({}, {b: 'bad'})), '墓標は新しい日時を残し、不正な日時は捨てる');
  ok(!accepts(r('a', T1), r('a', T1)), '同時刻は既存を残す');
  finish();
})();
