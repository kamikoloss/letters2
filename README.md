# letters2

単語ブロックを 6×6 の盤面に詰め、サメ同士のオートバトルで戦う非同期対戦ゲームのプロトタイプ。
[letters](https://github.com/kamikoloss/letters) (Godot 版) のアイデアと画像をもとに、Web で作り直している。

## 遊び方

- 毎ラウンド 10 コインで単語を買い、盤面に並べる
- 同じ文字のマスは 1 か所だけ重ねられる (交差)。交差した単語は両方とも効果が 30% 上がる
- 戦闘は自動。7 勝でクリア、4 敗でゲームオーバー
- 相手は同じラウンドの他プレイヤーの盤面。いなければ過去の自分かボットになる

## 開発

Node.js 22.19 以上が必要。

```sh
npm install
npm run dev     # フロントと API をまとめて起動する (KV もローカルで動く)
npm test
npm run build   # 型チェックとビルド
npm run deploy  # Cloudflare Workers へデプロイ (先に npx cf auth login)
```

## 構成

| 場所                   | 内容                                                     |
| ---------------------- | -------------------------------------------------------- |
| `game/`                | ルール。画面にも通信にも依存しない                       |
| `client/`              | Web フロント (Vite)。`index.html` だけはルート直下にある |
| `server/`              | API (Hono, Cloudflare Workers + KV)                      |
| `cloudflare.config.ts` | Cloudflare の設定                                        |

単語の追加やバランス調整は `game/words.ts` で行う。
