export type EffectKind =
  | 'attack' // ダメージ
  | 'guard' // ガードを得る
  | 'heal' // HP を回復する
  | 'poison' // 毒を与える (毎秒ダメージ, ガード無視)
  | 'charge' // 交差している自分の単語を早める (amount: 0.1 秒単位)
  | 'slow' // 相手の全単語を遅らせる (amount: 0.1 秒単位)

export interface Effect {
  kind: EffectKind
  amount: number
}

export type Point = readonly [x: number, y: number]

export interface Word {
  id: string
  letters: string
  meaning: string
  price: number
  /** 発動間隔 (0.1 秒単位) */
  cooldown: number
  /** 文字ごとの座標. 読む順に並び, 必ず上下左右に隣り合う (一筆書き) */
  cells: readonly Point[]
  effects: readonly Effect[]
}

/** 形をアスキーアートで書くためのヘルパー. 数字が読む順を表す */
function shape(...rows: string[]): Point[] {
  const cells: Point[] = []
  rows.forEach((row, y) => {
    ;[...row].forEach((c, x) => {
      if (c !== '.') cells[Number(c) - 1] = [x, y]
    })
  })
  return cells
}

const define = (
  letters: string,
  meaning: string,
  price: number,
  cooldown: number,
  cells: Point[],
  ...effects: [EffectKind, number][]
): Word => ({
  id: letters.toLowerCase(),
  letters,
  meaning,
  price,
  cooldown,
  cells,
  effects: effects.map(([kind, amount]) => ({ kind, amount })),
})

/** 全単語. バランス調整は主にここで行う */
export const WORDS: readonly Word[] = [
  define('FIN', 'ひれ', 2, 20, shape('123'), ['attack', 40]),
  define('NET', '網', 2, 26, shape('12', '.3'), ['attack', 54]),
  define('SEA', '海', 2, 28, shape('12', '.3'), ['heal', 46]),
  define('EEL', 'うなぎ', 2, 30, shape('123'), ['poison', 11]),
  define('INK', '墨', 2, 32, shape('1.', '23'), ['slow', 4]),
  define('BITE', 'かみつき', 3, 30, shape('1234'), ['attack', 80]),
  define('TIDE', '潮', 3, 34, shape('12', '43'), ['attack', 82]),
  define('REEF', '岩礁', 3, 34, shape('1..', '234'), ['guard', 92]),
  define('WAVE', '波', 3, 34, shape('12.', '.34'), ['attack', 44], ['guard', 44]),
  define('ECHO', 'こだま', 3, 30, shape('.21', '43.'), ['charge', 14]),
  define('SHARK', 'サメ', 4, 42, shape('123', '..4', '..5'), ['attack', 150]),
  define('SHELL', '貝がら', 4, 42, shape('123', '.54'), ['guard', 148]),
  define('CORAL', 'サンゴ', 4, 40, shape('1.5', '234'), ['heal', 70], ['guard', 70]),
  define('VENOM', '猛毒', 4, 44, shape('12.', '.34', '..5'), ['poison', 32]),
  define('ANCHOR', '錨', 5, 48, shape('123', '654'), ['guard', 160], ['slow', 5]),
  define('KRAKEN', 'クラーケン', 5, 54, shape('12.', '.34', '.65'), ['attack', 245]),
  define('LETTERS', '文字', 6, 50, shape('123', '654', '7..'), ['attack', 180], ['guard', 90], ['charge', 8]),
]

const WORD_MAP = new Map(WORDS.map((word) => [word.id, word]))

export function hasWord(id: string): boolean {
  return WORD_MAP.has(id)
}

export function getWord(id: string): Word {
  const word = WORD_MAP.get(id)
  if (!word) throw new Error(`unknown word: ${id}`)
  return word
}
