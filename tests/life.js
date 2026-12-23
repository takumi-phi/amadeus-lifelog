// 生活ログ計算の単体試験（ブラウザ不要）: node tests/life.js
const {ok, finish} = require('./helpers.js');
(async () => {
  const L = await import('../js/life.js');
  const J = s => Date.parse(s + '+09:00');   // 日本時間の文字列 → ms

  // 生活日（K-05）
  ok(L.lifeDay(J('2026-12-19T03:59:59')) === '2026-12-18', '4時区切り：3:59は前日');
  ok(L.lifeDay(J('2026-12-19T04:00:00')) === '2026-12-19', '4時区切り：4:00は当日');
  ok(L.lifeDay(J('2026-12-19T01:00:00'), 0) === '2026-12-19', '0時区切りは暦日のまま');
  ok(L.lifeDay('2026-12-18T16:30:00.000Z') === '2026-12-18', 'ISO文字列も受け取る（JST 1:30 → 前日）');
  ok(L.mondayOf('2026-12-20') === '2026-12-14' && L.mondayOf('2026-12-14') === '2026-12-14', '週は月曜始まり');
  ok(L.dayLabel('2026-12-19') === '12/19（土）', '曜日つきの表示');

  // 余力タップ
  const M = (at, text) => ({at, text});
  ok(L.lastEnergy([M('2026-12-19T09:00:00Z', '余力：余力なし'), M('2026-12-19T01:00:00Z', '余力：普通'), M('2026-12-19T10:00:00Z', '散歩した')]) === '余力なし', '余力はその日の最後のタップ');
  ok(L.lastEnergy([M('2026-12-19T01:00:00Z', '余力：まあまあ'), M('2026-12-19T02:00:00Z', '今日は余力：普通')]) === '', '形の違うメモは余力とみなさない');

  // 0時またぎの分割（日曜23:30〜月曜0:30 → 30分ずつ）
  const p = L.splitSpan(J('2026-12-20T23:30:00'), J('2026-12-21T00:30:00'));
  ok(p.length === 2 && p[0].day === '2026-12-20' && p[0].sec === 1800 && p[1].day === '2026-12-21' && p[1].sec === 1800, '日曜23:30〜月曜0:30は30分ずつ');
  const q = L.splitSpan(J('2026-12-20T23:30:00'), J('2026-12-21T00:30:00'), 4);
  ok(q.length === 1 && q[0].day === '2026-12-20', '生活日（4時区切り）では分けない');
  const three = L.splitSpan(J('2026-12-18T22:00:00.400'), J('2026-12-21T01:00:00.900'));
  ok(three.length === 4 && three.reduce((a, x) => a + x.sec, 0) === Math.floor(J('2026-12-21T01:00:00.900') / 1000) - Math.floor(J('2026-12-18T22:00:00.400') / 1000), '複数日でも合計の秒は変わらない');

  // 集計
  const now = J('2026-12-21T09:00:00');
  const spans = [
    {name: '研究', start: new Date(J('2026-12-20T23:30:00')).toISOString(), end: new Date(J('2026-12-21T00:30:00')).toISOString()},
    {name: '読書', start: new Date(J('2026-12-15T10:00:00')).toISOString(), end: new Date(J('2026-12-15T12:15:00')).toISOString()},
    {name: '開発', start: new Date(J('2026-12-21T08:00:00')).toISOString(), end: ''},
  ];
  const cal = L.totalsByDay(spans, now, 0);
  ok(cal['2026-12-20']['研究'] === 1800 && cal['2026-12-21']['研究'] === 1800, '暦日の集計は0時で分ける');
  ok(cal['2026-12-21']['開発'] === 3600, '計測中は今の時刻まで数える');
  const wk = L.sumRange(cal, '2026-12-14', '2026-12-20');
  ok(wk.length === 2 && wk[0].name === '読書' && wk[0].sec === 8100 && wk[1].sec === 1800, '週の合計（月〜日）');
  ok(L.fmtDur(8100) === '2時間15分' && L.fmtDur(1800) === '30分' && L.fmtDur(7200) === '2時間', '時間の表示');
  ok(L.fmtClock(3725) === '1:02:05', '経過時間の表示');
  ok(L.overlaps(spans[2], {start: new Date(J('2026-12-21T08:30:00')).toISOString(), end: new Date(J('2026-12-21T08:40:00')).toISOString()}, now), '計測中の区間との重なりを見つける');
  ok(!L.overlaps(spans[0], {start: spans[0].end, end: new Date(J('2026-12-21T01:00:00')).toISOString()}, now), '端が接するだけなら重ならない');

  // CSV（Tempo形式）
  const csv = L.toCSV(spans, now, '2026-12-20', '2026-12-21');
  const rows = csv.trim().split('\r\n');
  ok(rows[0] === '活動,開始日時(JST),終了日時(JST),秒数', 'CSVの見出しはTempoと同じ');
  ok(rows.length === 4 && rows[1] === '研究,2026-12-20 23:30:00,2026-12-21 00:00:00,1800' && rows[2] === '研究,2026-12-21 00:00:00,2026-12-21 00:30:00,1800', 'CSVは0時で分け、時刻は日本時間');
  ok(rows[3].startsWith('開発,2026-12-21 08:00:00,2026-12-21 09:00:00,3600'), '計測中は出力時点まで');
  ok(L.toCSV([{name: 'a,"b"', start: spans[1].start, end: spans[1].end}], now).includes('"a,""b"""'), 'CSVの引用');

  // 想起検索
  const memos = [{at: new Date(J('2026-12-19T01:00:00')).toISOString(), text: 'ドゥルーズの反復を読み返した'}, {at: new Date(J('2026-12-17T21:00:00')).toISOString(), text: '散歩'}];
  const cards = [{day: '2026-12-16', title: '発表準備', summary: '差異と反復のレジュメ', note: '', tags: ['研究']}];
  const r = L.recall({memos, cards, spans}, '反復');
  ok(r.length === 2 && r[0].kind === 'MEMO' && r[0].day === '2026-12-18' && r[1].kind === 'CARD', 'メモ（生活日）とカードを新しい順に');
  ok(L.recall({memos, cards, spans}, '研究')[0].kind === 'TEMPO', '活動名でも見つかる');
  ok(L.recall({memos, cards, spans}, 'ﾄﾞｩﾙｰｽﾞ 読み').length === 1, '半角カナ・AND検索');
  ok(L.split('反復と反復', ['反復']).filter(x => x.hit).length === 2, 'ハイライト');

  // 週次まとめ
  const md = L.digestMarkdown({from: '2026-12-14', to: '2026-12-20', totals: wk, memos, cards});
  ok(md.startsWith('# 週次｜12/14〜12/20') && md.includes('- 読書：2時間15分') && md.includes('12/18（金） 01:00 ドゥルーズ') && md.includes('12/16（水） 発表準備'), '週次まとめの下書き');

  // Tempo の CSV を読む
  const tcsv = '\uFEFF活動,開始日時(JST),終了日時(JST),秒数\r\n研究,2026-12-20 23:30:00,2026-12-21 00:00:00,1800\r\n研究,2026-12-21 00:00:00,2026-12-21 00:30:00,1800\r\n睡眠,2026-12-21 01:00:00,2026-12-21 08:00:00,25200\r\n"読書,小説",2026/12/21 9:00,2026/12/21 9:45,2700\r\n壊れた行,x,y,0\r\n';
  const t = L.parseTempoCSV(tcsv);
  ok(t.spans.length === 2 && t.spans[0].name === '研究' && t.spans[0].start === new Date(J('2026-12-20T23:30:00')).toISOString() && t.spans[0].end === new Date(J('2026-12-21T00:30:00')).toISOString(), 'Tempo CSV：0時で分かれた行を1区間に戻す');
  ok(t.spans[1].name === '読書,小説' && t.skipped === 1 && t.bad === 1, 'Tempo CSV：引用・別の日付表記・睡眠は取り込まない・壊れた行を数える');
  ok(L.toCSV(t.spans.map(x => ({...x})), now).split('\r\n')[1] === '研究,2026-12-20 23:30:00,2026-12-21 00:00:00,1800', '書き出したCSVと同じ形に戻る');
  let threw = false; try { L.parseTempoCSV('a,b\n1,2'); } catch { threw = true; }
  ok(threw, 'Tempo以外のCSVは断る');
  finish();
})();
