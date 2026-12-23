// すべての試験を2本ずつ並べて実行する: node tests/all.js （life・merge以外は Playwright + Chromium が必要）
// 試験ごとに別のサーバーとブラウザを使うので、並べても互いに影響しない
const {spawn} = require('child_process'), path = require('path');
const files = ['smoke', 'phone', 'sync', 'worker', 'life', 'merge'];
const failed = [], queue = [...files];
const run = f => new Promise(done => {
  const c = spawn(process.execPath, [path.join(__dirname, f + '.js')]);
  let out = ''; c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
  c.on('close', code => {
    const lines = out.split('\n'), fails = lines.filter(l => l.startsWith('FAIL')), passes = lines.filter(l => l.startsWith('PASS')).length;
    console.log((code === 0 ? 'OK   ' : 'NG   ') + f + '.js  PASS ' + passes + (fails.length ? '  ' + fails.join(' / ') : ''));
    if (code !== 0) { failed.push(f); if (!fails.length) console.log(out.slice(-800)); }
    done();
  });
});
const worker = async () => { while (queue.length) await run(queue.shift()); };
Promise.all([worker(), worker()]).then(() => { console.log(failed.length ? 'FAILURES: ' + failed.join(', ') : 'ALL OK'); process.exit(failed.length ? 1 : 0); });
