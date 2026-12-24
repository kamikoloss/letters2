import type { BattleResult } from './battle'
import { checkPlacement, isValidBoard, type Piece, type PlacedPiece } from './board'
import { pick, type Rng } from './rng'
import { WORDS, getWord } from './words'

export const SHOP_SIZE = 5
export const BENCH_SIZE = 6
export const FIRST_COINS = 10
export const COINS_PER_ROUND = 5
export const REROLL_COST = 1
export const WINS_TO_CLEAR = 7
export const MAX_LIVES = 4

/** 手持ちの単語 */
export interface BenchPiece extends Piece {
  /** 入っている枠 (0 から BENCH_SIZE - 1) */
  slot: number
}

/** 1 プレイ分の状態. そのまま JSON で保存する */
export interface Run {
  id: string
  round: number
  wins: number
  lives: number
  coins: number
  shop: (string | null)[]
  bench: BenchPiece[]
  /** 外周に仮置きした単語も含む */
  board: PlacedPiece[]
  nextUid: number
}

/** 単語の置き場所. 'bench' は手持ちの空いている最初の枠 */
export type Destination = 'bench' | { slot: number } | { x: number; y: number; rot: number }

export function rollShop(rng: Rng): string[] {
  return Array.from({ length: SHOP_SIZE }, () => pick(WORDS, rng).id)
}

export function createRun(rng: Rng): Run {
  return {
    id: Math.floor(rng() * 2 ** 32).toString(36),
    round: 1,
    wins: 0,
    lives: MAX_LIVES,
    coins: FIRST_COINS,
    shop: rollShop(rng),
    bench: [],
    board: [],
    nextUid: 1,
  }
}

/** 手持ちの枠に入れられるか. 埋まっている枠には, 手持ちの単語だけが入れ替えで入れる */
export function canBench(run: Run, uid: number, slot: number): boolean {
  if (!Number.isInteger(slot) || slot < 0 || slot >= BENCH_SIZE) return false
  return run.bench.every((p) => p.slot !== slot) || run.bench.some((p) => p.uid === uid)
}

/**
 * 単語を置く. 置けない場合は何も変えずに false を返す
 */
function put(run: Run, piece: Piece, to: Destination): boolean {
  const without = <T extends Piece>(list: T[]) => list.filter(({ uid }) => uid !== piece.uid)
  if (to === 'bench') {
    const slot = Array.from({ length: BENCH_SIZE }, (_, i) => i).find((i) =>
      run.bench.every((p) => p.slot !== i),
    )
    return slot !== undefined && put(run, piece, { slot })
  }
  if ('slot' in to) {
    const { slot } = to
    if (!canBench(run, piece.uid, slot)) return false
    const from = run.bench.find((p) => p.uid === piece.uid)?.slot
    const others = without(run.bench).map((p) =>
      p.slot === slot && from !== undefined ? { ...p, slot: from } : p,
    )
    run.bench = [...others, { uid: piece.uid, wordId: piece.wordId, rot: piece.rot, slot }]
    run.board = without(run.board)
    return true
  }
  const placed: PlacedPiece = { uid: piece.uid, wordId: piece.wordId, rot: to.rot, x: to.x, y: to.y }
  if (!checkPlacement(run.board, placed).ok) return false
  run.bench = without(run.bench)
  run.board = [...without(run.board), placed]
  return true
}

export function getBoardPrice(board: readonly Piece[]): number {
  return board.reduce((sum, { wordId }) => sum + getWord(wordId).price, 0)
}

/** そのラウンドまでにもらえるコインの合計 = 盤面の価格の上限 */
export function getMaxBoardPrice(round: number): number {
  return FIRST_COINS + COINS_PER_ROUND * (round - 1)
}

export function canBuy(run: Run, shopIndex: number): boolean {
  const wordId = run.shop[shopIndex]
  return !!wordId && getWord(wordId).price <= run.coins
}

export function buy(run: Run, shopIndex: number, to: Destination): boolean {
  const wordId = run.shop[shopIndex]
  if (!wordId || !canBuy(run, shopIndex)) return false
  if (!put(run, { uid: run.nextUid, wordId, rot: 0 }, to)) return false
  run.nextUid++
  run.coins -= getWord(wordId).price
  run.shop[shopIndex] = null
  return true
}

export function findPiece(run: Run, uid: number): Piece | undefined {
  return run.board.find((p) => p.uid === uid) ?? run.bench.find((p) => p.uid === uid)
}

export function move(run: Run, uid: number, to: Destination): boolean {
  const piece = findPiece(run, uid)
  return !!piece && put(run, piece, to)
}

/** 盤面が空のときと, 外周に単語が残っているときは戦えない */
export function canBattle(run: Run): boolean {
  return run.board.length > 0 && isValidBoard(run.board)
}

export function getSellPrice(wordId: string): number {
  return Math.floor(getWord(wordId).price / 2)
}

export function sell(run: Run, uid: number): boolean {
  const piece = findPiece(run, uid)
  if (!piece) return false
  run.board = run.board.filter((p) => p.uid !== uid)
  run.bench = run.bench.filter((p) => p.uid !== uid)
  run.coins += getSellPrice(piece.wordId)
  return true
}

export function reroll(run: Run, rng: Rng): boolean {
  if (run.coins < REROLL_COST) return false
  run.coins -= REROLL_COST
  run.shop = rollShop(rng)
  return true
}

/** 戦闘結果を反映して次のラウンドへ進める */
export function applyResult(run: Run, result: BattleResult, rng: Rng): void {
  if (result === 'win') run.wins++
  if (result === 'lose') run.lives--
  if (getRunStatus(run) !== 'playing') return
  run.round++
  run.coins += COINS_PER_ROUND
  run.shop = rollShop(rng)
}

export function getRunStatus(run: Run): 'playing' | 'clear' | 'over' {
  if (run.wins >= WINS_TO_CLEAR) return 'clear'
  if (run.lives <= 0) return 'over'
  return 'playing'
}
