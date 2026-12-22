import { getCells, type PlacedPiece } from './board'
import { getWord, type Word } from './words'

/** 実行順に並べた名辞の 1 つ分 */
export interface Step {
  piece: PlacedPiece
  word: Word
  /** 文字ごとのフレーム数. 先に実行した名辞と重なった文字は 0 になる (キャンセル) */
  frames: (0 | 1)[]
}

/**
 * 盤面をゴーレムのプログラムに変換する
 *
 * 1 文字目の位置が 上の段から, 同じ段なら左から の順に実行する
 */
export function buildProgram(board: readonly PlacedPiece[]): Step[] {
  const executed = new Set<string>()
  return board
    .map((piece) => {
      const points = getCells(piece).map(([x, y]) => [piece.x + x, piece.y + y] as const)
      return { piece, points }
    })
    .sort((a, b) => {
      const [[ax, ay], [bx, by]] = [a.points[0], b.points[0]]
      return ay - by || ax - bx || a.piece.uid - b.piece.uid
    })
    .map(({ piece, points }) => ({
      piece,
      word: getWord(piece.wordId),
      frames: points.map(([x, y]) => {
        const key = `${x},${y}`
        if (executed.has(key)) return 0
        executed.add(key)
        return 1
      }),
    }))
}

export function countFrames(steps: readonly Step[]): number {
  return steps.reduce((sum, { frames }) => sum + frames.filter((n) => n > 0).length, 0)
}

const BASE_HP = 200
const HP_PER_LETTER = 15

/** 名辞の文字数が多いほど丈夫になる. 重ねた文字もそれぞれ数える */
export function getMaxHp(board: readonly PlacedPiece[]): number {
  return BASE_HP + HP_PER_LETTER * board.reduce((sum, { wordId }) => sum + getWord(wordId).letters.length, 0)
}
