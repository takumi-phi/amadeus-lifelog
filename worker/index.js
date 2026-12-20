// Amadeus Sync の配信元（Cloudflare Workers）。静的なアプリをそのまま配り、/api/cards だけをこのコードが答える。
// /api/cards：本人だけに、Notion の Life Log DB の日次カードを amadeus-lifelog-cards 形式で返す（読むだけ）。
// 本人確認：Cloudflare Access が付ける Cf-Access-Jwt-Assertion を、署名・発行元・対象・期限・メールで確かめる。
//   Access を通らない別の経路（workers.dev など）から来た要求も、トークンがないので断る。
// 設定（どれもリポジトリに書かず、Cloudflare の Secret／変数に入れる）：
//   NOTION_TOKEN（読取専用のインテグレーション）、NOTION_DATA_SOURCE（Life Log のデータソースID）、
//   ACCESS_TEAM_DOMAIN（例 xxx.cloudflareaccess.com）、ACCESS_AUD（Access アプリの AUD）、ALLOWED_EMAIL（本人のメール）
// 取り出すのは見出し・生活日・要約・一言・分類・余力・ページURL・最終編集日時だけ。本文・関連先・健康の実測値・勤務の情報は読まない。

const NOTION = 'https://api.notion.com/v1';
const NOTION_VERSION = '2025-09-03';
const P = {title: '見出し', day: '生活日', summary: '要約', note: '一言', tags: '分類', energy: '余力'};
const JSON_HEADERS = {'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'};
const reply = (status, body, extra = {}) => new Response(JSON.stringify(body), {status, headers: {...JSON_HEADERS, ...extra}});

// ---- 本人確認（Cloudflare Access の JWT） -------------------------------------
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const b64json = s => JSON.parse(new TextDecoder().decode(b64url(s)));
let certs = {at: 0, team: '', keys: []};
async function accessKeys(team, fetchImpl, nowMs) {
  if (certs.team === team && nowMs - certs.at < 3600e3) return certs.keys;
  const r = await fetchImpl('https://' + team + '/cdn-cgi/access/certs');
  if (!r.ok) throw Error('certs ' + r.status);
  certs = {at: nowMs, team, keys: (await r.json()).keys || []};
  return certs.keys;
}
export async function verifyAccess(token, env, {fetchImpl = fetch, nowMs = Date.now()} = {}) {
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.ALLOWED_EMAIL) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  let head, claims;
  try { head = b64json(parts[0]); claims = b64json(parts[1]); } catch { return false; }
  if (head.alg !== 'RS256') return false;
  const jwk = (await accessKeys(env.ACCESS_TEAM_DOMAIN, fetchImpl, nowMs)).find(k => k.kid === head.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return false;
  const sec = nowMs / 1000, aud = [].concat(claims.aud || []);
  return claims.iss === 'https://' + env.ACCESS_TEAM_DOMAIN && aud.includes(env.ACCESS_AUD)
    && typeof claims.exp === 'number' && claims.exp > sec && !(claims.nbf > sec + 60)
    && String(claims.email || '').toLowerCase() === String(env.ALLOWED_EMAIL).toLowerCase();
}

// ---- Notion のページ → カード -----------------------------------------------
const text = p => (p?.rich_text || p?.title || []).map(t => t.plain_text || '').join('');
export function mapPage(page) {
  const pr = page.properties || {};
  const day = String(pr[P.day]?.date?.start || '').slice(0, 10);
  return {
    id: 'day:' + day, day,
    title: text(pr[P.title]), summary: text(pr[P.summary]), note: text(pr[P.note]),
    tags: (pr[P.tags]?.multi_select || []).map(o => o.name),
    energy: pr[P.energy]?.select?.name || '',
    url: page.url || '', updated: page.last_edited_time || '',
  };
}

export async function cards(env, cursor, fetchImpl = fetch) {
  const body = {page_size: 100, filter: {property: P.day, date: {is_not_empty: true}}, sorts: [{property: P.day, direction: 'descending'}]};
  if (cursor) body.start_cursor = cursor;
  const r = await fetchImpl(NOTION + '/data_sources/' + encodeURIComponent(env.NOTION_DATA_SOURCE) + '/query', {
    method: 'POST', body: JSON.stringify(body),
    headers: {authorization: 'Bearer ' + env.NOTION_TOKEN, 'notion-version': NOTION_VERSION, 'content-type': 'application/json'},
  });
  if (r.status === 429) return reply(429, {error: 'busy'}, {'retry-after': r.headers.get('retry-after') || '60'});
  if (!r.ok) return reply(502, {error: 'notion ' + r.status});   // Notion の応答本文は返さない・残さない
  const data = await r.json();
  const pages = (data.results || []).filter(p => p.object === 'page' && !p.in_trash && !p.archived);
  return reply(200, {app: 'amadeus-lifelog-cards', exported: new Date().toISOString(), cards: pages.map(mapPage), next_cursor: data.has_more ? data.next_cursor : null});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/cards') {
      if (request.method !== 'GET') return reply(405, {error: 'method'});
      if (!env.NOTION_TOKEN || !env.NOTION_DATA_SOURCE) return reply(503, {error: 'not configured'});
      if (!await verifyAccess(request.headers.get('cf-access-jwt-assertion'), env).catch(() => false)) return reply(401, {error: 'login'});
      return cards(env, url.searchParams.get('cursor') || '');
    }
    if (url.pathname.startsWith('/api/')) return reply(404, {error: 'not found'});
    return env.ASSETS.fetch(request);
  },
};
