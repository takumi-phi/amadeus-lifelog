// 配信元（worker/index.js）の単体試験。Cloudflare にも Notion にもつながず、鍵と応答は架空: node tests/worker.js
const {ok, finish} = require('./helpers.js');
(async () => {
  const W = await import('../worker/index.js');
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const {publicKey, privateKey} = await crypto.subtle.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign', 'verify']);
  const jwk = {...await crypto.subtle.exportKey('jwk', publicKey), kid: 'k1'};
  const env = {ACCESS_TEAM_DOMAIN: 'example.cloudflareaccess.com', ACCESS_AUD: 'aud-1', ALLOWED_EMAIL: 'owner@example.com', NOTION_TOKEN: 'secret-x', NOTION_DATA_SOURCE: 'ds-1'};
  const now = Date.parse('2026-12-20T00:00:00Z'), sec = now / 1000;
  const sign = async (claims, head = {alg: 'RS256', kid: 'k1'}, key = privateKey) => {
    const data = enc(head) + '.' + enc(claims);
    const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data))).toString('base64url');
    return data + '.' + sig;
  };
  let certCalls = 0;
  const fetchImpl = async u => { certCalls++; if (u !== 'https://example.cloudflareaccess.com/cdn-cgi/access/certs') throw Error(u); return new Response(JSON.stringify({keys: [jwk]}), {status: 200}); };
  const good = {iss: 'https://example.cloudflareaccess.com', aud: ['aud-1'], exp: sec + 600, email: 'Owner@Example.com'};
  const v = (t, e = env) => W.verifyAccess(t, e, {fetchImpl, nowMs: now});
  ok(await v(await sign(good)), '正しいトークンは通す（メールの大文字小文字は区別しない）');
  ok(!(await v(await sign({...good, email: 'other@example.com'}))), '別の利用者は断る');
  ok(!(await v(await sign({...good, aud: ['aud-2']}))), '対象（AUD）が違えば断る');
  ok(!(await v(await sign({...good, iss: 'https://evil.cloudflareaccess.com'}))), '発行元が違えば断る');
  ok(!(await v(await sign({...good, exp: sec - 1}))), '期限切れは断る');
  const other = (await crypto.subtle.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign'])).privateKey;
  ok(!(await v(await sign(good, undefined, other))), '署名が違えば断る');
  ok(!(await v(await sign(good, {alg: 'none', kid: 'k1'}))), 'alg が RS256 でなければ断る');
  ok(!(await v('')) && !(await v('a.b')) && !(await v('x.y.z')), 'トークンなし・壊れたトークンは断る');
  ok(!(await v(await sign(good), {...env, ALLOWED_EMAIL: ''})), '設定が欠けていれば断る');
  ok(certCalls <= 2, '公開鍵は1時間まとめて使う');

  // Notion のページ → カード（取り出すのは決めた欄だけ）
  const page = {object: 'page', url: 'https://app.notion.com/p/abc', last_edited_time: '2026-12-19T18:30:00.000Z', properties: {
    '見出し': {title: [{plain_text: '架空の'}, {plain_text: '一日'}]}, '生活日': {date: {start: '2026-12-19'}},
    '要約': {rich_text: [{plain_text: '架空の要約'}]}, '一言': {rich_text: []}, '分類': {multi_select: [{name: '研究'}, {name: '生活'}]},
    '余力': {select: {name: '普通'}}, '入力経路': {multi_select: [{name: 'R2 自動集約'}]}, '本文の秘密': {rich_text: [{plain_text: 'x'}]}}};
  const c = W.mapPage(page);
  ok(c.id === 'day:2026-12-19' && c.title === '架空の一日' && c.tags.join() === '研究,生活' && c.energy === '普通' && c.updated === page.last_edited_time, 'ページの欄をカードの形に移す');
  ok(Object.keys(c).sort().join() === 'day,energy,id,note,summary,tags,title,updated,url', '決めた欄だけを返す');

  // /api/cards：Notion への問い合わせと応答の形
  let sent;
  const notion = async (u, o) => { sent = {u, o, body: JSON.parse(o.body)}; return new Response(JSON.stringify({results: [page, {...page, in_trash: true}], has_more: true, next_cursor: 'c2'}), {status: 200}); };
  let r = await W.cards(env, 'c1', notion);
  const j = await r.json();
  ok(sent.u === 'https://api.notion.com/v1/data_sources/ds-1/query' && sent.o.headers.authorization === 'Bearer secret-x' && sent.body.start_cursor === 'c1' && sent.body.filter.date.is_not_empty, 'Notion へは生活日のあるページだけを問い合わせる');
  ok(j.app === 'amadeus-lifelog-cards' && j.cards.length === 1 && j.next_cursor === 'c2', 'ゴミ箱のページを除き、次のページを伝える');
  ok(r.headers.get('cache-control') === 'private, no-store', '応答はキャッシュさせない');
  r = await W.cards(env, '', async () => new Response('slow down', {status: 429, headers: {'retry-after': '30'}}));
  ok(r.status === 429 && r.headers.get('retry-after') === '30', 'Notion の混雑は 429 で伝える');
  r = await W.cards(env, '', async () => new Response('secret body', {status: 500}));
  ok(r.status === 502 && !(await r.text()).includes('secret'), 'Notion の失敗の本文は返さない');

  // 入口：トークンなしは 401、静的ファイルは ASSETS へ
  const assets = {fetch: async () => new Response('static', {status: 200})};
  r = await W.default.fetch(new Request('https://x.example/api/cards'), {...env, ASSETS: assets});
  ok(r.status === 401, 'トークンなしの /api/cards は 401');
  r = await W.default.fetch(new Request('https://x.example/api/cards'), {ASSETS: assets});
  ok(r.status === 503, '未設定なら 503');
  r = await W.default.fetch(new Request('https://x.example/index.html'), {...env, ASSETS: assets});
  ok((await r.text()) === 'static', '画面は静的ファイルをそのまま配る');
  finish();
})().catch(e => { console.log('FAIL 例外 ' + e.stack); process.exit(1); });
