export type Point = readonly [x: number, y: number]

/** 条件. false なら次の名辞を飛ばす */
export type Condition =
  | 'enemyAir' // 相手が飛んでいる
  | 'enemyAttacking' // 相手が攻撃している
  | 'enemyGuardBroken' // 相手のガードが切れている
  | 'enemyNear' // 相手が NEAR_DISTANCE マス以内にいる
  | 'enemyFar' // 相手が FAR_DISTANCE マス以上離れている
  | 'enemyRecovering' // 相手が攻撃の後の硬直中
  | 'enemyGuarding' // 相手がガードしている
  | 'enemyShooting' // 相手の弾がある
  | 'enemyCornered' // 相手が壁際 (壁から 1 マス以内) にいる
  | 'selfLanded' // 自分が最後に出した攻撃が当たった
  | 'selfBehind' // 残り体力の割合で負けている

export const NEAR_DISTANCE = 2
export const FAR_DISTANCE = 4

/** パンチや投げなど, 弾でない攻撃 */
export interface Melee {
  type: 'melee'
  range: number
  damage: number
  /** 地上から空中の相手に当てたときの威力. 省略すると当たらない */
  airDamage?: number
  /** 相手が攻撃の名辞を実行している途中 (硬直も含む) に当てたときの威力 */
  punishDamage?: number
  /** ガード, 受け止め, パリィでは防げない */
  isThrow?: boolean
  /** 相手を後ろへ動かすマス数. 負なら引き寄せる. 省略すると 1 */
  push?: number
  /** 当てた相手と位置を入れ替える */
  isSwap?: boolean
  /** 当てた相手が動けない時間. 省略すると普通ののけぞり */
  stun?: number
  /** ガードを減らす回数. 省略すると 1 */
  guardDamage?: number
  /** 攻撃中の相手に当てるか, 壁にぶつけると, 追撃できるほど長くのけぞらせる */
  isCrumple?: boolean
  /** このフレームの間, どの攻撃にも当たらない */
  isSafe?: boolean
}

/** 文字を実行したときに起きること */
export type Action =
  | { type: 'move'; dx: 1 | -1 } // 1 マス歩く (正が前)
  | { type: 'jump'; dx: number; air: number; isSafe?: boolean } // dx マス先へ跳び, air フレーム空中にいる. air が 0 なら地上ですり抜ける
  | Melee
  | { type: 'wave'; damage: number; interval: number; life?: number } // interval フレームに 1 マス進む弾を出す. 0 ならその場に残る. life フレームで消える
  | { type: 'guard' } // このフレームの間ガードする
  | { type: 'dodge' } // このフレームの間, どの攻撃にも当たらない
  | { type: 'armor'; hits: number; time: number } // time フレームの間, hits 回まで攻撃を受けても止まらない
  | { type: 'parry'; damage: number; stun: number } // このフレームに受けた攻撃を無効にし, 殴ってきた相手に反撃する
  | { type: 'reflect' } // このフレームの間, 弾をはね返す
  | { type: 'charge' } // 次の攻撃を強くする
  | { type: 'feint' } // 攻撃に見せかける. 同じ攻撃の連続も途切れる
  | { type: 'recharge' } // ガードを全回復する
  | { type: 'condition'; test: Condition }

export type WordKind = 'move' | 'attack' | 'guard' | 'support' | 'condition'

