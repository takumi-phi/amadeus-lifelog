// 生活ログの計算（純粋関数。DOMにもIndexedDBにも依存しない）
// 時刻は ISO 文字列で保存し、日付の計算は日本時間（UTC+9、夏時間なし）で行う。

export const JST = 9 * 3600e3;
const H = 3600e3;

export const jstDate = ms => new Date(ms + JST).toISOString().slice(0, 10);          // 'YYYY-MM-DD'
export const jstTime = ms => new Date(ms + JST).toISOString().slice(11, 16);         // 'HH:MM'
export const jstLocal = ms => new Date(ms + JST).toISOString().slice(0, 16);         // datetime-local の値
export const jstDateTime = ms => { const s = new Date(ms + JST).toISOString(); return s.slice(0, 10) + ' ' + s.slice(11, 19); };
export const fromLocal = v => Date.parse(v + ':00+09:00');                          // datetime-local（日本時間）→ ms
export const jstMidnight = day => Date.parse(day + 'T00:00:00Z') - JST;              // その日の日本時間0時
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = day => '日月火水木金土'[new Date(day + 'T00:00:00Z').getUTCDay()];
export const mondayOf = day => addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7)); // 週は月曜始まり
export const md = day => +day.slice(5, 7) + '/' + +day.slice(8, 10);
export const dayLabel = day => md(day) + '（' + weekday(day) + '）';
export const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

// 生活日：区切り時刻 h（時）より前は前日に入れる。25時就寝なら4時区切りで夜の行動が前日に残る（企画書 K-05）
export const lifeDay = (msOrIso, h = 4) => jstDate((typeof msOrIso === 'number' ? msOrIso : Date.parse(msOrIso)) - h * H);

// 区間 [s, e) を「日本時間0時＋offsetH時」の境界ごとに分ける。秒は端数を切り捨てた時刻の差で数える（分けても合計が変わらない）
export function splitSpan(s, e, offsetH = 0) {
  const out = [];
  while (s < e) {
    const day = jstDate(s - offsetH * H);
    const next = jstMidnight(addDays(day, 1)) + offsetH * H;
    const end = Math.min(e, next);
    out.push({day, start: s, end, sec: Math.floor(end / 1000) - Math.floor(s / 1000)});
    s = end;
  }
  return out;
}

// 区間の終わり。計測中（end が空）は nowMs までの暫定値
const endOf = (sp, nowMs) => sp.end ? Date.parse(sp.end) : nowMs;

// 日ごと・活動ごとの秒数 {day: {活動名: 秒}}。offsetH=0 で暦日（週次集計・CSV）、生活日の区切りで生活日（TIMELINE）
export function totalsByDay(spans, nowMs, offsetH = 0) {
  const m = {};
  for (const sp of spans) {
    const s = Date.parse(sp.start), e = endOf(sp, nowMs);
    if (!(e > s)) continue;
    for (const p of splitSpan(s, e, offsetH)) { const d = (m[p.day] ||= {}); d[sp.name] = (d[sp.name] || 0) + p.sec; }
  }
  return m;
}

// from〜to（両端を含む）の合計を、秒の多い順に [{name, sec}]
export function sumRange(byDay, from, to) {
  const t = {};
  for (const [day, acts] of Object.entries(byDay)) if (day >= from && day <= to) for (const [n, s] of Object.entries(acts)) t[n] = (t[n] || 0) + s;
  return Object.entries(t).map(([name, sec]) => ({name, sec})).sort((a, b) => b.sec - a.sec || a.name.localeCompare(b.name));
}

