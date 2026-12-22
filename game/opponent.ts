import { Battle } from './battle'
import { BOARD_SIZE, checkPlacement, getCells, getSize, type PlacedPiece } from './board'
import { pick, type Rng } from './rng'
import { COINS_PER_ROUND, REROLL_COST, buy, createRun, reroll, rollShop } from './run'

/** 対戦相手として使う盤面の記録 (非同期対戦の「ゴースト」) */
export interface Ghost {
  runId: string
  round: number
  board: PlacedPiece[]
}

export interface Opponent {
  name: string
  board: PlacedPiece[]
}

/** 1 単語ごとに試す置き方の数. 増やすと交差が増えて強くなる */
const BOT_TRIES = 24
/** 1 ラウンドにショップを見る回数の上限 */
const BOT_SHOPS = 4

/** プレイヤーと同じ予算とショップで, 盤面を適当に組み立てる */
export function createBotBoard(round: number, rng: Rng): PlacedPiece[] {
  const run = createRun(rng)
  for (let r = 1; r <= round; r++) {
    if (r > 1) {
      run.coins += COINS_PER_ROUND
      run.shop = rollShop(rng)
    }
    let shops = 0
    do {
      shops++
      for (let index = 0; index < run.shop.length; index++) {
        const wordId = run.shop[index]
        if (!wordId) continue
        const to = findSpot(run.board, wordId, rng)
        if (to) buy(run, index, to)
      }
    } while (shops < BOT_SHOPS && run.coins > REROLL_COST + 1 && reroll(run, rng))
  }
  return run.board
}

/** ランダムに試した中で, 最も多く交差する置き場所を返す */
function findSpot(board: readonly PlacedPiece[], wordId: string, rng: Rng) {
  let best: { x: number; y: number; rot: number } | null = null
  let bestCrosses = -1
  for (let i = 0; i < BOT_TRIES; i++) {
    const rot = Math.floor(rng() * 4)
    const { w, h } = getSize(getCells({ wordId, rot }))
    const x = Math.floor(rng() * (BOARD_SIZE - w + 1))
    const y = Math.floor(rng() * (BOARD_SIZE - h + 1))
    const { ok, crosses } = checkPlacement(board, { uid: -1, wordId, rot, x, y })
    if (ok && crosses.length > bestCrosses) {
      best = { x, y, rot }
      bestCrosses = crosses.length
    }
  }
  return best
}

/** 候補の最大数. 増やすとボットが強くなるが, 作るのに時間がかかる */
const MAX_BOT_CANDIDATES = 6

/**
 * 候補を総当たりで戦わせて, 一番強い盤面を返す
 *
 * ラウンドが進むほど候補を増やして手強くする
 */
export function createStrongBotBoard(round: number, rng: Rng): PlacedPiece[] {
  const count = Math.min(round, MAX_BOT_CANDIDATES)
  const candidates = Array.from({ length: count }, () => ({ board: createBotBoard(round, rng), score: 0 }))
  candidates.forEach((a, i) => {
    for (const b of candidates.slice(i + 1)) {
      const result = new Battle(a.board, b.board).finish()
      if (result === 'win') a.score++
      if (result === 'lose') b.score++
    }
  })
  return candidates.reduce((best, candidate) => (candidate.score > best.score ? candidate : best)).board
}

const BOT_NAMES = ['はぐれザメ', 'ねむりザメ', 'まよいザメ', 'ものしりザメ', 'くいしんぼザメ']

/** サーバーに相手がいないときに, 同じラウンドの過去の自分かボットを選ぶ */
export function pickLocalOpponent(
  round: number,
  runId: string,
  ghosts: readonly Ghost[],
  rng: Rng,
): Opponent {
  const candidates = ghosts.filter((ghost) => ghost.round === round && ghost.runId !== runId)
  if (candidates.length > 0 && rng() < 0.5) {
    return { name: '過去のあなた', board: pick(candidates, rng).board }
  }
  return { name: pick(BOT_NAMES, rng), board: createStrongBotBoard(round, rng) }
}
