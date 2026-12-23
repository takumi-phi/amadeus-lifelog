# Amadeus Life Log

生活の記録を「あとで思い出せる形」で残す、iPhone 向けの Web アプリ。論文執筆支援アプリ Amadeus の姉妹版。
企画書：Notion「Amadeus Life Log｜ライフログシステム 開発企画書（岡部班起草）」。

## できること
起動すると記録の画面（CAPTURE）が開く。ほかの画面と設定は上部の MENU から。配色と部品は姉妹アプリ（Amadeus・Amadeus Writing）と同じ。

| 画面 | 内容 |
|---|---|
| CAPTURE（起動時） | 一行メモ／余力タップ（余裕あり・普通・余力なし。「余力：普通」という一行メモとして残る）／TEMPO（活動タイマー）／今日の記録／押し忘れの手入力 |
| TIMELINE | 生活日ごとのカード（メモ・活動の合計・Notion の日次カード） |
| RECALL | 検索、1年前の今日・1か月前・1週間前 |
| DIGEST | 週の合計、週次まとめの下書き、CSV、JSONバックアップと復元、Notion カードと Tempo の CSV の取り込み |
| SETTINGS | 生活日の区切り（既定4時）、活動の名前・非表示 |

## 使い方（iPhone）
1. GitHub Pages の URL を Safari で開き、共有 →「ホーム画面に追加」。ホーム画面から開くと、ブラウザのデータが消されにくい（K-02）。
2. 週に1回、DIGEST の「JSONバックアップ」でファイルに保存する（7日空くと警告が出る）。
3. 繰り返しの用事の通知は iPhone のリマインダーで（このアプリは通知を出さない。K-04）。

一度開けば、電波のない所でもホーム画面から開いて記録できる（sw.js）。データはこの端末のブラウザ内（IndexedDB）だけにある。アプリが通信するのは自分の配信元の `/api/cards`（日次カードを受け取るだけ）に限る（CSP `connect-src 'self'`）。Tempo（ChatGPT Sites）とは保存場所が別（K-01）なので、移すときは CSV を使う。

## Amadeus Sync（Notion の日次カードを自動で受け取る）
Cloudflare Workers で配ると、アプリを開いたとき・前面に戻ったとき・通信が戻ったときに、Notion の Life Log DB の日次カードが自動で届く（片方向。端末のメモと計測には触れない）。GitHub Pages で開いた場合は自動同期は動かず、下の手動取込を使う。

- 配信元：`worker/index.js`（静的ファイルと `/api/cards`）。`wrangler.toml`、`.github/workflows/deploy.yml`。
- 本人確認：Cloudflare Access。Worker でもトークンの署名・発行元・対象・期限・メールを確かめる。
- Notion から読むのは 見出し・生活日・要約・一言・分類・余力・ページURL・最終編集日時 だけ。応答はキャッシュさせない（`private, no-store`、sw.js も写さない）。
- 全ページそろって形を確かめられたときだけ反映。途中で切れたら何も変えず、次に開いたときに再試行。

### 設定の手順（一度だけ）
1. **Notion**：インテグレーション（内部・読み取りのみ）を作り、Life Log DB の「接続」に加える。トークンと、Life Log のデータソースIDを控える。
2. **Cloudflare**：無料アカウントを作り、「Edit Cloudflare Workers」のAPIトークンとアカウントIDを、GitHub のリポジトリの Secrets に `CLOUDFLARE_API_TOKEN`・`CLOUDFLARE_ACCOUNT_ID` として入れる。Actions の deploy を実行すると `amadeus-lifelog.<名前>.workers.dev` に配信される。
3. **Access**：Workers の設定 → ドメインとルート → workers.dev で Cloudflare Access を有効にし、許可するメールを本人だけにする。表示されるチームのドメインと AUD を控える。
4. **Worker の Secret**：`NOTION_TOKEN`・`NOTION_DATA_SOURCE`・`ACCESS_TEAM_DOMAIN`・`ACCESS_AUD`・`ALLOWED_EMAIL` を入れる（リポジトリには書かない）。
5. **移行**（配信元が変わると端末の記録は引き継がれない。K-02）：旧（GitHub Pages）で JSONバックアップ → 新しいURLを Safari で開いてログイン → ホーム画面に追加 → JSONから復元 → メモ・計測・カードの件数と週の合計が同じかを見る。確かめるまで旧のホーム画面アイコンは消さない。

## Notion の日次カードの取り込み（手動）
DIGEST の欄に次の形の JSON を貼る（Claude に「Life Log DB の直近カードを取り込み用JSONで」と頼むと作れる）。同じものを何度入れても増えない。
```json
{"app": "amadeus-lifelog-cards", "cards": [
  {"day": "2026-12-18", "title": "見出し", "summary": "要約", "note": "一言", "tags": ["研究"], "energy": "普通", "url": "https://app.notion.com/p/..."}
]}
```
`energy` は 余裕あり／普通／余力なし／不明。`url` は Notion のものだけ残す。

## CSV（Tempo と同じ形式）
`活動,開始日時(JST),終了日時(JST),秒数`。日本時間0時をまたぐ区間は日ごとに分ける。UTF-8（BOM付き）・CRLF。

同じ形式の CSV（紅莉栖班 Tempo の書き出し）を DIGEST から取り込める。分かれた行は1区間に戻し、ID は開始時刻と活動名から作るので二重にならない。重なる区間と「睡眠」の行は取り込まない。

## JSON バックアップ
`{app: "amadeus-lifelog", schema: 1, exported, data: {memos, activities, spans, cards}, deleted: {ストア名: [{id, deleted}]}}`。
- memos `{id, created, updated, at, text}`
- activities `{id, created, updated, name, order, hidden}`
- spans `{id, created, updated, activityId, name, start, end}`（end が空なら計測中。name は計測したときの活動名）
- cards `{id, created, updated, day, title, summary, note, tags, energy, url}`

復元は統合（新しい更新が勝つ・削除の記録は復活させない）。この端末の新しい記録は消えない。

## 開発
```
npm install
npm test        # tests/all.js（Playwright + Chromium）
```
ビルドなし。`index.html` を静的に配信するだけで動く。JSファイルを足したら `sw.js` の `FILES` にも足し、`CACHE` の番号を上げる（試験が確かめる）。
