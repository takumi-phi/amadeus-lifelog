// 画面・Branch Resolve・記録・書き出しの試験: node tests/smoke.js （要 Playwright + Chromium）
const fs = require('fs');
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
(async () => {
  const {server, url} = await serve();
  const origin = url.replace(/\/$/, '');
  const b = await launch();
  const errs = [], dialogs = [];
  const ctx = await b.newContext({viewport: {width: 1024, height: 768}, acceptDownloads: true}); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, origin, errs, dialogs);
  // 画面を開き、描画が終わるまで待つ（同じ画面でも開き直す）
  const go = async (h, q = p) => { await q.goto(url); await q.waitForFunction(() => document.body.dataset.route === ''); if (h) { await q.evaluate(h => { location.hash = h; }, h); await q.waitForFunction(h => document.body.dataset.route === h, h); } };
  // 起動するとすぐ記録の画面（ほかの画面はメニューから）
  await p.goto(url);
  await p.waitForSelector('[data-screen=capture]:not([hidden]) #acts .act');
  ok(await p.evaluate(() => location.hash) === '' && await p.locator('#memoNew').isVisible(), '起動するとすぐ記録の画面');
  ok((await p.textContent('#status')).includes('端末内保存が利用できます'), 'IndexedDBが使える');
  await p.click('#menuLink'); await p.waitForSelector('[data-screen=menu]:not([hidden]) #branches .branch');
  ok(await p.locator('#branches .branch').count() === 3, 'メニューは TIMELINE・RECALL・DIGEST の3択');
  ok(await p.locator('header.bar a').count() === 2 && await p.locator('#settingsLink').isVisible(), '上部はロゴとMENUだけで、設定はメニューから');
  ok(/生活日 \d{4}/.test(await p.textContent('#today')), 'メニューに今日の生活日を表示');

  // A-UI-02：連打しても1回だけ遷移
  await p.evaluate(() => { window.__h = 0; addEventListener('hashchange', () => window.__h++); });
  await p.locator('.branch[data-to=timeline]').click(); await p.locator('.branch[data-to=recall]').click({force: true}).catch(() => {});
  await p.waitForTimeout(150);
  const mid = await p.evaluate(() => ({hash: location.hash, others: [...document.querySelectorAll('.branch:not(.chosen)')].map(e => +getComputedStyle(e).opacity)}));
  ok(mid.hash === '#menu' && mid.others.every(o => o < 1), '遷移前：ほかの選択肢はフェードアウト中');
  await p.waitForFunction(() => location.hash === '#timeline'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__h) === 1 && await p.locator('[data-screen=timeline]').isVisible(), '連打しても遷移は1回でTIMELINEへ');
  await p.click('#home'); await p.waitForSelector('[data-screen=capture]:not([hidden])');
  ok(true, '左上のロゴで記録の画面に戻る');

  // キーボード
  await go('#menu');
  await p.focus('.branch[data-to=timeline]'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => location.hash === '#recall');
  ok(true, '矢印キーとEnterで選べる');

  // 一行メモ：Enterで保存、再読込後も残る
  await go('#capture');
  ok(await p.locator('#acts .act').count() === 8, '既定の活動が8つ入る');
  await p.fill('#memoNew', '差異と反復を30頁読んだ'); await p.press('#memoNew', 'Enter');
  await p.waitForSelector('#todayLog li >> text=差異と反復');
  ok(await p.inputValue('#memoNew') === '', 'Enterでメモを保存し欄を空にする');
  await p.reload(); await p.waitForSelector('#todayLog li >> text=差異と反復');
  ok(true, '再読込後もメモが残る');

  // 余力タップ：最後の値が選ばれ、TIMELINEに出る。同じ値は増えない
  const en = v => p.locator('#energy .energy', {hasText: v});
  await en('普通').click(); await p.waitForSelector('#todayLog >> text=余力：普通');
  await en('余力なし').click(); await p.waitForSelector('#todayLog >> text=余力：余力なし');
  await en('余力なし').click(); await p.waitForFunction(() => document.getElementById('status').textContent.includes('記録済み'));
  ok(await p.locator('#todayLog li', {hasText: '余力：'}).count() === 2 && await en('余力なし').getAttribute('aria-pressed') === 'true' && await en('普通').getAttribute('aria-pressed') === 'false', '余力を1タップで記録（同じ値は増えない）');
  await go('#timeline');
  ok((await p.locator('#days .day h3 .e').first().textContent()) === '余力：余力なし', 'TIMELINEに最後の余力');
  await p.evaluate(async () => { const s = await import('./js/store.js'), L = await import('./js/life.js'); await s.put('cards', {id: 'en', day: L.lifeDay(Date.now()), title: '試', summary: '', note: '', tags: [], energy: '不明', url: ''}); });
  await go('#timeline');
  const e1 = await p.locator('#days .day h3 .e').first().textContent();
  await p.evaluate(async () => { const s = await import('./js/store.js'); await s.put('cards', {...await s.get('cards', 'en'), energy: '余裕あり'}); });
  await go('#timeline');
  const e2 = await p.locator('#days .day h3 .e').first().textContent();
  ok(e1 === '余力：余力なし' && e2 === '余力：余裕あり', 'Notionの余力が不明ならタップの値、記入があればNotionが優先');
  await p.evaluate(async () => (await import('./js/store.js')).remove('cards', 'en'));
  await go('#capture');

  // タイマー：開始・切り替え・停止
  const act = n => p.locator('#acts .act', {hasText: n});
  await act('研究').click(); await p.waitForSelector('#acts .act[aria-pressed=true]');
  ok((await p.textContent('#clock')).startsWith('研究 0:00:0'), '研究を計測中');
  await p.waitForTimeout(2200);
  ok(/研究 0:00:0[1-9]/.test(await p.textContent('#clock')), '経過時間が進む');
  await act('読書').click(); await p.waitForFunction(() => document.querySelector('#acts .act[aria-pressed=true]')?.textContent.startsWith('読書'));
  let sp = await p.evaluate(async () => { const s = await import('./js/store.js'); return (await s.getAll('spans')).map(x => ({name: x.name, end: x.end})); });
  ok(sp.length === 2 && sp.filter(x => !x.end).length === 1 && sp.find(x => !x.end).name === '読書', '切り替えると前の計測が終わり新しい計測が始まる');
  await act('読書').click(); await p.waitForFunction(() => !document.querySelector('#acts .act[aria-pressed=true]'));
  ok((await p.textContent('#clock')) === '計測していません', 'もう一度押すと止まる');
  // 連打しても区間は1つ
  await act('開発').dblclick(); await p.waitForTimeout(400);
  sp = await p.evaluate(async () => { const s = await import('./js/store.js'); return (await s.getAll('spans')).filter(x => x.name === '開発').length; });
  ok(sp <= 1, '連打で区間が二重にならない');
  await go('#menu');
  const running = await p.locator('#menuRunning').isVisible();
  if (running) { ok((await p.textContent('#menuRunning')).includes('開発'), 'メニューに計測中を表示'); }
  await go('#capture');
  if (running) { await act('開発').click(); await p.waitForFunction(() => !document.querySelector('#acts .act[aria-pressed=true]')); }

  // 押し忘れの手入力と重なりの拒否
  await go('#span/new');
  const loc = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 16);
  const base = Date.now() - 3 * 864e5;
  await p.selectOption('#spanAct', {label: '筋トレ'});
  await p.fill('#spanStart', loc(base)); await p.fill('#spanEnd', loc(base - 600e3)); await p.click('#spanSave');
  ok((await p.textContent('#spanErr')).includes('終了は開始より後'), '終了が開始より前なら保存しない');
  await p.fill('#spanEnd', loc(base + 3600e3)); await p.click('#spanSave');
  await p.waitForFunction(() => location.hash === '' || location.hash === '#capture');
  await go('#span/new');
  await p.fill('#spanStart', loc(base + 1800e3)); await p.fill('#spanEnd', loc(base + 5400e3)); await p.click('#spanSave');
  await p.waitForTimeout(300); ok((await p.textContent('#spanErr')).includes('重なっています'), '重なる時刻は保存しない');

  // TIMELINE：14日分、記録のない日も並ぶ
  await go('#timeline');
  ok(await p.locator('#days .day').count() === 14, '14日分の日カード');
  ok(await p.locator('#days .day').first().locator('text=差異と反復').count() === 1, '今日のカードにメモ');
  ok(await p.locator('#days .day', {hasText: '筋トレ 1時間'}).count() === 1, '手入力した計測が日カードに出る');
  ok(await p.locator('#days .day.empty').count() >= 10, '記録のない日は「記録なし」');
  await p.click('#tlMore'); await p.waitForTimeout(300); ok(await p.locator('#days .day').count() === 28, 'さらに前の日を出せる');

  // Notionカードの取り込み（同じものを2回入れても増えない）
  const today = await p.evaluate(async () => (await import('./js/life.js')).lifeDay(Date.now()));
  const back = d => new Date(Date.parse(today) - d * 864e5).toISOString().slice(0, 10);
  const cards = {app: 'amadeus-lifelog-cards', cards: [{day: back(1), title: '発表準備の日', summary: 'ドゥルーズのレジュメを作った', note: '集中できた', tags: ['研究'], energy: '普通', url: 'https://app.notion.com/p/abc'}, {day: back(2), title: '休養', summary: '', energy: '余力なし', url: 'https://evil.example/x'}]};
  await go('#digest');
  await p.fill('#cardsText', JSON.stringify(cards)); await p.click('#cardsGo');
  await p.waitForFunction(() => document.getElementById('cardsMsg').textContent.includes('新規 2枚'));
  await p.evaluate(() => { document.getElementById('cardsMsg').textContent = ''; });
  await p.fill('#cardsText', JSON.stringify(cards)); await p.click('#cardsGo');
  await p.waitForFunction(() => document.getElementById('cardsMsg').textContent.includes('変更なし 2枚'));
  ok(true, 'カードの取り込みは冪等');
  await go('#timeline');
  ok(await p.locator('#days .card a[href="https://app.notion.com/p/abc"]').count() === 1 && await p.locator('#days .card a[href*="evil"]').count() === 0, 'Notion以外のURLは捨てる');

  // RECALL
  await go('#recall');
  await p.fill('#q', 'ドゥルーズ'); await p.waitForSelector('#results a');
  ok(await p.locator('#results a').count() === 1 && await p.locator('#results mark').count() >= 1, 'カードを検索してハイライト');
  await p.fill('#q', '差異'); await p.waitForTimeout(300);
  ok((await p.locator('#results a').first().textContent()).includes('MEMO'), 'メモも見つかる');
  await p.press('#q', 'Enter'); await p.waitForFunction(() => location.hash.startsWith('#timeline/'));
  ok(true, 'Enterで最初の結果の日へ飛ぶ');
  await go('#recall');
  ok((await p.textContent('#ago')).includes('1年前の今日'), '1年前の今日');

  // DIGEST：週次・CSV・JSON
  await go('#digest');
  await p.click('#wkCopy'); await p.waitForTimeout(200);
  ok((await p.inputValue('#wkText')).startsWith('# 週次｜'), '週次まとめの下書き');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#csvAll')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  ok(dl.suggestedFilename().endsWith('.csv') && csv.replace(/^\uFEFF/, '').startsWith('活動,開始日時(JST)') && csv.includes('筋トレ,'), '全期間のCSV（Tempo形式）');
  ok(await p.locator('#alert').isVisible(), '未バックアップの警告');
  const [dj] = await Promise.all([p.waitForEvent('download'), p.click('#json')]);
  const json = fs.readFileSync(await dj.path(), 'utf8');
  ok(dj.suggestedFilename().startsWith('amadeus-lifelog-') && JSON.parse(json.replace(/^\uFEFF/, '')).app === 'amadeus-lifelog', 'JSONバックアップ');
  await p.waitForTimeout(200);
  ok(!(await p.locator('#alert').isVisible()), 'バックアップ後は警告が消える');

  // Tempo の CSV（同じものを2回読んでも増えない・重なりは見送り・睡眠は入れない）
  const tp = require('path').join(require('os').tmpdir(), 'tempo-' + Date.now() + '.csv');
  const jst = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  const t0 = Date.now() - 10 * 864e5;
  fs.writeFileSync(tp, '\uFEFF活動,開始日時(JST),終了日時(JST),秒数\r\n散歩,' + jst(t0) + ',' + jst(t0 + 1800e3) + ',1800\r\n睡眠,' + jst(t0 + 7200e3) + ',' + jst(t0 + 9000e3) + ',1800\r\n');
  await p.setInputFiles('#tempoFile', tp); await p.waitForFunction(() => document.getElementById('tempoMsg').textContent.includes('取り込み 1件'));
  ok((await p.textContent('#tempoMsg')).includes('睡眠 1件は取り込まない') && (await p.textContent('#tempoMsg')).includes('「散歩」を足した'), 'Tempo CSVを取り込み、新しい活動を足す');
  await p.evaluate(() => { document.getElementById('tempoMsg').textContent = ''; });
  await p.setInputFiles('#tempoFile', tp); await p.waitForFunction(() => document.getElementById('tempoMsg').textContent.includes('取り込み済み 1件'));
  ok((await p.textContent('#tempoMsg')).startsWith('取り込み 0件'), '同じCSVを2回読んでも増えない');
  fs.unlinkSync(tp);

  // 別の端末（新しい環境）へ復元
  const c2 = await b.newContext(); await noSplash(c2);
  const p2 = await c2.newPage(); watch(p2, origin, errs, dialogs);
  await go('#digest', p2);
  const tmp = require('path').join(require('os').tmpdir(), 'll-' + Date.now() + '.json'); fs.writeFileSync(tmp, json);
  await p2.setInputFiles('#restoreFile', tmp); await p2.waitForSelector('#restorePlan:not([hidden])');
  await p2.click('#restoreGo'); await p2.waitForFunction(() => document.getElementById('restorePlan').hidden);
  await go('#timeline', p2);
  ok(await p2.locator('#days >> text=差異と反復').count() === 1 && await p2.locator('#days .card').count() === 2, '復元でメモとカードが戻る');
  fs.unlinkSync(tmp);

  // 設定：生活日の区切り・活動名
  await go('#menu'); await p.click('#settingsLink'); await p.waitForFunction(() => document.body.dataset.route === '#settings');
  ok(await p.textContent('#setVersion') === /## (v[\d.]+)/.exec(fs.readFileSync(require('path').join(__dirname, '..', 'CHANGELOG.md'), 'utf8'))[1], '設定の版が変更履歴の最新と同じ');
  await p.selectOption('#dayStart', '0');
  await p.locator('#actsEdit li input[type=text]').first().fill('研究（論文）'); await p.locator('#actsEdit li input[type=text]').first().press('Tab');
  await p.waitForTimeout(200);
  await p.locator('#actsEdit li input[type=checkbox]').nth(7).check(); await p.waitForTimeout(200);
  await p.reload(); await p.waitForSelector('#actsEdit li');
  ok(await p.inputValue('#dayStart') === '0', '区切り時刻を保存');
  await go('#capture');
  ok(await act('研究（論文）').count() === 1 && await p.locator('#acts .act').count() === 8, '名前の変更と隠すが効く');

  // 間違えた記録を直す・消す
  await go('#capture');
  await p.fill('#memoNew', 'ごじのあるメモ'); await p.press('#memoNew', 'Enter');
  await p.click('#todayLog a.memo-link >> text=ごじのあるメモ'); await p.waitForSelector('[data-screen=memo]:not([hidden])');
  ok(await p.inputValue('#memoText') === 'ごじのあるメモ', '今日の記録のメモを押すと直す画面');
  await p.fill('#memoText', '誤字を直したメモ'); await p.click('#memoSave');
  await p.waitForFunction(() => location.hash === '#capture');
  await p.waitForSelector('#todayLog >> text=誤字を直したメモ');
  ok(await p.locator('#todayLog >> text=ごじのあるメモ').count() === 0, 'メモの誤字を直せる（元の画面に戻る）');
  await p.fill('#memoNew', '間違えて書いたメモ'); await p.press('#memoNew', 'Enter');
  await p.waitForSelector('#todayLog >> text=間違えて書いたメモ');   // 保存が終わってから移る
  await go('#timeline');
  await p.click('#days a.memo-link >> text=間違えて書いたメモ'); await p.waitForSelector('[data-screen=memo]:not([hidden])');
  dialogs.length = 0;
  await p.click('#memoDelete'); await p.waitForFunction(() => location.hash === '#timeline');
  await p.waitForTimeout(200);
  ok(dialogs.some(d => d.includes('間違えて書いたメモ')) && await p.locator('#days >> text=間違えて書いたメモ').count() === 0, 'TIMELINEからメモを確認つきで削除できる');
  await p.fill('#memoNew', '').catch(() => {});
  const nSpans = await p.evaluate(async () => (await (await import('./js/store.js')).getAll('spans')).length);
  const det = p.locator('#days details.spans').first();
  await det.locator('summary').click(); await det.locator('a').first().click();
  await p.waitForSelector('[data-screen=span]:not([hidden])');
  await p.click('#spanDelete'); await p.waitForFunction(() => location.hash === '#timeline');
  ok(await p.evaluate(async () => (await (await import('./js/store.js')).getAll('spans')).length) === nSpans - 1, 'TIMELINEの計測の明細から押し間違いを削除できる（TIMELINEに戻る）');
  await go('#capture'); await p.fill('#actNew', 'まちがい活動'); await p.press('#actNew', 'Enter');
  await p.waitForSelector('#acts .act >> text=まちがい活動');
  await go('#settings');
  await p.evaluate(() => [...document.querySelectorAll('#actsEdit li')].find(li => li.querySelector('input[type=text]').value === 'まちがい活動').querySelector('[data-del]').click());
  await p.waitForFunction(() => ![...document.querySelectorAll('#actsEdit input[type=text]')].some(i => i.value === 'まちがい活動'));
  await go('#capture');
  ok(await p.locator('#acts .act >> text=まちがい活動').count() === 0, '間違えて足した活動を削除できる');

  // 起動演出
  const c3 = await b.newContext(); const p3 = await c3.newPage(); watch(p3, origin, errs, dialogs);
  await p3.goto(url); ok(await p3.waitForSelector('#splash', {state: 'visible', timeout: 3000}).then(() => true, () => false), '起動演出が出る');
  await p3.waitForSelector('#splash', {state: 'hidden', timeout: 4000}); ok(true, '起動演出は自動で消える');
  ok(await p3.locator('[data-screen=capture]').isVisible() && await p3.locator('#acts .act').first().isVisible(), '起動演出のあとすぐ記録のボタン');
  await p3.reload(); await p3.waitForTimeout(100); ok(!(await p3.locator('#splash').isVisible()), '同じ起動中は2回目を出さない');

  // 電波のない所でも開ける（sw.js）。写しの対象にアプリのファイルがすべて入っている
  const files = fs.readFileSync(require('path').join(__dirname, '..', 'sw.js'), 'utf8');
  const need = fs.readdirSync(require('path').join(__dirname, '..', 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f);
  ok(need.every(f => files.includes("'" + f + "'")), 'sw.js がすべてのJSを写す');
  const c4 = await b.newContext(); await noSplash(c4); const p4 = await c4.newPage(); watch(p4, origin, errs, dialogs);
  // 同じ配信元にある姉妹アプリの写しと、このアプリの古い写しを先に置いておく
  const seed = await c4.newPage(); await seed.goto(url + 'manifest.webmanifest');   // アプリの外のページなので watch しない（favicon の404が出る）
  await seed.evaluate(() => Promise.all(['amadeus-pomodoro-v1', 'amadeus-lifelog-v1'].map(k => caches.open(k)))); await seed.close();
  await p4.goto(url); await p4.waitForSelector('#acts .act');
  await p4.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise(r => setTimeout(r, 300))));
  const kept = await p4.evaluate(() => caches.keys());
  ok(kept.includes('amadeus-pomodoro-v1') && !kept.includes('amadeus-lifelog-v1'), '古い写しだけを消し、姉妹アプリの写しは残す');
  await c4.setOffline(true);
  await p4.reload(); await p4.waitForSelector('#acts .act', {timeout: 5000}).catch(() => {});
  ok(await p4.locator('#acts .act').count() === 8, '通信できなくてもホーム画面から開けて記録できる');
  await p4.evaluate(() => { location.hash = '#menu'; }); await p4.waitForSelector('#branches .branch', {timeout: 5000}).catch(() => {});
  ok(await p4.locator('#branches .branch').count() === 3, '通信できなくてもメニューを開ける');
  await c4.setOffline(false);

  ok(errs.length === 0, '例外・CSP違反・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL 例外 ' + e.stack); process.exit(1); });
