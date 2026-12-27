import * as store from './store.js';
import * as backup from './backup.js';
import * as sync from './sync.js';
import {DEFAULT_ACTIVITIES, uid, now} from './schema.js';
import {SPLASH, BRANCH, DAY_START, TIMELINE_DAYS} from './config.js';
import {lifeDay, jstDate, jstTime, jstLocal, fromLocal, addDays, mondayOf, dayLabel, md, totalsByDay, sumRange,
  fmtDur, fmtClock, overlaps, toCSV, recall, terms, split, digestMarkdown, parseTempoCSV, ENERGY_TAPS, energyText, lastEnergy} from './life.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wait = ms => new Promise(r => setTimeout(r, ms));
const status = (s, warn = false) => { $('status').textContent = s; $('status').className = 'status' + (warn ? ' warn' : ''); };
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const nowMs = () => Date.now();

let dayStart = DAY_START;      // 生活日の区切り（時）
const today = () => lifeDay(nowMs(), dayStart);

// ---- 画面切り替え ------------------------------------------------------
function show(name) {
  for (const s of document.querySelectorAll('.screen')) {
    const on = s.dataset.screen === name;
    if (on && s.hidden) { s.hidden = false; s.classList.remove('entering'); void s.offsetWidth; s.classList.add('entering'); }
    else if (!on) s.hidden = true;
  }
}
let screen = 'menu', routeSeq = 0, backTo = '#';   // backTo：メモ・計測を直したあとに戻る画面
// 遷移が重なったら最後の遷移だけを表示する（読み出し中に別の画面へ移った場合）
async function route() {
  const seq = ++routeSeq, live = () => seq === routeSeq;
  if (!location.hash.startsWith('#memo/') && !location.hash.startsWith('#span/')) backTo = location.hash || '#';
  const [name, arg] = location.hash.slice(1).split('/');
  delete document.body.dataset.route;
  resetBranches();
  screen = name || 'menu';
  // 起動直後（ハッシュなし）は記録の画面。ほかの画面はメニュー（#menu）から開く（2026-12-20 拓未の要望）
  if (!name) screen = 'capture';
  switch (name || 'capture') {
    case 'capture': await renderCapture(); if (live()) show('capture'); break;
    case 'span': { const found = await renderSpan(arg); if (!live()) break; if (found) show('span'); else location.hash = '#capture'; break; }
    case 'memo': { const found = await renderMemo(arg); if (!live()) break; if (found) show('memo'); else location.hash = backTo; break; }
    case 'timeline': await renderTimeline(arg); if (live()) { show('timeline'); if (arg) focusDay(arg); } break;
    case 'recall': show('recall'); await renderRecall(); break;
    case 'digest': await renderDigest(); if (live()) show('digest'); break;
    case 'settings': await renderSettings(); if (live()) show('settings'); break;
    case 'menu': await renderMenu(); if (live()) { show('menu'); $('branches').querySelector('.branch')?.focus({preventScroll: true}); } break;
    default: screen = 'menu'; await renderMenu(); if (live()) { show('menu'); $('branches').querySelector('.branch')?.focus({preventScroll: true}); }
  }
  await renderAlert();
  if (live()) document.body.dataset.route = location.hash;   // 試験用：描画が終わった印
}

// ---- A-UI-02 Branch Resolve（Amadeus と同じ） ------------------------------
let resolving = false;
function resetBranches() {
  resolving = false;
  const b = $('branches'); b.classList.remove('resolving');
  for (const x of b.children) { x.classList.remove('chosen'); x.style.removeProperty('--dx'); x.style.removeProperty('--dy'); }
}
async function resolveBranch(btn) {
  if (resolving) return;                 // 連打・二重遷移を防ぐ
  resolving = true;
  const box = $('branches').getBoundingClientRect(), r = btn.getBoundingClientRect();
  if (!reduced.matches) {
    btn.style.setProperty('--dx', (box.left + box.width / 2 - (r.left + r.width / 2)) + 'px');
    btn.style.setProperty('--dy', (box.top + box.height / 2 - (r.top + r.height / 2)) + 'px');
  }
  btn.classList.add('chosen');
  $('branches').classList.add('resolving');
  await wait(reduced.matches ? 80 : BRANCH.fadeMs + 120);
  location.hash = '#' + btn.dataset.to;
}
$('branches').addEventListener('click', e => { const b = e.target.closest('.branch'); if (b) resolveBranch(b); });
$('branches').addEventListener('keydown', e => {
  const list = [...$('branches').children], i = list.indexOf(document.activeElement);
  const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
  if (i < 0 || !step || resolving) return;
  e.preventDefault(); list[(i + step + list.length) % list.length].focus();
});

