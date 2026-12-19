# Amadeus Life Log

生活の記録を「あとで思い出せる形」で残す、iPhone 向けの Web アプリ。論文執筆支援アプリ Amadeus の姉妹版。
企画書：Notion「Amadeus Life Log｜ライフログシステム 開発企画書（岡部班起草）」。

## できること
| 画面 | 内容 |
|---|---|
| CAPTURE | 一行メモ／TEMPO（活動タイマー）／今日の記録／押し忘れの手入力 |
| TIMELINE | 生活日ごとのカード（メモ・活動の合計・Notion の日次カード） |
| RECALL | 検索、1年前の今日・1か月前・1週間前 |
| DIGEST | 週の合計、週次まとめの下書き、CSV、JSONバックアップと復元、Notion カードと Tempo の CSV の取り込み |
| SETTINGS | 生活日の区切り（既定4時）、活動の名前・非表示 |

## 使い方（iPhone）
1. GitHub Pages の URL を Safari で開き、共有 →「ホーム画面に追加」。ホーム画面から開くと、ブラウザのデータが消されにくい（K-02）。
2. 週に1回、DIGEST の「JSONバックアップ」でファイルに保存する（7日空くと警告が出る）。
3. 繰り返しの用事の通知は iPhone のリマインダーで（このアプリは通知を出さない。K-04）。

一度開けば、電波のない所でもホーム画面から開いて記録できる（sw.js）。データはこの端末のブラウザ内（IndexedDB）だけにある。外へは送らない。Tempo（ChatGPT Sites）とは保存場所が別（K-01）なので、移すときは CSV を使う。

## Notion の日次カードの取り込み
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
