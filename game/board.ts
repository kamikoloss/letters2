import { getWord, type Effect, type Point } from './words'

export const BOARD_SIZE = 6
/** 交差 1 つにつき効果が増える割合 */
export const CROSS_BONUS = 0.3

/** 所持している単語 */
export interface Piece {
  uid: number
  wordId: string
  /** 時計回りの回転数 (0-3) */
  rot: number
}

/** 盤面に置かれた単語 */
export interface PlacedPiece extends Piece {
  x: number
  y: number
}

export interface PlacementCell {
  x: number
  y: number
  state: 'ok' | 'cross' | 'ng' | 'out'
}

export interface Placement {
  ok: boolean
  cells: PlacementCell[]
  /** 交差する相手の uid */
  crosses: number[]
}

/** 回転後の座標. 左上が [0, 0] になるように詰める */
export function getCells(piece: Pick<Piece, 'wordId' | 'rot'>): Point[] {
  let cells = [...getWord(piece.wordId).cells]
  for (let i = 0; i < piece.rot % 4; i++) {
    const maxY = Math.max(...cells.map(([, y]) => y))
    cells = cells.map(([x, y]): Point => [maxY - y, x])
  }
  return cells
}

export function getSize(cells: readonly Point[]): { w: number; h: number } {
  return {
    w: Math.max(...cells.map(([x]) => x)) + 1,
    h: Math.max(...cells.map(([, y]) => y)) + 1,
  }
}

/**
 * 配置できるかを調べる
 *
 * - 盤面からはみ出せない
 * - 同じ文字のマスだけ重ねられる (= 交差)
 * - 1 組の単語が重なれるのは 1 マスまで, 1 マスに重なれるのは 2 単語まで
 */
export function checkPlacement(board: readonly PlacedPiece[], piece: PlacedPiece): Placement {
  const letters = getWord(piece.wordId).letters
  const occupied = new Map<string, { uid: number; letter: string }[]>()
  for (const other of board) {
    if (other.uid === piece.uid) continue
    const otherLetters = getWord(other.wordId).letters
    getCells(other).forEach(([cx, cy], i) => {
      const key = `${other.x + cx},${other.y + cy}`
      const list = occupied.get(key) ?? []
      list.push({ uid: other.uid, letter: otherLetters[i] })
      occupied.set(key, list)
    })
  }

  const crosses: number[] = []
  const cells = getCells(piece).map(([cx, cy], i): PlacementCell => {
    const x = piece.x + cx
    const y = piece.y + cy
    if (x < 0 || y < 0 || x >= BOARD_SIZE || y >= BOARD_SIZE) return { x, y, state: 'out' }
    const others = occupied.get(`${x},${y}`)
    if (!others) return { x, y, state: 'ok' }
    const [other] = others
    if (others.length > 1 || other.letter !== letters[i] || crosses.includes(other.uid)) {
      return { x, y, state: 'ng' }
    }
    crosses.push(other.uid)
    return { x, y, state: 'cross' }
  })
  return { ok: cells.every(({ state }) => state === 'ok' || state === 'cross'), cells, crosses }
}

/** 盤面の全単語が正しく置かれているか (保存データの検証用) */
export function isValidBoard(board: readonly PlacedPiece[]): boolean {
  return (
    new Set(board.map(({ uid }) => uid)).size === board.length &&
    board.every((piece) => checkPlacement(board, piece).ok)
  )
}

/** 交差ボーナス込みの効果 */
export function getEffects(wordId: string, crossCount: number): Effect[] {
  return getWord(wordId).effects.map(({ kind, amount }) => ({
    kind,
    amount: Math.round(amount * (1 + CROSS_BONUS * crossCount)),
  }))
}