// ---- データの読み出し ----------------------------------------------------
const byOrder = (a, b) => a.order - b.order || a.name.localeCompare(b.name);
async function activities() {
  let acts = await store.getAll('activities');
  if (!acts.length && !(await store.getMeta('seeded'))) {   // 初回だけ既定の活動を入れる
    const t = now();
    acts = DEFAULT_ACTIVITIES.map((name, i) => ({id: uid(), created: t, updated: t, name, order: i, hidden: false}));
    await store.putMany('activities', acts);
    await store.setMeta('seeded', true);
  }
  return acts.sort(byOrder);
}
const running = spans => spans.filter(s => !s.end).sort((a, b) => b.start.localeCompare(a.start));

// ---- メニュー -----------------------------------------------------------
async function renderMenu() {
  const t = today();
  $('today').textContent = '生活日 ' + t.slice(0, 4) + ' ' + dayLabel(t);
  const r = running(await store.getAll('spans'))[0];
  $('menuRunning').hidden = !r;
  if (r) { $('menuRunning').replaceChildren(el('b', r.name), el('span', fmtClock(Math.floor((nowMs() - Date.parse(r.start)) / 1000)))); $('menuRunning').dataset.start = r.start; }
}

// ---- CAPTURE：一行メモ ---------------------------------------------------
async function addMemo() {
  const text = $('memoNew').value.trim();
  if (!text) { $('memoNew').focus(); return; }
  const t = now();
  await store.put('memos', {id: uid(), created: t, at: t, text});
  await backup.markChanged();
  $('memoNew').value = '';
  status('メモを保存しました（' + jstTime(Date.parse(t)) + '）');
  await renderTodayLog();
}
$('memoAdd').onclick = addMemo;
$('memoNew').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addMemo(); } });

// ---- CAPTURE：余力タップ（1日に何度でも。その日の最後の値を使う） -------------------
const todayMemos = async () => (await store.getAll('memos')).filter(m => lifeDay(m.at, dayStart) === today());
for (const v of ENERGY_TAPS) { const b = el('button', v, 'energy'); b.dataset.energy = v; b.setAttribute('aria-pressed', 'false'); $('energy').append(b); }
async function renderEnergy() {
  const cur = lastEnergy(await todayMemos());
  for (const b of $('energy').children) b.setAttribute('aria-pressed', String(b.dataset.energy === cur));
}
let energyBusy = false;
$('energy').addEventListener('click', async e => {
  const v = e.target.closest('.energy')?.dataset.energy;
  if (!v || energyBusy) return;
  energyBusy = true;
  try {
    if (lastEnergy(await todayMemos()) === v) { status('余力は「' + v + '」で記録済みです'); return; }   // 同じ値の連打で増やさない
    const t = now();
    await store.put('memos', {id: uid(), created: t, at: t, text: energyText(v)});
    await backup.markChanged();
    status('余力を記録しました（' + v + '）');
    await renderTodayLog();
  } finally { energyBusy = false; }
});

// ---- CAPTURE：TEMPO（活動タイマー） ----------------------------------------
async function renderCapture() {
  const acts = (await activities()).filter(a => !a.hidden);
  const spans = await store.getAll('spans');
  const r = running(spans)[0];
  const tot = totalsByDay(spans, nowMs(), dayStart)[today()] || {};
  const box = $('acts'); box.replaceChildren();
  for (const a of acts) {
    const b = el('button', null, 'act'); b.dataset.id = a.id;
    b.setAttribute('aria-pressed', String(!!r && r.activityId === a.id));
    b.append(el('span', a.name), el('small', tot[a.name] ? fmtDur(tot[a.name]) : ''));
    box.append(b);
  }
  tick();
  await renderTodayLog();
}
async function tapActivity(id) {
  if (tapping) return;                 // 連打で区間が二重にできないように1回ずつ処理する
  tapping = true;
  try {
    const acts = await activities(), a = acts.find(x => x.id === id);
    if (!a) return;
    const spans = await store.getAll('spans'), open = running(spans), t = now();
    const same = open.find(s => s.activityId === id);
    if (open.length) await store.putMany('spans', open.map(s => ({...s, end: t < s.start ? s.start : t, updated: t})));
    if (!same) await store.put('spans', {id: uid(), created: t, activityId: a.id, name: a.name, start: t, end: ''});
    await backup.markChanged();
    status(same ? a.name + 'を止めました' : a.name + 'を計測中');
    await renderCapture();
  } finally { tapping = false; }
}
let tapping = false;
$('acts').addEventListener('click', e => { const b = e.target.closest('.act'); if (b) tapActivity(b.dataset.id); });
$('actAdd').onclick = async () => {
  const name = $('actNew').value.trim();
  if (!name) return;
  const acts = await activities();
  if (acts.some(a => a.name === name)) { const a = acts.find(x => x.name === name); if (a.hidden) await store.put('activities', {...a, hidden: false}); }
  else await store.put('activities', {id: uid(), name, order: acts.length ? Math.max(...acts.map(a => a.order)) + 1 : 0, hidden: false});
  $('actNew').value = '';
  await backup.markChanged();
  await renderCapture();
};
$('actNew').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('actAdd').click(); } });

