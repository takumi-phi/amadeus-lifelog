// Amadeus Sync：Notion の日次カードを、同じ配信元の /api/cards から受け取る（紅莉栖班の技術報告書、2026-12-20 拓未が採択）。
// 片方向（Notion → 端末）だけ。端末のメモと計測には触れない。カードは全ページそろって形を確かめられたときだけ反映する。
// /api/cards がない配信先（GitHub Pages など）では「自動同期なし」として静かに止まる。従来の手動取込はそのまま使える。
import * as store from './store.js';
import {parseCards, mergeCards} from './backup.js';
import {now} from './schema.js';

export const ENDPOINT = 'api/cards';
const STATE = 'sync';          // meta に保存する同期の状態
const MAX_PAGES = 20;          // 100枚 × 20ページ＝約5年分
const TIMEOUT_MS = 10000;

export const getState = async () => (await store.getMeta(STATE)) || {state: 'idle', lastOk: '', retryAt: ''};
const setState = async patch => { const s = {...await getState(), ...patch}; await store.setMeta(STATE, s); return s; };

async function getPage(cursor, fetchImpl) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const url = ENDPOINT + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
    return await fetchImpl(url, {credentials: 'same-origin', cache: 'no-store', signal: ctl.signal, redirect: 'manual', headers: {accept: 'application/json'}});
  } finally { clearTimeout(timer); }
}

let running = null;
// 同期を1回行う。同時に呼ばれたら走っている1回を待つ。返り値は保存した状態。
// state: ok（反映済み）／off（この配信先にAPIがない）／login（認証が切れた）／wait（429：retryAt まで待つ）／offline（通信できない・途中で失敗）／error（形が不正）
export function syncCards({fetchImpl = (...a) => fetch(...a), force = false} = {}) {
  if (!running) running = run(fetchImpl, force).finally(() => { running = null; });
  return running;
}
export const busy = () => !!running;

async function run(fetchImpl, force) {
  const before = await getState();
  if (!force && before.retryAt && before.retryAt > now()) return before;
  if (!force && before.state === 'off' && before.offAt > new Date(Date.now() - 864e5).toISOString()) return before;   // APIのない配信先：1日1回だけ確かめる
  const all = [];
  let cursor = '', pages = 0;
  try {
    do {
      const r = await getPage(cursor, fetchImpl);
      if (r.status === 404) return setState({state: 'off', retryAt: '', offAt: now()});
      if (r.status === 401 || r.status === 403 || r.type === 'opaqueredirect' || r.redirected) return setState({state: 'login', retryAt: ''});   // 認証切れ（ログイン画面への転送も含む）
      if (r.status === 429) {
        const sec = Math.min(3600, Math.max(5, Number(r.headers.get('retry-after')) || 60));
        return setState({state: 'wait', retryAt: new Date(Date.now() + sec * 1000).toISOString()});
      }
      if (!r.ok) return setState({state: 'offline', retryAt: ''});
      const type = r.headers.get('content-type') || '';
      if (!type.includes('application/json')) return setState({state: 'login', retryAt: ''});   // ログイン画面のHTMLが返った
      const page = await r.json();
      const {cards, bad} = parseCards(page);
      if (bad) return setState({state: 'error', retryAt: '', message: '読めないカード ' + bad + '枚'});
      all.push(...cards);
      cursor = typeof page.next_cursor === 'string' ? page.next_cursor : '';
    } while (cursor && ++pages < MAX_PAGES);
  } catch (e) {
    if (e instanceof SyntaxError || /日次カード/.test(e.message)) return setState({state: 'error', retryAt: '', message: e.message});
    return setState({state: 'offline', retryAt: ''});   // 通信断・タイムアウト：前回の成功時点はそのまま
  }
  const res = await mergeCards(all);                      // 書き込みが終わってから成功とする
  return setState({state: 'ok', lastOk: now(), retryAt: '', message: '', last: res});
}
