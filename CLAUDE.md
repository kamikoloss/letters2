# letters2

Backpack Battles や Super Auto Pets のような非同期対戦ゲームのプロトタイプ。コマンドと構成は README.md、今の仕様は SPEC.md を参照。

## 方針

- うまくいったらフロントは Godot に置き換える予定。ルールは `game/` に置き、`client/` に書かない
- `game/` は DOM, 通信, 保存に依存させない。乱数は引数の `Rng` で受け取る
- 戦闘 (`game/battle.ts`) は乱数を使わず、左右を入れ替えても公平になるようにする
- 装備の数値で殴り合う Backpack Battles 型ではなく、位置とフレームで読み合う格ゲー型にする
- 画面の配置は縦長と横長の 2 種類だけにする。合わない比率の画面では余白を出し、画面サイズごとの配置を足さない
- 仕様や数値を変えたら、同じコミットで SPEC.md も直す
- 負けた理由が画面を見て分かることを優先する
- API の型は `AppType` を `hono/client` の `hc` に渡して共有する
- サーバーはクライアントの盤面を信用せず、必ず検証する
- Cloudflare の操作には wrangler ではなく `cf` を使う

## 書き方

- 回答、コメント、コミットメッセージ、PR は日本語で書く
- 末尾のセミコロンは使わない。整形は `npm run format`
- コミット前に `npm run build` と `npm test` を通す
