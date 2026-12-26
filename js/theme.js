// 画面の明るさ（自動・明・暗）。Amadeus の全アプリで同じファイルを使う。直すときは全部を直す。
// 自動は端末の設定に従う。選んだ値は同じ配信元のアプリで共有する。色は css の :root[data-tone=light] に置く。
(() => {
  const KEY = 'amadeus.theme', NAMES = {auto: '自動', light: '明', dark: '暗'}, root = document.documentElement, mq = matchMedia('(prefers-color-scheme: light)');
  const read = () => { try { const v = localStorage.getItem(KEY); return Object.hasOwn(NAMES, v) ? v : 'auto'; } catch { return 'auto'; } };
  let mode = read(), box = null;
  const paint = () => {
    root.dataset.tone = mode === 'auto' ? (mq.matches ? 'light' : 'dark') : mode;
    const meta = document.querySelector('meta[name=theme-color]'), bg = getComputedStyle(root).getPropertyValue('--bg').trim(); if (meta && bg) meta.content = bg;
    box?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tone === mode)));
  };
  const pick = v => { mode = v; try { localStorage.setItem(KEY, v); } catch {} paint(); };
  paint();
  mq.addEventListener('change', paint);
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) { mode = read(); paint(); } });
  addEventListener('DOMContentLoaded', () => {
    box = document.createElement('div'); box.className = 'tone'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', '画面の明るさ');
    const label = document.createElement('span'); label.textContent = '画面の明るさ'; box.append(label);
    for (const [v, t] of Object.entries(NAMES)) { const b = document.createElement('button'); b.type = 'button'; b.dataset.tone = v; b.textContent = t; b.addEventListener('click', e => { e.stopPropagation(); pick(v); }); box.append(b); }
    // 幅に余裕があれば上のメニューに小さく置く。狭ければ画面の一番下。上のメニューがないアプリでは画面の上端
    const wide = matchMedia('(min-width:700px)'), place = () => { const bar = document.querySelector('.bar'); box.classList.toggle('up', wide.matches); if (!wide.matches) document.body.append(box); else if (bar) bar.append(box); else document.body.prepend(box); };
    place(); wide.addEventListener('change', place); paint();
  });
})();
