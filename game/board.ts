import { getWord, type Point } from './words'

export const BOARD_SIZE = 6
/** 盤面の外周にある, 仮置き用のマスの幅. ここに名辞が残っていると戦えない */
export const EDGE_SIZE = 1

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
  /** edge は外周の空きマス */
  state: 'ok' | 'cross' | 'edge' | 'ng' | 'out'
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

/** 盤面の端から margin マス外までに入っているか */
export function isInArea(x: number, y: number, margin = 0): boolean {
  return Math.min(x, y) >= -margin && Math.max(x, y) < BOARD_SIZE + margin
}

/** 外周にはみ出さず, 盤面に収まっているか */
export function isOnBoard(piece: PlacedPiece): boolean {
  return getCells(piece).every(([x, y]) => isInArea(piece.x + x, piece.y + y))
}

/**
 * 配置できるかを調べる
 *
 * - 盤面と外周からはみ出せない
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
    if (!isInArea(x, y, EDGE_SIZE)) return { x, y, state: 'out' }
    const others = occupied.get(`${x},${y}`)
    if (!others) return { x, y, state: isInArea(x, y) ? 'ok' : 'edge' }
    const [other] = others
    if (others.length > 1 || other.letter !== letters[i] || crosses.includes(other.uid)) {
      return { x, y, state: 'ng' }
    }
    crosses.push(other.uid)
    return { x, y, state: 'cross' }
  })
  return { ok: cells.every(({ state }) => state !== 'ng' && state !== 'out'), cells, crosses }
}

/** 全単語が正しく置かれているか. 外周への仮置きも認める (保存データの検証用) */
export function isValidLayout(board: readonly PlacedPiece[]): boolean {
  return (
    new Set(board.map(({ uid }) => uid)).size === board.length &&
    board.every((piece) => checkPlacement(board, piece).ok)
  )
}

/** 全単語が盤面に収まり, 正しく置かれているか. 戦闘に使えるのはこの盤面だけ */
export function isValidBoard(board: readonly PlacedPiece[]): boolean {
  return board.every(isOnBoard) && isValidLayout(board)
}