// 計測中の経過時間を1秒ごとに更新する
let tickTimer = 0;
async function tick() {
  clearTimeout(tickTimer);
  const r = running(await store.getAll('spans'))[0];
  $('clock').classList.toggle('idle', !r);
  if (screen === 'capture') {
    const t = r ? fmtClock(Math.floor((nowMs() - Date.parse(r.start)) / 1000)) : '', box = $('clock').querySelector('.tubes');
    if (!r) $('clock').textContent = '計測していません'; else if (box && $('clock').firstChild.data === r.name + ' ') Nixie.fill(box, t); else $('clock').replaceChildren(r.name + ' ', Nixie.tubes(t));
  }
  if (screen === 'menu' && r && !$('menuRunning').hidden) $('menuRunning').lastChild.textContent = fmtClock(Math.floor((nowMs() - Date.parse(r.start)) / 1000));
  if (r) tickTimer = setTimeout(tick, 1000 - (nowMs() - Date.parse(r.start)) % 1000 + 5);   // 計測開始からの秒の変わり目に合わせる
}

// 今日（生活日）の一言メモと計測区間
async function renderTodayLog() {
  await renderEnergy();
  const t = today();
  const memos = (await store.getAll('memos')).filter(m => lifeDay(m.at, dayStart) === t);
  const spans = (await store.getAll('spans')).filter(s => lifeDay(s.start, dayStart) === t || !s.end);
  const items = [...memos.map(m => ({at: m.at, m})), ...spans.map(s => ({at: s.start, s}))].sort((a, b) => b.at.localeCompare(a.at));
  const ul = $('todayLog'); ul.replaceChildren();
  for (const x of items) {
    const li = el('li');
    if (x.m) { const a = el('a', x.m.text, 'memo-link'); a.href = '#memo/' + x.m.id; const x1 = el('span', null, 'x'); x1.append(a); li.append(el('span', jstTime(Date.parse(x.m.at)), 't'), x1); }
    else {
      const s = x.s, end = s.end ? jstTime(Date.parse(s.end)) : '計測中';
      li.append(el('span', jstTime(Date.parse(s.start)) + '–' + end, 't'));
      const a = el('a', s.name); a.href = '#span/' + s.id; const x2 = el('span', null, 'x'); x2.append(el('span', 'TEMPO', 'k'), ' ', a);
      if (s.end) x2.append(' ' + fmtDur(Math.floor(Date.parse(s.end) / 1000) - Math.floor(Date.parse(s.start) / 1000)));
      li.append(x2);
    }
    ul.append(li);
  }
  if (!items.length) ul.append(el('li', 'まだ記録がありません。', 'muted'));
}

// ---- メモを直す・消す（誤字・間違いの訂正） ------------------------------------
let memoEditing = null;
async function renderMemo(id) {
  const m = await store.get('memos', id);
  if (!m) return false;
  memoEditing = m;
  $('memoText').value = m.text; $('memoAt').value = jstLocal(Date.parse(m.at)); $('memoErr').hidden = true;
  $('memoBack').href = backTo;
  return true;
}
$('memoSave').onclick = async () => {
  const err = t => { $('memoErr').textContent = t; $('memoErr').hidden = false; };
  const text = $('memoText').value.trim(), at = fromLocal($('memoAt').value);
  if (!text) return err('メモが空です。消すときは「このメモを削除」を押してください。');
  if (Number.isNaN(at)) return err('時刻を入れてください。');
  if (at > nowMs() + 60e3) return err('まだ来ていない時刻は入れられません。');
  const keepAt = jstLocal(Date.parse(memoEditing.at)) === $('memoAt').value;   // 分まで同じなら秒を変えない
  await store.put('memos', {...memoEditing, text, at: keepAt ? memoEditing.at : new Date(at).toISOString()});
  await backup.markChanged(); status('メモを直しました'); location.hash = backTo;
};
$('memoDelete').onclick = async () => {
  if (!memoEditing || !confirm('このメモを削除しますか？\n「' + memoEditing.text.slice(0, 40) + '」')) return;
  await store.remove('memos', memoEditing.id); await backup.markChanged();
  status('メモを削除しました'); location.hash = backTo;
};

