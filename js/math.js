// 文章の中の数式。$E=mc^2$ や $$…$$（\( \) と \[ \] も可）を、書いた LaTeX のまま保存し、見せるときだけ数式にする。Amadeus の全アプリで同じファイルを使う。直すときは全部を直す。
// <html data-math="#id,…"> に挙げた入力欄に「数式」ボタンと下見を付ける。ほかの場所の文章にある数式は、そのまま数式で表示する。
// KaTeX（js/katex.min.js、MIT）は数式があるときだけ読む。MathML で出すので、書体の配信も CSP の変更も要らない。どこにも送らない。見た目は css/math.css
(() => {
  const RE = /\\\$|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$((?:\\[\s\S]|[^$\\\n])+?)\$(?!\d)/g;
  // 文章から数式を拾う。「$5 と $10」のような金額は、$ の内側に空白があるか、閉じの直後が数字なので数式にしない
  const find = text => {
    const out = []; let m; RE.lastIndex = 0;
    while ((m = RE.exec(text))) {
      if (m[0] === '\\$') continue;
      const tex = m[1] ?? m[2] ?? m[3] ?? m[4], block = m[1] != null || m[2] != null;
      if (!tex.trim() || (m[4] != null && (/^\s|\s$/.test(tex)))) { RE.lastIndex = m.index + 1; continue; }
      out.push({at: m.index, end: m.index + m[0].length, tex, block});
    }
    return out;
  };
  const maybe = s => s.includes('$') || s.includes('\\(') || s.includes('\\[');
  const here = document.currentScript?.src; let wait;
  const load = () => globalThis.katex ? Promise.resolve() : wait ??= new Promise((ok, ng) => { const s = document.createElement('script'), own = document.getElementById('katex-src'); if (own) { s.textContent = own.textContent; document.head.append(s); globalThis.katex ? ok() : ng(new Error('数式の部品を読めない')); return; } /* 1ファイルのアプリは中に持つ */ s.src = new URL('katex.min.js', here).href; s.onload = ok; s.onerror = () => { wait = null; s.remove(); ng(new Error('数式の部品を読めない')); }; document.head.append(s); });
  const kept = new Map();
  // 1つの数式を要素にする。書き間違いは、書いたままの文字と理由を返す
  const draw = ({tex, block}, raw) => {
    const key = (block ? 'B' : 'I') + tex; let e = kept.get(key);
    if (!e) {
      e = document.createElement('span'); e.className = 'tex' + (block ? ' block' : '');
      try { globalThis.katex.render(tex, e, {displayMode: block, throwOnError: true, strict: false, trust: false, maxExpand: 1000, output: 'mathml'});
        for (const o of e.querySelectorAll('mo')) if (o.textContent === '\u2061' && /^(mi|mn|msub|msup|mfrac)$/.test(o.nextElementSibling?.localName || '')) { const g = document.createElementNS(e.querySelector('math').namespaceURI, 'mspace'); g.setAttribute('width', '.17em'); o.after(g); } } // ln W のように、関数名と文字の間を空ける
      catch (x) { e.className = 'tex bad'; e.textContent = tex; e.title = String(x.message).replace(/^KaTeX parse error: /, ''); }
      if (kept.size > 400) kept.clear(); kept.set(key, e);
    }
    e = e.cloneNode(true); if (e.classList.contains('bad') && raw) e.textContent = raw; return e;
  };
  const parts = (text, list) => { const f = document.createDocumentFragment(); let i = 0; for (const x of list) { f.append(text.slice(i, x.at), draw(x, text.slice(x.at, x.end))); i = x.end; } f.append(text.slice(i)); return f; };

  // ---- 表示：画面に出た文章の数式を描く。入力欄・コード・図の中は触らない
  const SKIP = 'textarea,input,select,option,code,pre,svg,script,style,math,mark,.tex,.tex-view,.tex-box,[contenteditable]';
  // 行の中の長い数式は途中で折れないので、置き場所より広ければ、その場で横に送れる形にする
  const fit = root => { for (const m of root.querySelectorAll?.('.tex:not(.block) > .katex math, .tex:not(.block) > math') || []) { let q = m.closest('.tex').parentElement; while (q && getComputedStyle(q).display === 'inline') q = q.parentElement; if (q?.clientWidth && m.getBoundingClientRect().width > q.clientWidth) m.closest('.tex').classList.add('wide'); } };
  const show = (root, then) => { // then：部品の読み込みを待ったとき、描く代わりに呼ぶ（大きさを測って並べ直す画面用）
    if (root.nodeType === 3 ? !maybe(root.data) : !maybe(root.textContent)) return;
    const list = [], add = n => { if (maybe(n.data) && n.parentElement && !n.parentElement.closest(SKIP) && find(n.data).length) list.push(n); };
    if (root.nodeType === 3) add(root); else { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (w.nextNode()) add(w.currentNode); }
    if (!list.length) return; if (!globalThis.katex) { load().then(() => root.isConnected && (then ? then() : show(root)), () => {}); return; }
    const at = new Set(); for (const n of list) { at.add(n.parentElement); n.replaceWith(parts(n.data, find(n.data))); }
    for (const p of at) fit(p);
  };

  // ---- 入力欄：下に「数式」ボタンと、数式のある段落の下見を付ける
  const put = (t, a, b, s) => { // 元に戻す（⌘Z）が効くよう、打ったのと同じ扱いで書き換える
    t.focus(); t.setSelectionRange(a, b); const want = t.value.slice(0, a) + s + t.value.slice(b);
    try { document.execCommand(s ? 'insertText' : 'delete', false, s); } catch { /* 下で直す */ }
    if (t.value !== want) { t.value = want; t.setSelectionRange(a + s.length, a + s.length); t.dispatchEvent(new Event('input', {bubbles: true})); }
  };
  const seen = new WeakSet(), VALUE = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  const attach = t => {
    if (seen.has(t)) return; seen.add(t);
    const bar = document.createElement('div'), b = document.createElement('button'), view = document.createElement('div'); let timer;
    bar.className = 'tex-bar'; b.type = 'button'; b.innerHTML = '<i aria-hidden="true">√x</i> 数式'; b.title = 'LaTeX で数式を入れる（⌘/Ctrl + Shift + E）'; view.className = 'tex-view'; view.hidden = true; view.setAttribute('aria-label', '数式の下見'); bar.append(b);
    t.after(view, bar);
    const paint = () => {
      const text = t.value, all = maybe(text) ? find(text) : []; if (!all.length) { view.hidden = true; view.replaceChildren(); return; }
      if (!globalThis.katex) { load().then(paint, () => {}); return; }
      const rows = []; let i = 0; // 数式のある行だけを出す（長い文章で同じものが二重に並ばないように）
      while (i < all.length) { const a = text.lastIndexOf('\n', all[i].at - 1) + 1, own = [all[i++]]; let z = text.indexOf('\n', own[0].end); if (z < 0) z = text.length; while (i < all.length && all[i].at < z) { own.push(all[i++]); z = text.indexOf('\n', own.at(-1).end); if (z < 0) z = text.length; } rows.push([a, z, own]); }
      let n = 0; view.replaceChildren(...rows.map(([a, z, own]) => { const p = document.createElement('p'); p.append(parts(text.slice(a, z), own.map(x => ({...x, at: x.at - a, end: x.end - a})))); for (const e of p.querySelectorAll('.tex')) { e.dataset.n = n++; e.tabIndex = 0; e.setAttribute('role', 'button'); if (!e.title) e.title = '押すと直せる'; } return p; })); view.hidden = false;
      fit(view);
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(paint, 120); };
    t.addEventListener('input', later);
    Object.defineProperty(t, 'value', {configurable: true, get() { return VALUE.get.call(this); }, set(v) { VALUE.set.call(this, v); later(); }}); // アプリが書き換えたときも下見を合わせる
    const open = k => { if (t.disabled || t.readOnly) return; const x = k == null ? find(t.value).find(x => x.at < t.selectionEnd && t.selectionStart < x.end || (t.selectionStart === t.selectionEnd && x.at < t.selectionStart && t.selectionStart < x.end)) : find(t.value)[k]; edit(t, x); };
    b.addEventListener('click', () => open()); t.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.code === 'KeyE') { e.preventDefault(); open(); } });
    const pick = e => { const x = e.target.closest('.tex'); if (x) { e.preventDefault(); open(+x.dataset.n); } };
    view.addEventListener('click', pick); view.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') pick(e); });
    later();
  };

  // ---- 数式の小窓。打つとすぐ下に数式が出る
  const KEYS = [['分数', '\\frac{|}{}'], ['x²', '^{|}'], ['xₙ', '_{|}'], ['√', '\\sqrt{|}'], ['∑', '\\sum_{|}^{}'], ['∫', '\\int_{|}^{}'], ['lim', '\\lim_{|}'], ['\\', '\\'], ['{ }', '{|}'], ['→', '\\to '], ['⇒', '\\Rightarrow '], ['⇔', '\\Leftrightarrow '], ['⇌', '\\rightleftharpoons '], ['∀', '\\forall '], ['∃', '\\exists '], ['¬', '\\neg '], ['∧', '\\land '], ['∨', '\\lor '], ['□', '\\Box '], ['◇', '\\Diamond '], ['∈', '\\in '], ['⊂', '\\subset '], ['≠', '\\neq '], ['≤', '\\leq '], ['≈', '\\approx '], ['×', '\\times '], ['∂', '\\partial '], ['∞', '\\infty '], ['α', '\\alpha '], ['β', '\\beta '], ['Δ', '\\Delta '], ['λ', '\\lambda '], ['文字', '\\text{|}']];
  let box, ui, now;
  const build = () => {
    box = document.createElement('dialog'); box.className = 'tex-box'; box.setAttribute('aria-label', '数式');
    box.innerHTML = '<div class="tex-out" aria-live="polite"></div><textarea rows="2" aria-label="LaTeX" placeholder="E = mc^2" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"></textarea><div class="tex-keys" role="group" aria-label="記号"></div><label class="tex-own"><input type="checkbox"> 独立した行に大きく出す</label><div class="tex-act"><button type="button" data-a="ok">決定</button><button type="button" data-a="no">やめる</button><button type="button" data-a="del">数式を消す</button></div>';
    ui = {out: box.querySelector('.tex-out'), src: box.querySelector('textarea'), own: box.querySelector('input'), del: box.querySelector('[data-a=del]'), ok: box.querySelector('[data-a=ok]')};
    box.querySelector('.tex-keys').append(...KEYS.map(([s, k]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = s; b.title = k.replace('|', '').trim(); b.addEventListener('click', () => { const t = ui.src, a = t.selectionStart, z = t.selectionEnd, w = t.value.slice(a, z), at = k.indexOf('|'), s = k.replace('|', w); put(t, a, z, s); const c = a + (at < 0 ? s.length : at + w.length); t.setSelectionRange(c, c); }); return b; }));
    const draft = () => { const tex = ui.src.value.trim(); ui.ok.disabled = !tex; if (!tex || !globalThis.katex) { ui.out.textContent = tex; ui.out.classList.remove('err'); return; } const e = draw({tex, block: ui.own.checked}), bad = e.classList.contains('bad'); ui.out.classList.toggle('err', bad); if (bad) ui.out.textContent = '書きかけ：' + e.title; else ui.out.replaceChildren(e); };
    ui.draft = draft; ui.src.addEventListener('input', draft); ui.own.addEventListener('change', draft);
    const done = a => {
      const {t, x, a: from, b: to} = now, tex = ui.src.value.trim().replace(/\n\s*\n/g, '\n'), big = ui.own.checked; box.close(); if (a === 'no' || (a === 'ok' && !tex)) { t.focus(); t.setSelectionRange(to, to); return; }
      if (a === 'del') { put(t, from, to, ''); return; }
      let s = big ? '$$' + tex + '$$' : '$' + tex.replace(/\s*\n\s*/g, ' ') + '$'; const v = t.value;
      if (big && !x) s = (from && v[from - 1] !== '\n' ? '\n' : '') + s + (v[to] === '\n' ? '' : '\n'); else if (!big && /\d/.test(v[to] || '')) s += ' '; // 直後が数字だと金額と見分けられない
      put(t, from, to, s);
    };
    box.querySelector('.tex-act').addEventListener('click', e => { const a = e.target.dataset.a; if (a) done(a); });
    box.addEventListener('cancel', e => { e.preventDefault(); done('no'); });
    ui.src.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (ui.src.value.trim()) done('ok'); } });
    for (const k of ['input', 'change', 'keydown', 'keyup', 'click', 'pointerdown', 'beforeinput', 'paste']) box.addEventListener(k, e => e.stopPropagation()); // アプリ側の置き換えやショートカットに渡さない
    document.body.append(box);
  };
  const edit = (t, x) => {
    if (!box) build(); const a = x ? x.at : t.selectionStart, b = x ? x.end : t.selectionEnd, sel = x ? x.tex : t.value.slice(a, b);
    now = {t, x, a, b}; ui.src.value = sel.trim(); ui.own.checked = !!x?.block; ui.del.hidden = !x; ui.draft(); box.showModal(); ui.src.focus(); ui.src.setSelectionRange(ui.src.value.length, ui.src.value.length);
    load().then(ui.draft, () => { ui.out.textContent = '数式の部品を読めない。電波のある所で一度開くと使える。'; });
  };

  // 見出しなどを n 文字で切る。数式の途中では切らず、その数式の終わりまで残す
  const cut = (s, n) => { let e = [...s].slice(0, n).join('').length; for (const x of maybe(s) ? find(s) : []) if (x.at < e && e < x.end) e = x.end; return e < s.length ? s.slice(0, e) + '…' : s; };
  globalThis.TeXText = {find, cut, show, strip: s => { let o = '', i = 0; for (const x of find(s)) { o += s.slice(i, x.at) + ' '.repeat(x.end - x.at); i = x.end; } return o + s.slice(i); }};
  addEventListener('DOMContentLoaded', () => {
    const want = document.documentElement.dataset.math, scan = r => { if (r.nodeType === 1 && want) { if (r.matches(want)) attach(r); r.querySelectorAll(want).forEach(attach); } if (r.nodeType === 1 || r.nodeType === 3) show(r); };
    scan(document.body); new MutationObserver(l => { for (const m of l) for (const n of m.addedNodes) if (n.isConnected) scan(n); }).observe(document.body, {childList: true, subtree: true});
  });
})();
