# letters2

文字ブロックの「名辞」を 6×6 の盤面に詰めてサメの行動プログラムを作り、格ゲー風のオートバトルで戦う非同期対戦ゲームのプロトタイプ。
[letters](https://github.com/kamikoloss/letters) (Godot 版) のアイデアと画像をもとに、Web で作り直している。

## ルール

対戦相手の決まり方や数値などの詳しい仕様は [SPEC.md](SPEC.md) を参照。

- 最初に 10 コイン、以後は毎ラウンド 5 コインで名辞を買い、盤面に並べる
- 1 文字目の位置が上の段から、左から順に実行する。1 文字が 1 フレーム
- 同じ文字のマスは 1 か所だけ重ねられる。重ねた文字は 1 回で済み、その分だけ早くつながる (キャンセル)
- 条件の名辞は、外れると次の名辞を飛ばす
- 攻撃を受けると動作が中断する。同じ攻撃を続けて出すと威力が半分になる
- 体力は名辞の文字数で増える。300 フレームで決着しなければ、残り体力の割合で判定する
- 7 勝でクリア、4 敗でゲームオーバー
- 相手は同じラウンドの他プレイヤーの盤面。見つからなければボットになる

## 開発

Node.js 22.19 以上が必要。

```sh
npm install
npm run dev     # フロントと API をまとめて起動する (KV もローカルで動く)
npm test
npm run build   # 型チェックとビルド
npm run deploy  # 手元からデプロイ (先に npx cf auth login)。普段は使わない
```

`main` に push すると、Cloudflare Workers Builds が https://letters2.gloxi.workers.dev に自動でデプロイする。

## 構成

| 場所                   | 内容                                                     |
| ---------------------- | -------------------------------------------------------- |
| `game/`                | ルール。画面にも通信にも依存しない                       |
| `client/`              | Web フロント (Vite)。`index.html` だけはルート直下にある |
| `server/`              | API (Hono, Cloudflare Workers + KV)                      |
| `cloudflare.config.ts` | Cloudflare の設定                                        |

名辞の追加やバランス調整は `game/words.ts`、戦闘のルールは `game/battle.ts` で行う。