// ---- 計測区間の手直し（押し忘れ・切り忘れの補正） ---------------------------
let editing = null;
async function renderSpan(id) {
  const acts = (await activities());
  $('spanAct').replaceChildren(...acts.filter(a => !a.hidden || (editing && a.id === editing.activityId)).map(a => new Option(a.name, a.id)));
  $('spanErr').hidden = true;
  if (id === 'new') {
    const t = nowMs();
    editing = {id: '', activityId: acts.find(a => !a.hidden)?.id || '', start: new Date(t - 3600e3).toISOString(), end: new Date(t).toISOString()};
    $('spanHead').textContent = '押し忘れを手で足す';
    $('spanDelete').hidden = true;
    $('spanNote').textContent = 'あとから思い出した計測を足す。ほかの記録と重なる時刻にはできない。';
  } else {
    const s = await store.get('spans', id);
    if (!s) return false;
    editing = s;
    $('spanHead').textContent = '記録を直す';
    $('spanDelete').hidden = false;
    $('spanNote').textContent = s.end ? '' : '計測中の記録。終了を空のままにすると計測を続ける。';
  }
  if (!acts.some(a => a.id === editing.activityId) && editing.name) $('spanAct').append(new Option(editing.name + '（削除済みの活動）', editing.activityId));
  $('spanAct').value = editing.activityId;
  $('spanStart').value = jstLocal(Date.parse(editing.start));
  $('spanEnd').value = editing.end ? jstLocal(Date.parse(editing.end)) : '';
  return true;
}
$('spanSave').onclick = async () => {
  const err = m => { $('spanErr').textContent = m; $('spanErr').hidden = false; };
  const s = fromLocal($('spanStart').value), e = $('spanEnd').value ? fromLocal($('spanEnd').value) : NaN;
  if (Number.isNaN(s)) return err('開始の時刻を入れてください。');
  if (!$('spanEnd').value && (!editing.id || editing.end)) return err('終了の時刻を入れてください。');
  if (!Number.isNaN(e) && e <= s) return err('終了は開始より後にしてください。');
  if (s > nowMs() || e > nowMs()) return err('まだ来ていない時刻は入れられません。');
  const acts = await activities(), a = acts.find(x => x.id === $('spanAct').value);
  const rec = {...editing, id: editing.id || uid(), activityId: $('spanAct').value, name: a ? a.name : editing.name,
    start: new Date(s).toISOString(), end: Number.isNaN(e) ? '' : new Date(e).toISOString()};
  const others = (await store.getAll('spans')).filter(x => x.id !== rec.id);
  const hit = others.find(x => overlaps(rec, x, nowMs()));
  if (hit) return err('ほかの記録（' + hit.name + ' ' + jstLocal(Date.parse(hit.start)).replace('T', ' ') + '〜）と重なっています。');
  if (!rec.end && others.some(x => !x.end)) return err('ほかに計測中の記録があります。終了の時刻を入れてください。');
  await store.put('spans', rec); await backup.markChanged();
  status('記録を保存しました');
  location.hash = backTo;
};
$('spanDelete').onclick = async () => {
  if (!editing?.id || !confirm('この記録を削除しますか？')) return;
  await store.remove('spans', editing.id); await backup.markChanged();
  status('記録を削除しました'); location.hash = backTo;
};

// ---- TIMELINE：日ごとのカード（生活日） -------------------------------------
let tlDays = TIMELINE_DAYS;
async function renderTimeline(focus) {
  const [memos, cards, spans] = await Promise.all(['memos', 'cards', 'spans'].map(s => store.getAll(s)));
  const t = today();
  if (focus && focus < addDays(t, -(tlDays - 1))) tlDays = Math.ceil((Date.parse(t) - Date.parse(focus)) / 864e5) + 7;
  const tot = totalsByDay(spans, nowMs(), dayStart);
  const mByDay = {}; for (const m of memos) (mByDay[lifeDay(m.at, dayStart)] ||= []).push(m);
  const cByDay = {}; for (const c of cards) cByDay[c.day] = c;
  const box = $('days'); box.replaceChildren();
  for (let i = 0; i < tlDays; i++) {
    const d = addDays(t, -i), c = cByDay[d], ms = (mByDay[d] || []).sort((a, b) => a.at.localeCompare(b.at)), acts = tot[d] || {};
    const sec = el('section', null, 'day'); sec.id = 'day-' + d;
    const h = el('h3', dayLabel(d) + (i === 0 ? ' 今日' : ''));
    const energy = c?.energy && c.energy !== '不明' ? c.energy : lastEnergy(ms) || c?.energy;   // Notionの記入が優先。不明なら端末のタップ
    if (energy) h.append(el('span', '余力：' + energy, 'e'));
    sec.append(h);
    if (c) {
      const cd = el('div', null, 'card');
      cd.append(el('b', c.title || 'Notionの日次カード'));
      if (c.summary) cd.append(el('p', c.summary));
      if (c.note) cd.append(el('p', '一言：' + c.note));
      if (c.url) { const a = el('a', 'Notionで開く'); a.href = c.url; a.target = '_blank'; a.rel = 'noopener'; cd.append(a); }
      sec.append(cd);
    }
    if (ms.length) { const ul = el('ul'); for (const m of ms) { const li = el('li'), a = el('a', m.text, 'memo-link'); a.href = '#memo/' + m.id; li.append(el('span', jstTime(Date.parse(m.at)), 't'), a); ul.append(li); } sec.append(ul); }
    const names = Object.entries(acts).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
    if (names.length) { const tt = el('div', null, 'tot'); for (const [n, s] of names) tt.append(el('span', n + ' ' + fmtDur(s))); sec.append(tt); }
    const daySpans = spans.filter(sp => lifeDay(sp.start, dayStart) === d).sort((a, b) => a.start.localeCompare(b.start));
    if (daySpans.length) {   // 計測の明細（押し間違いを直す・消すための入口）
      const det = el('details', null, 'spans'), ul = el('ul');
      det.append(el('summary', '計測の明細（' + daySpans.length + '件）'));
      for (const sp of daySpans) { const li = el('li'), a = el('a', sp.name); a.href = '#span/' + sp.id; li.append(el('span', jstTime(Date.parse(sp.start)) + '–' + (sp.end ? jstTime(Date.parse(sp.end)) : '計測中'), 't'), a); ul.append(li); }
      det.append(ul); sec.append(det);
    }
    if (!c && !ms.length && !names.length) { sec.classList.add('empty'); sec.append(el('p', '記録なし', 'none')); }
    box.append(sec);
  }
  $('tlNote').textContent = '生活日は' + dayStart + '時区切り。Notionのカードは DIGEST から取り込むと出る。';
}
$('tlMore').onclick = async () => { tlDays += TIMELINE_DAYS; await renderTimeline(); };
function focusDay(d) {
  const s = document.getElementById('day-' + d);
  if (!s) return;
  s.scrollIntoView({block: 'center', behavior: reduced.matches ? 'auto' : 'smooth'});
  s.classList.add('flash'); setTimeout(() => s.classList.remove('flash'), 1600);
}