/** 名辞. 1 文字が 1 フレームに当たる */
export interface Word {
  /** つづりを変えても変わらない名前 */
  id: string
  /** 盤面に並べるつづり. 重ねやすいよう, LETTERS の文字だけで作る */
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
const dodge: Action = { type: 'dodge' }
const reflect: Action = { type: 'reflect' }
const melee = (range: number, damage: number, options: Partial<Melee> = {}): Melee => ({
  type: 'melee',
  range,
  damage,
  ...options,
})
const parry = (damage: number, stun = 0): Action => ({ type: 'parry', damage, stun })
const condition = (test: Condition): Action => ({ type: 'condition', test })

/** つづりに使う文字. 種類が少ないほど重ねやすい */
export const LETTERS = 'AIUOKSTN'

/** つづりや形を変えたら上げる. 前の盤面は正しく置けなくなるので, 対戦相手に選ばない */
export const WORDS_VERSION = 2

/** 全名辞. バランス調整は主にここで行う */
export const WORDS: readonly Word[] = [
  {
    id: 'go',
    letters: 'SU',
    meaning: '前進',
    description: '前に 1 マス進む',
    kind: 'move',
    price: 1,
    cells: shape('12'),
    actions: [null, forward],
  },
  {
    id: 'dash',
    letters: 'SUTA',
    meaning: '前ステップ',
    description: '前に 2 マス進む',
    kind: 'move',
    price: 2,
    cells: shape('12', '43'),
    actions: [null, forward, forward, null],
  },
  {
    id: 'back',
    letters: 'NOKI',
    meaning: '後ろステップ',
    description: '後ろに 2 マス下がる',
    kind: 'move',
    price: 2,
    cells: shape('1..', '234'),
    actions: [backward, backward, null, null],
  },
  {
    id: 'jump',
    letters: 'UITA',
    meaning: '垂直ジャンプ',
    description: 'その場で跳ぶ。空中では波動とパンチに当たらない',
    kind: 'move',
    price: 2,
    cells: shape('.34', '12.'),
    actions: [null, { type: 'jump', dx: 0, air: 6 }, null, null],
  },
  {
    id: 'hop',
    letters: 'TON',
    meaning: '前ジャンプ',
    description: '2 マス前へ跳ぶ。相手を跳び越せる',
    kind: 'move',
    price: 2,
    cells: shape('12', '.3'),
    actions: [null, { type: 'jump', dx: 2, air: 4 }, null],
  },
  {
    id: 'rush',
    letters: 'TOTU',
    meaning: '突進',
    description: '前に 3 マス、すばやく進む',
    kind: 'move',
    price: 3,
    cells: shape('12', '43'),
    actions: [forward, forward, forward, null],
  },
  {
    id: 'flip',
    letters: 'SAKA',
    meaning: '後ろ宙返り',
    description: '2 マス後ろへ跳ぶ。跳んでいる間は投げとパンチに当たらない',
    kind: 'move',
    price: 2,
    cells: shape('.4', '.3', '12'),
    actions: [null, { type: 'jump', dx: -2, air: 4 }, null, null],
  },
  {
    id: 'roll',
    letters: 'NUKI',
    meaning: '前転',
    description: '2 マス前へ転がり、相手をすり抜ける。出だしはどの攻撃にも当たらない',
    kind: 'move',
    price: 3,
    cells: shape('12', '.3', '.4'),
    actions: [dodge, { type: 'jump', dx: 2, air: 0, isSafe: true }, dodge, null],
  },
  {
    id: 'jab',
    letters: 'UTI',
    meaning: '小パンチ',
    description: '発生が早い、射程 1 の攻撃',
    kind: 'attack',
    price: 2,
    cells: shape('123'),
    actions: [null, melee(1, 70), null],
  },
  {
    id: 'punch',
    letters: 'TATAK',
    meaning: '大パンチ',
    description: '発生は遅いが強い、射程 2 の攻撃',
    kind: 'attack',
    price: 3,
    cells: shape('123', '..4', '..5'),
    actions: [null, null, melee(2, 115), null, null],
  },
  {
    id: 'wave',
    letters: 'KIKO',
    meaning: '波動',
    description: '前へ進む波動を出す。空中の相手には当たらない。自分の同じ弾が残っている間は出ない',
    kind: 'attack',
    price: 3,
    cells: shape('12.', '.34'),
    actions: [null, null, { type: 'wave', damage: 65, interval: 1 }, null],
  },
  {
    id: 'upper',
    letters: 'TAIKU',
    meaning: '昇竜',
    description: '射程 1 の攻撃。空中の相手には大ダメージ',
    kind: 'attack',
    price: 3,
    cells: shape('.5', '.4', '23', '1.'),
    actions: [null, melee(1, 95, { airDamage: 220 }), null, null, null],
  },
  {
    id: 'poke',
    letters: 'KOTU',
    meaning: '牽制',
    description: '発生が早い、射程 2 の攻撃。威力は低い',
    kind: 'attack',
    price: 2,
    cells: shape('1.', '23', '.4'),
    actions: [null, melee(2, 45), null, null],
  },
  {
    id: 'kick',
    letters: 'SOKU',
    meaning: '長い蹴り',
    description: '射程 3 の攻撃。遠くから届くが、威力は低め',
    kind: 'attack',
    price: 3,
    cells: shape('12', '.3', '.4'),
    actions: [null, null, melee(3, 75), null],
  },
  {
    id: 'sweep',
    letters: 'TAOSU',
    meaning: '足払い',
    description: '射程 2 の攻撃。当たると長く倒れるので、先に動ける',
    kind: 'attack',
    price: 3,
    cells: shape('123', '..4', '..5'),
    actions: [null, null, melee(2, 70, { stun: 6 }), null, null],
  },
  {
    id: 'slide',
    letters: 'SUITO',
    meaning: '滑り込み',
    description: '前に 1 マス進んでから、射程 1 の攻撃を出す',
    kind: 'attack',
    price: 3,
    cells: shape('12..', '.345'),
    actions: [null, forward, melee(1, 85), null, null],
  },
  {
    id: 'tackle',
    letters: 'TAIATA',
    meaning: '体当たり',
    description: '1 回だけ攻撃を受け止めながら 2 マス進み、相手を 2 マス押し出す',
    kind: 'attack',
    price: 4,
    cells: shape('123', '654'),
    actions: [{ type: 'armor', hits: 1, time: 4 }, forward, forward, melee(1, 80, { push: 2 }), null, null],
  },
  {
    id: 'dive',
    letters: 'TAKA',
    meaning: '飛び込み',
    description: '2 マス前へ跳び、空中から攻撃する。跳び越すと後ろから当たり、ガードされない',
    kind: 'attack',
    price: 3,
    cells: shape('1.', '23', '.4'),
    actions: [null, { type: 'jump', dx: 2, air: 3 }, melee(1, 80), null],
  },
  {
    id: 'combo',
    letters: 'TOTON',
    meaning: '連打',
    description: '3 回続けて打つ。当たるのは 1 回だけだが、ガードや受け止めを一気に崩す',
    kind: 'attack',
    price: 3,
    cells: shape('12.', '.34', '..5'),
    actions: [null, melee(1, 65), melee(1, 65), melee(1, 65), null],
  },
  {
    id: 'smash',
    letters: 'OTUTI',
    meaning: 'ガード崩し',
    description: '発生は遅いが、1 回でガードを切る',
    kind: 'attack',
    price: 3,
    cells: shape('1..', '234', '..5'),
    actions: [null, null, null, melee(1, 125, { guardDamage: 2 }), null],
  },
  {
    id: 'impact',
    letters: 'TOKKAN',
    meaning: 'インパクト',
    description:
      '攻撃を 2 回受け止めて打ち返す。攻撃中の相手や壁際では大きくのけぞらせる。隙が大きく、投げに弱い',
    kind: 'attack',
    price: 4,
    cells: shape('123', '..4', '.65'),
    actions: [
      null,
      { type: 'armor', hits: 2, time: 3 },
      forward,
      melee(2, 100, { push: 3, isCrumple: true }),
      null,
      null,
    ],
  },
  {
    id: 'punish',
    letters: 'SASIKA',
    meaning: '差し返し',
    description: '射程 3 の攻撃。攻撃中や攻撃を外した相手には大ダメージ',
    kind: 'attack',
    price: 3,
    cells: shape('123', '654'),
    actions: [null, null, melee(3, 45, { punishDamage: 150 }), null, null, null],
  },
  {
    id: 'dragon',
    letters: 'TATUNO',
    meaning: '無敵昇竜',
    description: 'どの攻撃にも負けない、射程 1 の攻撃。外すと隙がとても大きい',
    kind: 'attack',
    price: 4,
    cells: shape('12.', '.34', '.65'),
    actions: [dodge, melee(1, 100, { airDamage: 180, isSafe: true }), null, null, null, null],
  },
  {
    id: 'burst',
    letters: 'TOUKU',
    meaning: '切り返し',
    description: 'どの攻撃にも負けずに、相手を 4 マス吹き飛ばす。威力は低い',
    kind: 'attack',
    price: 3,
    cells: shape('123', '.54'),
    actions: [dodge, dodge, melee(2, 35, { push: 4, isSafe: true }), null, null],
  },
  {
    id: 'grab',
    letters: 'TUKA',
    meaning: '投げ',
    description: 'ガードも受け止めもできない、射程 1 の攻撃。空中の相手には当たらない',
    kind: 'attack',
    price: 3,
    cells: shape('12', '43'),
    actions: [null, null, melee(1, 105, { isThrow: true }), null],
  },
  {
    id: 'switch',
    letters: 'KOUTAI',
    meaning: '入れ替え投げ',
    description: '射程 1 の投げ。相手と位置を入れ替えて、壁際の有利と不利を逆にする',
    kind: 'attack',
    price: 3,
    cells: shape('12..', '.345', '...6'),
    actions: [null, melee(1, 80, { isThrow: true, isSwap: true }), null, null, null, null],
  },
  {
    id: 'hook',
    letters: 'TUNA',
    meaning: '引き寄せ',
    description: '射程 4 の攻撃。当たると相手を 2 マス引き寄せる',
    kind: 'attack',
    price: 3,
    cells: shape('14', '23'),
    actions: [null, null, melee(4, 55, { push: -2 }), null],
  },
  {
    id: 'laser',
    letters: 'KOUSI',
    meaning: '光線',
    description: '発生は遅いが、射程 7 まで一瞬で届く。空中の相手には当たらない',
    kind: 'attack',
    price: 3,
    cells: shape('123', '.54'),
    actions: [null, null, null, melee(7, 60), null],
  },
  {
    id: 'orb',
    letters: 'OSO',
    meaning: '遅い弾',
    description: '2 フレームに 1 マス進む、強い弾を出す。自分の同じ弾が残っている間は出ない',
    kind: 'attack',
    price: 3,
    cells: shape('12', '.3'),
    actions: [null, { type: 'wave', damage: 75, interval: 2 }, null],
  },
  {
    id: 'mine',
    letters: 'OITA',
    meaning: '設置',
    description:
      '目の前に 30 フレーム残る罠を置く。空中の相手には当たらない。自分の同じ弾が残っている間は出ない',
    kind: 'attack',
    price: 3,
    cells: shape('14', '23'),
    actions: [null, null, { type: 'wave', damage: 80, interval: 0, life: 30 }, null],
  },
  {
    id: 'guard',
    letters: 'KATAI',
    meaning: 'ガード',
    description: '前からの攻撃を防ぐ。続けて防ぐと切れて、しばらく使えない',
    kind: 'guard',
    price: 3,
    cells: shape('123', '.54'),
    actions: [null, guard, guard, guard, guard],
  },
  {
    id: 'dodge',
    letters: 'ISSUN',
    meaning: '回避',
    description: '短い間、投げも含めてどの攻撃にも当たらない',
    kind: 'guard',
    price: 2,
    cells: shape('12.', '.34', '..5'),
    actions: [null, dodge, dodge, dodge, null],
  },
  {
    id: 'parry',
    letters: 'KATIN',
    meaning: 'パリィ',
    description: '攻撃を無効にし、殴ってきた相手の動きを止める。投げは防げない',
    kind: 'guard',
    price: 3,
    cells: shape('123', '..4', '..5'),
    actions: [null, parry(0, 7), parry(0, 7), parry(0, 7), null],
  },
  {
    id: 'counter',
    letters: 'KAUNTAA',
    meaning: '当て身',
    description: '殴ってきた相手に大ダメージを返す。投げは防げず、何も来ないと隙が大きい',
    kind: 'guard',
    price: 3,
    cells: shape('123', '..4', '765'),
    actions: [null, parry(160), parry(160), parry(160), null, null, null],
  },
  {
    id: 'mirror',
    letters: 'OKAISI',
    meaning: '反射',
    description: '弾をはね返す。弾でない攻撃は防げない',
    kind: 'guard',
    price: 2,
    cells: shape('123', '654'),
    actions: [null, reflect, reflect, reflect, reflect, null],
  },
  {
    id: 'armor',
    letters: 'NAITO',
    meaning: '受け止め',
    description: 'しばらくの間、1 回だけ攻撃を受けても止まらない。受けるダメージは半分',
    kind: 'guard',
    price: 3,
    cells: shape('123', '.54'),
    actions: [null, { type: 'armor', hits: 1, time: 14 }, null, null, null],
  },
  {
    id: 'focus',
    letters: 'SINKU',
    meaning: '溜め',
    description: '次の攻撃の威力を 1.5 倍にする。攻撃を受けると失う',
    kind: 'support',
    price: 2,
    cells: shape('12.', '.34', '..5'),
    actions: [null, null, null, null, { type: 'charge' }],
  },
  {
    id: 'fake',
    letters: 'USSO',
    meaning: 'フェイント',
    description: '攻撃に見せかけて、相手の攻撃読みを誘う。同じ攻撃を続けた扱いにもならなくなる',
    kind: 'support',
    price: 1,
    cells: shape('12', '43'),
    actions: [null, null, null, { type: 'feint' }],
  },
  {
    id: 'rest',
    letters: 'NAOS',
    meaning: '立て直し',
    description: 'ガードを全回復する',
    kind: 'support',
    price: 1,
    cells: shape('1234'),
    actions: [null, null, null, { type: 'recharge' }],
  },
  {
    id: 'air',
    letters: 'KUU',
    meaning: '対空判断',
    description: '相手が飛んでいなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('12', '.3'),
    actions: [null, null, condition('enemyAir')],
  },
  {
    id: 'read',
    letters: 'KITA',
    meaning: '攻撃読み',
    description: '相手が攻撃していなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('1234'),
    actions: [null, null, null, condition('enemyAttacking')],
  },
  {
    id: 'open',
    letters: 'SUKI',
    meaning: '隙の判断',
    description: '相手のガードが切れていなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('12', '43'),
    actions: [null, null, null, condition('enemyGuardBroken')],
  },
  {
    id: 'near',
    letters: 'TIKA',
    meaning: '近距離判断',
    description: `相手が ${NEAR_DISTANCE} マス以内にいなければ、次の名辞を飛ばす`,
    kind: 'condition',
    price: 1,
    cells: shape('..4', '123'),
    actions: [null, null, null, condition('enemyNear')],
  },
  {
    id: 'far',
    letters: 'TOO',
    meaning: '遠距離判断',
    description: `相手が ${FAR_DISTANCE} マス以上離れていなければ、次の名辞を飛ばす`,
    kind: 'condition',
    price: 1,
    cells: shape('123'),
    actions: [null, null, condition('enemyFar')],
  },
  {
    id: 'hit',
    letters: 'ATA',
    meaning: 'ヒット確認',
    description: '自分が最後に出した攻撃が当たっていなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('12', '.3'),
    actions: [null, null, condition('selfLanded')],
  },
  {
    id: 'whiff',
    letters: 'SUKAT',
    meaning: '隙の確認',
    description: '相手が攻撃の後の硬直中でなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('123', '.54'),
    actions: [null, null, null, null, condition('enemyRecovering')],
  },
  {
    id: 'block',
    letters: 'KATAK',
    meaning: 'ガード読み',
    description: '相手がガードしていなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('1..', '234', '..5'),
    actions: [null, null, null, null, condition('enemyGuarding')],
  },
  {
    id: 'ball',
    letters: 'UTTA',
    meaning: '弾読み',
    description: '相手の弾がなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('1234'),
    actions: [null, null, null, condition('enemyShooting')],
  },
  {
    id: 'corner',
    letters: 'TUKIAT',
    meaning: '壁際判断',
    description: '相手が壁から 1 マス以内にいなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('123', '654'),
    actions: [null, null, null, null, null, condition('enemyCornered')],
  },
  {
    id: 'lose',
    letters: 'ITAI',
    meaning: '劣勢判断',
    description: '残り体力の割合で負けていなければ、次の名辞を飛ばす',
    kind: 'condition',
    price: 1,
    cells: shape('12', '43'),
    actions: [null, null, null, condition('selfBehind')],
  },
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

/** 説明文での書き方. つづりだけでは分かりにくいので, 意味を添える */
export function getLabel({ letters, meaning }: Word): string {
  return `${letters} (${meaning})`
}

/** フレームメーターでの区分 */
export type Phase = 'startup' | 'active' | 'recovery'

export function getPhases(word: Word): Phase[] {
  const first = word.actions.findIndex((action) => action !== null)
  const last = word.actions.findLastIndex((action) => action !== null)
  return word.actions.map((_, i) => (i < first ? 'startup' : i <= last ? 'active' : 'recovery'))
}
