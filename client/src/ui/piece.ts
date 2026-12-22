import {
  checkPlacement,
  getCells,
  getEffects,
  getSize,
  type Piece,
  type PlacedPiece,
} from '../../../game/board'
import { STEPS_PER_SECOND } from '../../../game/battle'
import { getWord, type EffectKind } from '../../../game/words'
import { h } from './dom'

/** 単語の見た目を作る. 1 マスの大きさは CSS 変数 --cell で決まる */
export function createPieceEl(
  piece: Pick<Piece, 'wordId' | 'rot'>,
  props: Record<string, string | number> = {},
): HTMLElement {
  const word = getWord(piece.wordId)
  const cells = getCells(piece)
  const { w, h: height } = getSize(cells)
  const el = h('div', {
    ...props,
    class: `piece kind-${word.effects[0].kind} ${props.class ?? ''}`,
    style: `--w:${w};--h:${height}`,
  })
  // 読む順につながりが分かるように, 隣の文字との間を橋でつなぐ
  cells.slice(1).forEach(([x, y], i) => {
    const [px, py] = cells[i]
    el.append(h('span', { class: 'link', style: `--x:${(x + px) / 2};--y:${(y + py) / 2}` }))
  })
  cells.forEach(([x, y], i) => {
    el.append(
      h(
        'span',
        { class: i === 0 ? 'cell first' : 'cell', style: `--x:${x};--y:${y}`, 'data-index': i },
        h('b', {}, word.letters[i]),
      ),
    )
  })
  return el
}

/** 盤面全体を作る. pieceProps で単語ごとの属性を足せる */
export function createBoardEl(
  board: readonly PlacedPiece[],
  pieceProps: (piece: PlacedPiece) => Record<string, string | number> = () => ({}),
): HTMLElement {
  const el = h('div', { class: 'board' })
  const seen = new Set<string>()
  const crosses: HTMLElement[] = []
  for (const piece of board) {
    const pieceEl = createPieceEl(piece, { 'data-uid': piece.uid, ...pieceProps(piece) })
    pieceEl.classList.add('placed')
    pieceEl.style.setProperty('--px', String(piece.x))
    pieceEl.style.setProperty('--py', String(piece.y))
    el.append(pieceEl)
    getCells(piece).forEach(([cx, cy], i) => {
      const [x, y] = [piece.x + cx, piece.y + cy]
      if (seen.has(`${x},${y}`)) {
        const letter = getWord(piece.wordId).letters[i]
        crosses.push(h('span', { class: 'cross', style: `--x:${x};--y:${y}` }, letter))
      }
      seen.add(`${x},${y}`)
    })
  }
  // 交差マスは最前面に重ねる
  el.append(...crosses)
  return el
}

const seconds = (amount: number) => (amount / STEPS_PER_SECOND).toFixed(1)

const EFFECT_TEXT: Record<EffectKind, (n: number) => string> = {
  attack: (n) => `${n} ダメージ`,
  guard: (n) => `ガード +${n}`,
  heal: (n) => `HP ${n} 回復`,
  poison: (n) => `毒 +${n}`,
  charge: (n) => `交差中の味方を ${seconds(n)} 秒早める`,
  slow: (n) => `相手の全単語を ${seconds(n)} 秒遅らせる`,
}

/** 「3.0 秒ごと: 80 ダメージ」のような説明文 */
export function describeWord(wordId: string, crossCount = 0): string {
  const effects = getEffects(wordId, crossCount).map(({ kind, amount }) => EFFECT_TEXT[kind](amount))
  return `${seconds(getWord(wordId).cooldown)} 秒ごと: ${effects.join(' / ')}`
}

export function countCrosses(board: readonly PlacedPiece[], piece: PlacedPiece): number {
  return checkPlacement(board, piece).crosses.length
}
