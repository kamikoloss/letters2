export type Point = readonly [x: number, y: number]

/** 条件. false なら次の名辞を飛ばす */
export type Condition =
  | 'enemyAir' // 相手が飛んでいる
  | 'enemyAttacking' // 相手が攻撃している
  | 'enemyGuardBroken' // 相手のガードが切れている

/** 文字を実行したときに起きること */
export type Action =
  | { type: 'move'; dx: 1 | -1 } // 1 マス歩く (正が前)
  | { type: 'jump'; dx: number; air: number } // dx マス先へ跳び, air フレーム空中にいる
  | { type: 'melee'; range: number; damage: number; airDamage: number } // airDamage: 地上から空中の相手に当てたとき (0 なら当たらない)
  | { type: 'wave'; damage: number } // 前に進む波動を出す
  | { type: 'guard' } // このフレームの間ガードする
  | { type: 'condition'; test: Condition }

export type WordKind = 'move' | 'attack' | 'guard' | 'condition'

/** 名辞. 1 文字が 1 フレームに当たる */
export interface Word {
  id: string
  letters: string
  meaning: string
  description: string
  kind: WordKind
  price: number
  /** 文字ごとの座標. 読む順に並び, 必ず上下左右に隣り合う (一筆書き) */
  cells: readonly Point[]
  /** 文字ごとの動作. null の文字は待つだけ (= 発生前か硬直) */
  actions: readonly (Action | null)[]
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

const forward: Action = { type: 'move', dx: 1 }
const backward: Action = { type: 'move', dx: -1 }
const guard: Action = { type: 'guard' }
const melee = (range: number, damage: number, airDamage = 0): Action => ({
  type: 'melee',
  range,
  damage,
  airDamage,
})
const condition = (test: Condition): Action => ({ type: 'condition', test })

const define = (word: Omit<Word, 'id'>): Word => ({ ...word, id: word.letters.toLowerCase() })

/** 全名辞. バランス調整は主にここで行う */
export const WORDS: readonly Word[] = [
  define({
    letters: 'GO',
    meaning: '前進',
    description: '前に 1 マス進む',
    kind: 'move',
    price: 1,
    cells: shape('12'),
    actions: [null, forward],
  }),
  define({
    letters: 'DASH',
    meaning: '前ステップ',
    description: '前に 2 マス進む',
    kind: 'move',
    price: 2,
    cells: shape('12', '43'),
    actions: [null, forward, forward, null],
  }),
  define({
    letters: 'BACK',
    meaning: '後ろステップ',
    description: '後ろに 2 マス下がる',
    kind: 'move',
    price: 2,
    cells: shape('1..', '234'),
    actions: [backward, backward, null, null],
  }),
  define({
    letters: 'JUMP',
    meaning: '垂直ジャンプ',
    description: 'その場で跳ぶ。空中では波動とパンチに当たらない',
    kind: 'move',
    price: 2,
    cells: shape('.34', '12.'),
    actions: [null, { type: 'jump', dx: 0, air: 6 }, null, null],
  }),
  define({
    letters: 'HOP',
    meaning: '前ジャンプ',
    description: '2 マス前へ跳ぶ。相手を跳び越せる',
    kind: 'move',
    price: 2,
    cells: shape('12', '.3'),
    actions: [null, { type: 'jump', dx: 2, air: 4 }, null],
  }),
  define({
    letters: 'JAB',
    meaning: '小パンチ',
    description: '発生が早い、射程 1 の攻撃',
    kind: 'attack',
    price: 2,
    cells: shape('123'),
    actions: [null, melee(1, 70), null],
  }),
  define({
    letters: 'PUNCH',
    meaning: '大パンチ',
    description: '発生は遅いが強い、射程 2 の攻撃',
    kind: 'attack',
    price: 3,
    cells: shape('123', '..4', '..5'),
    actions: [null, null, melee(2, 115), null, null],
  }),
  define({
    letters: 'WAVE',
    meaning: '波動',
    description: '前へ進む波動を出す。空中の相手には当たらない。自分の波動が残っている間は出ない',
    kind: 'attack',
    price: 3,
    cells: shape('12.', '.34'),
    actions: [null, null, { type: 'wave', damage: 65 }, null],
  }),
  define({
    letters: 'UPPER',
    meaning: '昇竜',
    description: '射程 1 の攻撃。空中の相手には大ダメージ',
    kind: 'attack',
    price: 3,
    cells: shape('.5', '.4', '23', '1.'),
    actions: [null, melee(1, 95, 220), null, null, null],
  }),
  define({
    letters: 'GUARD',
    meaning: 'ガード',
    description: '前からの攻撃を防ぐ。続けて防ぐと切れて、しばらく使えない',
    kind: 'guard',
    price: 3,
    cells: shape('123', '.54'),
    actions: [null, guard, guard, guard, guard],
  }),
  define({
    letters: 'AIR',
    meaning: '対空判断',
    description: '相手が飛んでいなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('12', '.3'),
    actions: [null, null, condition('enemyAir')],
  }),
  define({
    letters: 'READ',
    meaning: '攻撃読み',
    description: '相手が攻撃していなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('1234'),
    actions: [null, null, null, condition('enemyAttacking')],
  }),
  define({
    letters: 'OPEN',
    meaning: '隙の判断',
    description: '相手のガードが切れていなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('12', '43'),
    actions: [null, null, null, condition('enemyGuardBroken')],
  }),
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

/** フレームメーターでの区分 */
export type Phase = 'startup' | 'active' | 'recovery'

export function getPhases(word: Word): Phase[] {
  const first = word.actions.findIndex((action) => action !== null)
  const last = word.actions.findLastIndex((action) => action !== null)
  return word.actions.map((_, i) => (i < first ? 'startup' : i <= last ? 'active' : 'recovery'))
}