export const fmtDur = sec => { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? h + '時間' + (m ? m + '分' : '') : m + '分'; };
export const fmtClock = sec => { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'); };

// 2つの区間が重なるか（計測中は nowMs まで）
export const overlaps = (a, b, nowMs) => Date.parse(a.start) < endOf(b, nowMs) && Date.parse(b.start) < endOf(a, nowMs);

// CSV（紅莉栖班 Tempo と同じ列）：活動、開始日時(JST)、終了日時(JST)、秒数。
// 日本時間0時をまたぐ区間は日別に分ける。計測中の区間は出力時点までの暫定値。from〜to は暦日（両端を含む、空なら全期間）
const cell = v => /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
export function toCSV(spans, nowMs, from = '', to = '') {
  const rows = [];
  for (const sp of spans) {
    const s = Date.parse(sp.start), e = endOf(sp, nowMs);
    if (!(e > s)) continue;
    for (const p of splitSpan(s, e, 0)) if ((!from || p.day >= from) && (!to || p.day <= to)) rows.push([p.start, sp.name, p.end, p.sec]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  return ['活動,開始日時(JST),終了日時(JST),秒数', ...rows.map(r => [cell(r[1]), jstDateTime(r[0]), jstDateTime(r[2]), r[3]].join(','))].join('\r\n') + '\r\n';
}

// ---- 余力タップ ------------------------------------------------------------
// 余力は「余力：普通」という一行メモとして残す（データの形を増やさず、直す・消す・検索・バックアップがそのまま使える）。
export const ENERGY_TAPS = ['余裕あり', '普通', '余力なし'];
export const energyText = v => '余力：' + v;
export const energyOf = text => ENERGY_TAPS.find(v => energyText(v) === String(text).trim()) || '';
// その日のメモのうち、いちばん新しい余力タップの値（なければ空）
export const lastEnergy = memos => memos.filter(m => energyOf(m.text)).sort((a, b) => a.at.localeCompare(b.at)).map(m => energyOf(m.text)).pop() || '';

// ---- 想起検索（RECALL） ----------------------------------------------------
export const norm = s => String(s ?? '').normalize('NFKC').toLowerCase();
export const terms = q => norm(q).split(/\s+/).filter(Boolean);

// 文字列を、検索語に当たる部分とそれ以外に分ける（ハイライト用）
export function split(text, ts) {
  if (!ts.length) return [{text, hit: false}];
  const n = norm(text);
  if (n.length !== text.length) return [{text, hit: false}]; // NFKCで長さが変わる文字があれば光らせない（位置がずれるため）
  const marks = new Array(text.length).fill(false);
  for (const t of ts) { let i = n.indexOf(t); while (t && i >= 0) { marks.fill(true, i, i + t.length); i = n.indexOf(t, i + 1); } }
  const out = [];
  for (let i = 0; i < text.length; i++) { const last = out[out.length - 1]; if (last && last.hit === marks[i]) last.text += text[i]; else out.push({text: text[i], hit: marks[i]}); }
  return out;
}
const snippet = (text, ts, len = 70) => {
  const n = norm(text); let i = ts.length ? Math.min(...ts.map(t => { const k = n.indexOf(t); return k < 0 ? Infinity : k; })) : 0;
  if (!Number.isFinite(i)) i = 0;
  const s = Math.max(0, i - 20);
  return (s ? '…' : '') + text.slice(s, s + len) + (s + len < text.length ? '…' : '');
};

// 一言メモ・Notionの日次カード・活動名（その日に計測した活動）を探す。空白区切りはAND。新しい日から
export function recall({memos = [], cards = [], spans = []}, q, h = 4) {
  const ts = terms(q);
  if (!ts.length) return [];
  const hit = s => { const n = norm(s); return ts.every(t => n.includes(t)); };
  const out = [];
  for (const m of memos) if (hit(m.text)) out.push({kind: 'MEMO', day: lifeDay(m.at, h), at: m.at, label: jstTime(Date.parse(m.at)), snippet: snippet(m.text, ts)});
  for (const c of cards) {
    const all = [c.title, c.summary, c.note, (c.tags || []).join(' ')].join(' ');
    if (hit(all)) out.push({kind: 'CARD', day: c.day, at: c.day, label: c.title || dayLabel(c.day), snippet: snippet([c.summary, c.note].filter(Boolean).join(' ／ ') || c.title, ts)});
  }
  const days = {};
  for (const sp of spans) if (hit(sp.name)) { const d = lifeDay(sp.start, h); (days[d] ||= new Set()).add(sp.name); }
  for (const [d, names] of Object.entries(days)) out.push({kind: 'TEMPO', day: d, at: d, label: [...names].join('・'), snippet: '計測あり'});
  return out.sort((a, b) => b.day.localeCompare(a.day) || String(b.at).localeCompare(String(a.at)));
}

// ---- 週次まとめの下書き（DIGEST → Claude に貼って R4 の週次カードにする） ------------
export function digestMarkdown({from, to, totals, memos, cards, h = 4}) {
  const L = ['# 週次｜' + md(from) + '〜' + md(to), ''];
  L.push('## 活動の合計（Tempo・暦日）');
  if (totals.length) for (const t of totals) L.push('- ' + t.name + '：' + fmtDur(t.sec)); else L.push('- 計測なし');
  L.push('', '## 一言メモ（生活日）');
  const ms = memos.filter(m => { const d = lifeDay(m.at, h); return d >= from && d <= to; }).sort((a, b) => a.at.localeCompare(b.at));
  if (ms.length) for (const m of ms) L.push('- ' + dayLabel(lifeDay(m.at, h)) + ' ' + jstTime(Date.parse(m.at)) + ' ' + m.text.replace(/\s*\n\s*/g, ' ')); else L.push('- なし');
  L.push('', '## Notionの日次カード');
  const cs = cards.filter(c => c.day >= from && c.day <= to).sort((a, b) => a.day.localeCompare(b.day));
  if (cs.length) for (const c of cs) L.push('- ' + dayLabel(c.day) + ' ' + (c.title || '') + (c.energy ? '（余力：' + c.energy + '）' : '')); else L.push('- 取り込みなし');
  return L.join('\n') + '\n';
}

// ---- Tempo の CSV を読む（紅莉栖班 Tempo から移すとき。K-01） -----------------
// 列：活動,開始日時(JST),終了日時(JST),秒数。0時で分かれた行（同じ活動で終了＝次の開始）は1つの区間に戻す。
// 健康の計測値は扱わない方針なので、活動名が「睡眠」の行は取り込まない（skipped に数える）。
// 返り値：{spans: [{name, start, end}]（ISO）, bad, skipped}
const SKIP = new Set(['睡眠']);
function csvRows(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const fromJst = s => { const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(s).trim()); if (!m) return NaN; const p = n => String(n).padStart(2, '0'); return Date.parse(m[1] + '-' + p(m[2]) + '-' + p(m[3]) + 'T' + p(m[4]) + ':' + m[5] + ':' + (m[6] || '00') + '+09:00'); };
export function parseTempoCSV(text) {
  const rows = csvRows(text);
  if (!rows.length || rows[0][0].trim() !== '活動' || !/開始/.test(rows[0][1] || '')) throw Error('TempoのCSVではありません（1行目が「活動,開始日時(JST),終了日時(JST),秒数」）');
  let bad = 0, skipped = 0;
  const raw = [];
  for (const r of rows.slice(1)) {
    const name = (r[0] || '').trim(), s = fromJst(r[1]), e = fromJst(r[2]);
    if (!name || !(e > s)) { bad++; continue; }
    if (SKIP.has(name)) { skipped++; continue; }
    raw.push({name, s, e});
  }
  raw.sort((a, b) => a.s - b.s);
  const out = [];
  for (const x of raw) {
    const last = out[out.length - 1];
    if (last && last.name === x.name && last.e === x.s && jstTime(x.s) === '00:00') last.e = x.e;   // 0時の分割を戻す
    else out.push({...x});
  }
  return {spans: out.map(x => ({name: x.name, start: new Date(x.s).toISOString(), end: new Date(x.e).toISOString()})), bad, skipped};
}