// ---- RECALL：想起検索・1年前の今日 -----------------------------------------
let searchTimer = 0;
async function renderRecall() {
  const q = $('q').value;
  const [memos, cards, spans] = await Promise.all(['memos', 'cards', 'spans'].map(s => store.getAll(s)));
  const box = $('results'); box.replaceChildren();
  if (q.trim()) {
    const ts = terms(q), r = recall({memos, cards, spans}, q, dayStart);
    const mark = (text, cls) => { const e = el('span', null, cls); for (const p of split(text, ts)) e.append(p.hit ? el('mark', p.text) : document.createTextNode(p.text)); return e; };
    if (!r.length) box.append(el('div', '見つかりません', 'none'));
    for (const x of r.slice(0, 50)) {
      const a = el('a'); a.href = '#timeline/' + x.day;
      a.append(el('span', x.kind, 'k'), el('span', dayLabel(x.day), 'd'), mark(x.label, 'l'), mark(x.snippet, 's'));
      box.append(a);
    }
    if (r.length > 50) box.append(el('div', 'ほか ' + (r.length - 50) + '件。語を足して絞り込んでください。', 'none'));
  }
  // 1年前・1か月前・1週間前の同じ生活日
  const t = today(), ago = $('ago'); ago.replaceChildren();
  const yearAgo = String(+t.slice(0, 4) - 1) + t.slice(4), monthAgo = (() => { const y = +t.slice(0, 4), m = +t.slice(5, 7); const p = m === 1 ? [y - 1, 12] : [y, m - 1]; const d = Math.min(+t.slice(8, 10), new Date(Date.UTC(p[0], p[1], 0)).getUTCDate()); return p[0] + '-' + String(p[1]).padStart(2, '0') + '-' + String(d).padStart(2, '0'); })();
  const tot = totalsByDay(spans, nowMs(), dayStart);
  for (const [label, d] of [['1年前の今日', yearAgo], ['1か月前', monthAgo], ['1週間前', addDays(t, -7)]]) {
    const c = cards.find(x => x.day === d), ms = memos.filter(m => lifeDay(m.at, dayStart) === d), n = Object.keys(tot[d] || {}).length;
    const h = el('h2', label + ' ' + dayLabel(d)); ago.append(h);
    if (!c && !ms.length && !n) { ago.append(el('p', '記録なし', 'muted small')); continue; }
    const a = el('a', null, 'btnlink'); a.href = '#timeline/' + d;
    a.textContent = (c?.title || (ms[0]?.text ?? '計測あり')).slice(0, 60) + ' →';
    ago.append(a);
  }
}
$('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderRecall, 120); });
$('q').addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('q').value = ''; renderRecall(); }
  else if (e.key === 'Enter') { const a = $('results').querySelector('a'); if (a) { e.preventDefault(); a.click(); } }
});

