// iPhoneのSafari向けの表示試験: node tests/phone.js （要 Playwright + Chromium）
// 実機ではない。iPhone SE（375×553：Safariのバーを除いた表示域）〜Pro Max幅を模擬する
const fs = require('fs'), path = require('path');
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
const SCREENS = ['', '#menu', '#span/new', '#memo/m1', '#timeline', '#recall', '#digest', '#settings'];
(async () => {
  const {server, url} = await serve();
  const origin = url.replace(/\/$/, '');
  const b = await launch();
  const errs = [];
  const ctx = await b.newContext({viewport: {width: 375, height: 553}, isMobile: true, hasTouch: true, deviceScaleFactor: 2}); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, origin, errs);
  const go = async h => { await p.goto(url); await p.waitForFunction(() => document.body.dataset.route === ''); if (h) { await p.evaluate(h => { location.hash = h; }, h); await p.waitForFunction(h => document.body.dataset.route === h, h); } };
  await go('');
  ok(await p.evaluate(() => { const r = document.querySelector('#acts .act').getBoundingClientRect(); return r.top > 0 && r.bottom <= innerHeight; }), '起動すると記録のボタンがスクロールなしで見える（375×553）');
  await p.tap('#menuLink'); await p.waitForFunction(() => location.hash === '#menu');
  await p.waitForSelector('#branches .branch');
  ok(await p.evaluate(() => [...document.querySelectorAll('.branch')].every(e => e.getBoundingClientRect().bottom <= innerHeight)), 'メニューの3択がスクロールなしで一画面に収まる');
  await p.tap('.branch[data-to=timeline]'); await p.waitForFunction(() => location.hash === '#timeline');
  ok(true, 'タップでTIMELINEへ遷移');

  // 長いメモ・長い活動名・カードを入れて、はみ出しを見る
  await go('#capture');
  await p.fill('#memoNew', 'とても長い一行メモ'.repeat(10) + 'URLhttps://example.org/' + 'a'.repeat(120)); await p.tap('#memoAdd');
  await p.fill('#actNew', '区切りのないとても長い活動名ABCDEFGHIJKLMNOPQRSTUVWXYZ'); await p.tap('#actAdd');
  await p.waitForTimeout(200);
  await p.locator('#acts .act').first().tap(); await p.waitForTimeout(200);
  await p.evaluate(async () => { const s = await import('./js/store.js'); await s.put('memos', {id: 'm1', at: new Date().toISOString(), text: '直す画面の試験用のメモ'.repeat(8)}); });
  await p.evaluate(async () => { const s = await import('./js/store.js'), L = await import('./js/life.js'); await s.put('cards', {id: 'day:x', day: L.lifeDay(Date.now()), title: 'カード'.repeat(30), summary: 'x'.repeat(300), note: '', tags: [], energy: '普通', url: ''}); });

  for (const w of [320, 375, 390, 430]) {
    await p.setViewportSize({width: w, height: 700});
    for (const h of SCREENS) {
      await go(h);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      ok(over <= 0, w + 'px ' + (h || 'menu') + '：横にはみ出さない' + (over > 0 ? '（' + over + 'px）' : ''));
    }
  }
  await p.setViewportSize({width: 375, height: 553});
  for (const h of SCREENS) {
    await go(h); await p.waitForTimeout(500);   // 画面に入る演出（拡大）が終わってから測る
    const small = await p.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]),select,textarea')].filter(e => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.tagName));
    ok(small.length === 0, (h || 'menu') + '：入力欄の文字は16px以上（Safariの自動拡大を防ぐ）' + (small.length ? '：' + small.join(',') : ''));
    const tiny = await p.evaluate(() => [...document.querySelectorAll('button,.gear,.btnlink,.newslink')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 44).map(e => (e.id || e.textContent.trim()).slice(0, 12)));
    ok(tiny.length === 0, (h || 'menu') + '：ボタンは高さ44px以上' + (tiny.length ? '：' + tiny.join(',') : ''));
  }
  await go('#capture');
  const cols = await p.evaluate(() => { const a = [...document.querySelectorAll('#acts .act')].slice(0, 3).map(e => Math.round(e.getBoundingClientRect().top)); return new Set(a).size; });
  ok(cols === 1, '活動ボタンは横に並ぶ（片手で押せる）');

  // マニフェスト・アイコン
  const man = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  ok(man.display === 'standalone' && man.icons.every(i => fs.existsSync(path.join(__dirname, '..', i.src))), 'ホーム画面用のマニフェストとアイコン');
  ok(await p.evaluate(() => !!document.querySelector('link[rel=apple-touch-icon]') && !!document.querySelector('meta[name=viewport]')), 'iPhone用のアイコンとviewport');

  ok(errs.length === 0, '例外・CSP違反・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL 例外 ' + e.stack); process.exit(1); });
