// 試験の共通部品：静的サーバーと Chromium の起動
// 手元に Playwright の Chromium がなければ CHROME_PATH=/usr/bin/google-chrome のように指定できる
const http = require('http'), fs = require('fs'), path = require('path');
const {chromium} = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = {'.webmanifest': 'application/manifest+json', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'};

async function serve() {
  const server = http.createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    const f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream');
    r.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {server, url: 'http://127.0.0.1:' + server.address().port + '/'};
}
const launch = () => chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const finish = () => process.exit(fail ? 1 : 0);
// ページの例外・CSP違反・外部への通信を集める
function watch(p, origin, errs, dialogs = [], allow = []) {
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  p.on('request', q => { if (!q.url().startsWith(origin) && !allow.some(a => q.url().startsWith(a)) && !q.url().startsWith('blob:') && !q.url().startsWith('data:')) errs.push('external: ' + q.url()); });
  p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
}
// 起動演出を飛ばす（演出そのものは smoke.js で試す）
const noSplash = ctx => ctx.addInitScript(() => { try { sessionStorage.setItem('amadeus-lifelog.splashShown', '1'); } catch {} });
// 起動演出なしの新しい環境でページを開く
const freshPage = async (b, opts = {}) => { const c = await b.newContext(opts); await noSplash(c); return c.newPage(); };
module.exports = {serve, launch, ok, finish, watch, noSplash, freshPage};