// ---- DIGEST：週次まとめ・書き出し -----------------------------------------
let week = '';   // 表示中の週の月曜（暦日）
async function weekData() {
  const [memos, cards, spans] = await Promise.all(['memos', 'cards', 'spans'].map(s => store.getAll(s)));
  const from = week, to = addDays(week, 6);
  const totals = sumRange(totalsByDay(spans, nowMs(), 0), from, to);
  return {memos, cards, spans, from, to, totals};
}
async function renderDigest() {
  if (!week) week = mondayOf(jstDate(nowMs()));
  const {memos, cards, from, to, totals} = await weekData();
  $('wkLabel').textContent = from.slice(0, 4) + ' ' + md(from) + '（月）〜' + md(to) + '（日）';
  $('wkNext').disabled = to >= jstDate(nowMs());
  const tb = $('wkTotals'); tb.replaceChildren();
  for (const x of totals) { const tr = el('tr'); tr.append(el('td', x.name), el('td', fmtDur(x.sec))); tb.append(tr); }
  if (!totals.length) { const tr = el('tr'); tr.append(el('td', 'この週の計測はありません'), el('td', '')); tb.append(tr); }
  const mc = memos.filter(m => { const d = lifeDay(m.at, dayStart); return d >= from && d <= to; }).length;
  const cc = cards.filter(c => c.day >= from && c.day <= to).length;
  $('wkInfo').textContent = '一言メモ ' + mc + '件・Notionのカード ' + cc + '枚。計測中の記録は今の時刻までの暫定値。';
  $('wkText').hidden = true;
  await renderBackup();
  await renderSync();
}
$('wkPrev').onclick = () => { week = addDays(week, -7); renderDigest(); };
$('wkNext').onclick = () => { week = addDays(week, 7); renderDigest(); };
$('wkCopy').onclick = async () => {
  const d = await weekData();
  const text = digestMarkdown({...d, h: dayStart});
  $('wkText').value = text; $('wkText').hidden = false;
  try { await navigator.clipboard.writeText(text); status('週次まとめの下書きをコピーしました'); }
  catch { $('wkText').select(); status('下の欄を選んでコピーしてください', true); }
};
const csvName = (a, b) => 'tempo-' + (a ? a + '_' + b : 'all-' + backup.stamp()) + '.csv';
$('wkCSV').onclick = async () => { const d = await weekData(); backup.download(toCSV(d.spans, nowMs(), d.from, d.to), csvName(d.from, d.to), 'text/csv;charset=utf-8'); };
$('csvAll').onclick = async () => backup.download(toCSV(await store.getAll('spans'), nowMs()), csvName(), 'text/csv;charset=utf-8');

async function renderBackup() {
  const s = await backup.backupState();
  $('backupState').textContent = s.last ? '最終バックアップ：' + new Date(s.last).toLocaleString('ja-JP') + (s.dirty ? '（その後に変更あり）' : '') : 'まだバックアップしていません。';
}
$('json').onclick = async () => { await backup.exportJSON(); await renderBackup(); await renderAlert(); };
let plan = null;
$('restoreFile').onchange = async () => {
  const f = $('restoreFile').files[0];
  if (!f) return;
  try {
    plan = await backup.planImport(await f.text());
    const c = Object.values(plan.stores).reduce((a, p) => ({added: a.added + p.added, updated: a.updated + p.updated, removed: a.removed + p.removed}), {added: 0, updated: 0, removed: 0});
    $('restoreMsg').textContent = '追加 ' + c.added + '件・更新 ' + c.updated + '件・削除 ' + c.removed + '件' + (plan.bad ? '・読めない記録 ' + plan.bad + '件' : '') + '。この端末の新しい記録は残る。';
    $('restorePlan').hidden = false;
  } catch (e) { plan = null; $('restorePlan').hidden = true; status('読み込めません：' + e.message, true); }
};
$('restoreGo').onclick = async () => {
  if (!plan) return;
  await backup.applyImport(plan); plan = null;
  $('restorePlan').hidden = true; $('restoreFile').value = '';
  status('復元しました'); await renderDigest(); await renderAlert();
};
$('restoreCancel').onclick = () => { plan = null; $('restorePlan').hidden = true; $('restoreFile').value = ''; };
$('cardsGo').onclick = async () => {
  try {
    if (sync.busy()) await sync.syncCards();   // 自動同期と同時に書かない
    const r = await backup.importCards($('cardsText').value);
    $('cardsMsg').textContent = '新規 ' + r.added + '枚・更新 ' + r.updated + '枚・変更なし ' + r.same + '枚' + (r.conflict ? '・同じ日に2枚あるため見送り ' + r.conflict + '枚' : '') + (r.weekly ? '・週次カード ' + r.weekly + '枚は除く' : '') + (r.bad ? '・読めないカード ' + r.bad + '枚' : '') + '。';
    if (r.added || r.updated) $('cardsText').value = '';
    await renderDigest();
  } catch (e) { $('cardsMsg').textContent = '取り込めません：' + e.message; }
};

