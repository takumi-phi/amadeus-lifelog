// Amadeus Sync の試験（架空のカード。要 Playwright + Chromium）: node tests/sync.js
// ダミーの /api/cards で、紅莉栖班の受入条件 1・2・4 と、要ログイン・混雑・APIなしの扱いを確かめる。
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
const card = (day, title, updated, extra = {}) => ({day, title, summary: '架空の要約 ' + title, note: '', tags: ['研究'], energy: '普通', url: 'https://app.notion.com/p/' + day.replace(/-/g, '') + 'abc', updated, ...extra});
(async () => {
  // サーバーの答え方は mode で切り替える
  let mode = 'ok', pages = [[]], hits = 0;
  const api = (q, r) => {
    hits++;
    const cur = new URL(q.url, 'http://x').searchParams.get('cursor');
    const i = cur ? +cur : 0;
    const send = (st, body, h = {}) => { r.writeHead(st, {'content-type': 'application/json', 'cache-control': 'private, no-store', ...h}); r.end(JSON.stringify(body)); };
    if (mode === 'login') return send(401, {error: 'login'});
    if (mode === 'busy') return send(429, {error: 'busy'}, {'retry-after': '120'});
    if (mode === 'html') { r.writeHead(200, {'content-type': 'text/html'}); return r.end('<html>login</html>'); }
    if (mode === 'cut' && i === 1) { q.socket.destroy(); return; }   // 2ページ目で通信が切れる
    send(200, {app: 'amadeus-lifelog-cards', cards: pages[i], next_cursor: i + 1 < pages.length ? String(i + 1) : null});
  };
  const {server, url} = await serve({api});
  const origin = url.replace(/\/$/, '');
  const b = await launch();
  const errs = [];
  const ctx = await b.newContext(); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, origin, errs);
  p.on('console', () => {});
  const ignore = m => /Failed to load resource|net::ERR|status of (401|429)/.test(m);
  const go = async h => { await p.goto(url); await p.waitForFunction(() => document.body.dataset.route === ''); if (h) { await p.evaluate(h => { location.hash = h; }, h); await p.waitForFunction(h => document.body.dataset.route === h, h); } };
  const state = () => p.evaluate(async () => (await (await import('./js/sync.js')).getState()));
  const cardsOf = () => p.evaluate(async () => (await (await import('./js/store.js')).getAll('cards')).sort((a, b) => a.day.localeCompare(b.day)));
  // アプリの自動同期（通信が戻ったときなど）が走っていれば、終わってから新しく1回同期する。syncCards は走っている回に相乗りするため
  const syncNow = () => p.evaluate(async () => { const s = await import('./js/sync.js'); while (s.busy()) await new Promise(r => setTimeout(r, 20)); return s.syncCards({force: true}); });
  // 同期の状態を待つ。waitForFunction は async 関数の結果を待たずに通してしまうので使わない
  const untilState = async (q, want) => { for (const end = Date.now() + 15000; Date.now() < end; await q.waitForTimeout(30)) if (await q.evaluate(async () => (await (await import('./js/sync.js')).getState()).state) === want) return; throw Error('同期の状態が ' + want + ' にならない'); };

  // 1. 前日カード作成後の初回起動で1枚。再起動3回でも1枚。後日の訂正は同じカードに
  pages = [[card('2026-12-19', '架空の一日', '2026-12-19T18:30:00.000Z'), {day: '', title: '週次｜12/14〜12/20'}]];
  await go('');
  await untilState(p, 'ok');
  let cs = await cardsOf();
  ok(cs.length === 1 && cs[0].id === 'day:2026-12-19' && cs[0].title === '架空の一日', '起動するとカードが1枚届く（週次カードは除く）');
  for (let i = 0; i < 3; i++) { await p.reload(); await p.waitForFunction(() => document.body.dataset.route === ''); await syncNow(); }
  ok((await cardsOf()).length === 1, '再起動を3回くり返しても1枚');
  pages = [[card('2026-12-19', '架空の一日（訂正）', '2026-12-20T01:00:00.000Z')]];
  await syncNow(); cs = await cardsOf();
  ok(cs.length === 1 && cs[0].title === '架空の一日（訂正）', '後日の訂正が同じカードに入る');
  const lastOk = (await state()).lastOk;
  ok(!!lastOk, '最終成功時刻を保存');

  // 手動取込の古いカード（更新日時が取込時刻）でも、Notion 側の中身に合わせる
  await p.evaluate(async () => (await import('./js/backup.js')).importCards(JSON.stringify([{day: '2026-12-18', title: '手で入れた版', updated: '2026-12-31T00:00:00.000Z'}])));
  pages = [[card('2026-12-18', 'Notionの版', '2026-12-19T00:00:00.000Z'), card('2026-12-19', '架空の一日（訂正）', '2026-12-20T01:00:00.000Z')]];
  await syncNow();
  ok((await cardsOf())[0].title === 'Notionの版', '手で入れたカードと中身が違えば Notion 側に合わせる');

  // 2. 2ページ目で通信が切れても、既存カードと最終成功時刻を保つ。復帰後に全件
  pages = [[card('2026-12-17', '一枚目', '2026-12-18T00:00:00.000Z')], [card('2026-12-16', '二枚目', '2026-12-18T00:00:00.000Z')]];
  mode = 'cut';
  const before = (await state()).lastOk;
  let st = await syncNow();
  ok(st.state === 'offline' && st.lastOk === before && (await cardsOf()).length === 2, '途中で切れたら何も反映せず、最終成功時刻も変えない');
  mode = 'ok'; st = await syncNow();
  ok(st.state === 'ok' && (await cardsOf()).length === 4, '復帰後に全ページそろって反映');
  await ctx.setOffline(true);
  st = await syncNow();
  ok(st.state === 'offline', '通信できないときは offline');
  await go('#capture'); await p.fill('#memoNew', 'オフラインのメモ'); await p.press('#memoNew', 'Enter');
  await p.waitForSelector('#todayLog li >> text=オフラインのメモ');
  ok(true, 'オフライン中もメモを書ける');
  await ctx.setOffline(false);

  // 同じ生活日に別のカードが2枚あれば、その日は自動で上書きしない
  pages = [[card('2026-12-15', 'A', '2026-12-20T00:00:00.000Z', {id: 'day:2026-12-15'}), card('2026-12-15', 'B', '2026-12-20T00:00:00.000Z', {id: 'x'})]];
  st = await syncNow();
  ok(st.last.conflict === 2 && !(await cardsOf()).some(c => c.day === '2026-12-15'), '同じ生活日に2枚あれば見送る');

  // 4. 生活日の区切りを越えてもカードの日付は変わらない
  await p.evaluate(async () => (await import('./js/store.js')).setMeta('dayStart', 0));
  ok((await cardsOf()).map(c => c.day).join() === '2026-12-16,2026-12-17,2026-12-18,2026-12-19', '区切り時刻を変えてもカードの日付はそのまま');

  // 要ログイン・混雑・ログイン画面のHTML・APIなし
  mode = 'login'; st = await syncNow();
  ok(st.state === 'login', '401 は要ログイン');
  await go('#digest'); await p.waitForFunction(() => document.getElementById('syncState').textContent.includes('ログインが切れ'));
  ok(await p.locator('#syncLogin').isVisible(), '「ログインし直す」が出る');
  mode = 'html'; st = await syncNow();
  ok(st.state === 'login', 'ログイン画面のHTMLが返ったら要ログイン');
  mode = 'busy'; st = await syncNow();
  ok(st.state === 'wait' && st.retryAt > new Date().toISOString(), '429 は指定の時間まで待つ');
  const n = hits;
  await p.evaluate(async () => (await import('./js/sync.js')).syncCards());
  ok(hits === n, '待つ間は自動で問い合わせない');
  ok((await cardsOf()).length === 4, '失敗が続いてもカードは消えない');

  // API のキャッシュ：sw.js は /api/ を写さない
  await p.evaluate(() => navigator.serviceWorker.ready);
  mode = 'ok'; await syncNow();
  const cached = await p.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) out.push(q.url); return out; });
  ok(cached.length > 0 && !cached.some(u => u.includes('/api/')), 'APIの応答は端末のキャッシュに残らない');

  // GitHub Pages と同じ（API なし）：静かに「自動同期なし」
  const {server: s2, url: u2} = await serve();
  const c2 = await b.newContext(); await noSplash(c2);
  const q = await c2.newPage();
  await q.goto(u2 + '#digest'); await q.waitForFunction(() => document.body.dataset.route === '#digest');
  await untilState(q, 'off');
  await q.evaluate(() => { location.hash = ''; location.hash = '#digest'; }); await q.waitForFunction(() => document.body.dataset.route === '#digest');
  ok((await q.textContent('#syncState')).includes('自動同期を使えません') && !(await q.locator('#syncGo').isVisible()), 'APIのない配信先では手動取込だけ');

  const real = errs.filter(e => !ignore(e));
  ok(real.length === 0, '例外・CSP違反・外部通信なし' + (real.length ? '：' + real.join(' / ') : ''));
  await b.close(); server.close(); s2.close(); finish();
})().catch(e => { console.log('FAIL 例外 ' + e.stack); process.exit(1); });
