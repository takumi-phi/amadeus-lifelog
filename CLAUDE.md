# Amadeus Life Log 開発メモ（エージェント向け）

- 要件の正本は Notion「Amadeus Life Log｜ライフログシステム 開発企画書（岡部班起草）」。8章の確認事項 K-01〜K-06 と 9章の運用を守る。範囲外の機能を足さない。
- Amadeus（論文執筆支援アプリ）の姉妹版。ビルドなし・外部ライブラリなし（数式の KaTeX を除く）。通信は自分の配信元の `/api/cards` だけ（CSP `connect-src 'self'`。2026-12-20 拓未が Amadeus Sync とともに承認）。これ以上 CSP を緩めない。
- Amadeus Sync は片方向（Notion → 端末）。`worker/index.js` が読む Notion の欄を増やさない。本人確認（Access のトークン検証）を外さない。Secret・メール・Notion のIDをリポジトリに書かない。
- 健康の計測値（睡眠・HRV・心拍・体温・体重）、職場の詳細、機密は扱わない。入力欄やカードの項目に足さない。
- 生活の記録・JSONバックアップ・CSV・Notionカードの取り込み用JSONをコミットしない（K-06）。リポジトリは公開（2026-12-20 拓未が決定。無料プランで GitHub Pages を使うため）なので、個人的な情報・職場の情報をコードやコメント、試験データにも書かない。
- 生活日は起床日（既定は4時区切り、設定で0〜6時）。TIMELINE と RECALL と一言メモの週振り分けは生活日、週次の活動合計と CSV は暦日（日本時間0時で分割、Tempo と同じ）。週は月曜始まり。
- データの形を変えたら `js/schema.js` の `SCHEMA` と `migrate()`、README の JSON形式を更新する。
- 変更したら `npm test` を通す。iPhone の Safari が対象なので、入力欄16px以上・ボタン44px以上・横はみ出しなしを保つ。
- 見た目は姉妹アプリに揃える（2026-12-24 拓未）：黒地に深紅、上部は AMADEUS・状態・MENU だけ、部品は Amadeus Writing の style.css と同じ。版は index.html の設定画面と CHANGELOG で一致させる。
- `sw.js` はネット優先。JSファイルを足したら `FILES` に足し、`CACHE` の番号を上げる。キャッシュ優先にしない（古い版が残るため）。
- 画面の明るさは `js/theme.js`（全アプリで同じファイル）が `<html data-tone>` に入れる。明るい表示の色は `css/style.css` の末尾の `:root[data-tone=light]` に集める。色を直に書かず、`var(--名前,暗い表示の色)` で書く。直すときは全アプリをそろえる。
- 時計・ニキシー管の数字・世界線は `js/nixie.js` と `css/nixie.css`（全アプリで同じファイル）。直すときは全アプリをそろえる。
- 文章の中の数式は `js/math.js`・`css/math.css`・`js/katex.min.js`（全アプリで同じファイル）。KaTeX は数式の表示だけに使う外部ライブラリの例外（2026-12-27 拓未の依頼）。保存は LaTeX のまま。MathML で出し、CSP を変えない。数式を書ける欄は `<html data-math>` に挙げる。直すときは全アプリをそろえる。