// Tempo の CSV（K-01：保存先が別なので CSV で移す）。IDは活動名と開始時刻から作るので、同じCSVを何度読んでも増えない
$('tempoFile').onchange = async () => {
  const f = $('tempoFile').files[0];
  if (!f) return;
  try {
    const {spans, bad, skipped} = parseTempoCSV(await f.text());
    const have = await store.getAll('spans'), ids = new Set(have.map(s => s.id));
    let acts = await activities();
    const add = [], newActs = [];
    let same = 0, clash = 0;
    for (const sp of spans) {
      const id = 'tempo:' + sp.start + ':' + sp.name;
      if (ids.has(id)) { same++; continue; }
      if ([...have, ...add].some(x => overlaps(sp, x, nowMs()))) { clash++; continue; }
      let a = acts.find(x => x.name === sp.name);
      if (!a) { a = {id: uid(), name: sp.name, order: acts.length ? Math.max(...acts.map(x => x.order)) + 1 : 0, hidden: false}; acts = [...acts, a]; newActs.push(a); }
      add.push({id, activityId: a.id, ...sp});
    }
    if (newActs.length) await store.putMany('activities', newActs.map(a => ({...a, created: now(), updated: now()})));
    if (add.length) { const t = now(); await store.putMany('spans', add.map(x => ({...x, created: t, updated: t}))); await backup.markChanged(); }
    $('tempoMsg').textContent = '取り込み ' + add.length + '件・取り込み済み ' + same + '件' + (clash ? '・重なるため見送り ' + clash + '件' : '') + (skipped ? '・睡眠 ' + skipped + '件は取り込まない' : '') + (bad ? '・読めない行 ' + bad + '件' : '') + (newActs.length ? '。活動「' + newActs.map(a => a.name).join('」「') + '」を足した' : '') + '。';
    await renderDigest();
  } catch (e) { $('tempoMsg').textContent = '読み込めません：' + e.message; }
  $('tempoFile').value = '';
};

// ---- Amadeus Sync：Notion の日次カードを自動で受け取る ------------------------
// 起動・前面に戻ったとき・通信が戻ったときに裏で同期する。短い間の連続起動はまとめる（5分に1回）。
const SYNC_GAP = 5 * 60e3;
let lastTry = 0;
const hm = iso => jstTime(Date.parse(iso));
async function renderSync() {
  const s = await sync.getState();
  const last = s.lastOk ? '最終 ' + dayLabel(jstDate(Date.parse(s.lastOk))) + ' ' + hm(s.lastOk) : 'まだ同期していません';
  const text = {
    ok: '自動同期：' + last + (s.last && (s.last.added || s.last.updated) ? '（新規 ' + s.last.added + '・更新 ' + s.last.updated + '）' : '') + (s.last?.conflict ? '。同じ日に2枚あるカード ' + s.last.conflict + '枚は見送り' : '') + '。',
    off: 'この配信先では自動同期を使えません。下の欄にJSONを貼って取り込みます。',
    login: '自動同期：ログインが切れています（' + last + '）。',
    wait: '自動同期：混み合っているため ' + (s.retryAt ? hm(s.retryAt) : '少し後') + ' 以降に再試行します（' + last + '）。',
    offline: '自動同期：通信できませんでした。次に開いたときに再試行します（' + last + '）。',
    error: '自動同期：カードの形が読めませんでした' + (s.message ? '（' + s.message + '）' : '') + '。' + last + '。',
    idle: '自動同期：' + last + '。',
  }[s.state] || '';
  $('syncState').textContent = sync.busy() ? '自動同期：確認しています…' : text;
  $('syncLogin').hidden = s.state !== 'login';
  $('syncGo').hidden = s.state === 'off';
}
async function autoSync(force = false) {
  if (!store.storageOK || (!force && Date.now() - lastTry < SYNC_GAP)) return;
  lastTry = Date.now();
  if (screen === 'digest') renderSync();
  const s = await sync.syncCards({force});
  if (screen === 'digest') await renderSync();
  if (s.state === 'ok' && (s.last.added || s.last.updated) && screen === 'timeline') await renderTimeline();
  return s;
}
$('syncGo').onclick = async () => { $('syncGo').disabled = true; try { await autoSync(true); } finally { $('syncGo').disabled = false; } };
$('syncLogin').onclick = () => location.reload();   // 配信元の認証（Cloudflare Access）が開き直しで入り直させる
addEventListener('online', () => autoSync(true));

