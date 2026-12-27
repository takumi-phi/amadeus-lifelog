// ニキシー管の時計と数字、メニュー画面の背景に流す世界線。Amadeus の全アプリで同じファイルを使う。直すときは全部を直す。
// 時計は端末の時刻。何も保存せず、どこにも送らない。<html data-clock="sec"> なら秒まで出す。見た目は css/nixie.css
(() => {
  const two = n => String(n).padStart(2, '0'), WEEK = '日月火水木金土';
  // 文字列を1文字ずつ管に分ける。変わった管だけを点け直す。読み上げと試験のため、つなげた文字は元の文字列と同じにする
  const fill = (el, text) => {
    el.classList.add('tubes'); const old = [...el.children];
    if (old.length !== text.length || old.some((n, i) => n.classList.contains('dot') !== /[.:]/.test(text[i]))) { el.replaceChildren(...[...text].map(c => { const i = document.createElement('i'); if (/[.:]/.test(c)) i.className = 'dot'; i.textContent = c; return i; })); return el; }
    old.forEach((n, i) => { if (n.textContent !== text[i]) { n.textContent = text[i]; n.classList.toggle('flip', !n.classList.contains('flip')); n.classList.toggle('flop', !n.classList.contains('flip')); } }); return el;
  };
  globalThis.Nixie = {fill, tubes: text => fill(document.createElement('span'), text), html: text => `<span class="tubes" aria-hidden="true">${[...text].map(c => `<i${/[.:]/.test(c) ? ' class="dot"' : ''}>${c}</i>`).join('')}</span>`};

  // メニュー画面の背景。左右から来た線が一点に収束して、また分かれる。乱数は使わず、いつも同じ形にする
  const lines = () => {
    const h = (i, k) => { const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); }; let d = '';
    for (let i = 0; i < 52; i++) {
      const p = [[0, h(i, 1) * 600], [300, 390 + (h(i, 2) - .5) * 16], [640, 20 + h(i, 3) * 560], [900, 210 + (h(i, 4) - .5) * 14], [1000, 210 + (h(i, 4) - .5) * 170]];
      d += p.map(([x, y], j) => { if (!j) return `M0 ${y.toFixed(1)}`; const [a, b] = p[j - 1], k = (x - a) / 2; return `C${a + k} ${b.toFixed(1)} ${x - k} ${y.toFixed(1)} ${x} ${y.toFixed(1)}`; }).join('');
    }
    return d;
  };
  addEventListener('DOMContentLoaded', () => {
    const sec = document.documentElement.dataset.clock === 'sec', box = document.createElement('time'), day = fill(document.createElement('span'), '0000.00.00'), week = document.createElement('b'), hour = fill(document.createElement('span'), sec ? '00:00:00' : '00:00');
    box.className = 'nixclock'; box.setAttribute('role', 'img'); box.append(day, week, hour); let timer;
    const paint = () => {
      const t = new Date(), y = t.getFullYear(), m = t.getMonth() + 1, d = t.getDate(), H = t.getHours(), M = t.getMinutes();
      fill(day, `${y}.${two(m)}.${two(d)}`); week.textContent = WEEK[t.getDay()]; fill(hour, `${two(H)}:${two(M)}${sec ? ':' + two(t.getSeconds()) : ''}`);
      const label = `${y}年${m}月${d}日（${WEEK[t.getDay()]}）${H}時${M}分`; if (box.getAttribute('aria-label') !== label) { box.setAttribute('aria-label', label); box.dateTime = `${y}-${two(m)}-${two(d)}T${two(H)}:${two(M)}`; }
      clearTimeout(timer); if (!document.hidden) timer = setTimeout(paint, (sec ? 1000 - t % 1000 : 60000 - t % 60000) + 20);
    };
    paint(); document.addEventListener('visibilitychange', paint); addEventListener('pageshow', paint);
    const bar = document.querySelector('.bar'); if (bar) bar.append(box); else document.body.prepend(box);
    const menus = document.querySelectorAll('.branches'), hold = document.createElement('div');
    hold.innerHTML = `<svg class="attractor" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true"><path d="${lines()}"/></svg>`; const svg = hold.firstChild;
    // メニューが見えている画面でだけ流す。書く画面や計測中の画面には出さない
    const show = () => { const on = [...document.querySelectorAll('.branches')].some(e => e.offsetHeight); if (on !== svg.isConnected) on ? document.body.prepend(svg) : svg.remove(); };
    if (menus.length) { const seen = new ResizeObserver(show); menus.forEach(e => seen.observe(e)); }
    else { const main = document.querySelector('main'); if (main) new MutationObserver(show).observe(main, {childList: true, subtree: true}); } // 画面を作り直すアプリ
    show();
  });
})();