// ---- 設定 ---------------------------------------------------------------
for (let h = 0; h <= 6; h++) $('dayStart').append(new Option(h === 0 ? '0時（暦日のまま）' : h + '時', String(h)));
$('dayStart').onchange = async () => { dayStart = +$('dayStart').value; await store.setMeta('dayStart', dayStart); status('生活日の区切りを' + dayStart + '時にしました'); };
async function renderSettings() {
  $('dayStart').value = String(dayStart);
  const ul = $('actsEdit'); ul.replaceChildren();
  for (const a of await activities()) {
    const li = el('li'); li.dataset.id = a.id;
    const name = el('input'); name.type = 'text'; name.value = a.name; name.setAttribute('aria-label', '活動名');
    const lab = el('label'), cb = el('input'); cb.type = 'checkbox'; cb.checked = a.hidden; lab.append(cb, '隠す');
    const del = el('button', '削除', 'danger'); del.dataset.del = a.id;
    li.append(name, lab, del); ul.append(li);
  }
  $('setStorage').textContent = store.storageOK ? 'この端末のブラウザ内（IndexedDB）' : '使えません（一時保存のみ）';
  const p = await navigator.storage?.persisted?.().catch(() => false);
  $('setPersist').textContent = p ? '許可済み（自動削除されにくい）' : '未許可（Safariではホーム画面に追加すると通りやすい）';
  $('setMotion').textContent = reduced.matches ? '視差効果を減らす：オン（簡易遷移）' : '通常';
}
// 活動名の変更は、これからの計測にだけ効く（過去の区間は計測したときの名前のまま集計する）
$('actsEdit').addEventListener('change', async e => {
  const li = e.target.closest('li'); if (!li) return;
  const a = await store.get('activities', li.dataset.id); if (!a) return;
  const name = li.querySelector('input[type=text]').value.trim(), hidden = li.querySelector('input[type=checkbox]').checked;
  if (!name) { li.querySelector('input[type=text]').value = a.name; return; }
  await store.put('activities', {...a, name, hidden}); await backup.markChanged();
  status('活動を更新しました');
});

$('actsEdit').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const a = await store.get('activities', b.dataset.del); if (!a) return;
  if ((await store.getAll('spans')).some(s => !s.end && s.activityId === a.id)) { status('計測中の活動は削除できません。先に止めてください', true); return; }
  if (!confirm('活動「' + a.name + '」を削除しますか？\nこれまでの計測は「' + a.name + '」の名前のまま残ります。')) return;
  await store.remove('activities', a.id); await backup.markChanged();
  status('活動を削除しました'); await renderSettings();
});

// ---- 警告 ---------------------------------------------------------------
async function renderAlert() {
  const msgs = [];
  if (!store.storageOK) msgs.push('端末内に保存できません。ページを閉じる前に「DIGEST」からJSONバックアップを出力してください。');
  else {
    const s = await backup.backupState();
    if (s.warn) msgs.push(s.last ? s.days + '日以上バックアップしていません。「DIGEST」からJSONバックアップを出力してください。' : 'まだJSONバックアップがありません。ブラウザのデータが消えると復元できません。');
  }
  $('alert').textContent = msgs.join(' ');
  $('alert').hidden = !msgs.length;
}

// 別のタブで保存されたら、いまの画面を描き直す
store.onChange(async () => {
  if (screen === 'capture') await renderCapture();
  else if (screen === 'menu') await renderMenu();
  else if (screen === 'timeline') await renderTimeline();
});

// ---- A-UI-01 起動演出（?splash=1 で必ず表示） ------------------------------
const SPLASH_SEEN = 'amadeus-lifelog.splashShown';
async function splash() {
  const force = new URLSearchParams(location.search).has('splash');
  let seen = false; try { seen = sessionStorage.getItem(SPLASH_SEEN) === '1'; } catch {}
  if (!force && (!SPLASH.enabled || (SPLASH.oncePerLaunch && seen))) return;
  try { sessionStorage.setItem(SPLASH_SEEN, '1'); } catch {}
  const s = $('splash'); s.hidden = false;
  let skip;
  const skipped = new Promise(r => { skip = r; });
  s.addEventListener('pointerdown', skip, {once: true});
  addEventListener('keydown', skip, {once: true});
  await Promise.race([wait(reduced.matches ? 400 : SPLASH.ms), skipped]);
  removeEventListener('keydown', skip);
  s.classList.add('out'); await wait(reduced.matches ? 0 : 350); s.hidden = true;
}

// ---- 起動 ---------------------------------------------------------------
document.documentElement.style.setProperty('--fade', BRANCH.fadeMs + 'ms');
document.documentElement.style.setProperty('--enter', BRANCH.enterMs + 'ms');
document.documentElement.style.setProperty('--scale', BRANCH.scale);
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; autoSync(); if (screen === 'capture' || screen === 'menu') route(); });

await store.open();
const ds = await store.getMeta('dayStart');
if (Number.isInteger(ds) && ds >= 0 && ds <= 6) dayStart = ds;
status(store.storageOK ? '端末内保存が利用できます' : '端末内保存を確認できません。一時保存のみです', !store.storageOK);
await Promise.all([splash(), route()]);
autoSync();
// 電波のない所でも開けるように（sw.js）。使えないブラウザでは何もしない
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
tick();
