import { getCells, getSize, isOnBoard, type Piece, type PlacedPiece } from '../../../game/board'
import { buildProgram } from '../../../game/program'
import { getPhases, getWord, type Phase } from '../../../game/words'
import { h } from './dom'

/** 名辞の見た目を作る. 1 マスの大きさは CSS 変数 --cell で決まる */
export function createPieceEl(
  piece: Pick<Piece, 'wordId' | 'rot'>,
  props: Record<string, string | number> = {},
): HTMLElement {
  const word = getWord(piece.wordId)
  const cells = getCells(piece)
  const { w, h: height } = getSize(cells)
  const el = h('div', {
    ...props,
    class: `piece kind-${word.kind} ${props.class ?? ''}`,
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

/** 盤面全体を作る. 外周に仮置きした名辞には番号を付けない. pieceProps で名辞ごとの属性を足せる */
export function createBoardEl(
  board: readonly PlacedPiece[],
  pieceProps: (piece: PlacedPiece) => Record<string, string | number> = () => ({}),
): HTMLElement {
  const el = h('div', { class: 'board' })
  const seen = new Set<string>()
  // 重なったマスと実行順の番号は, 名辞より手前に出す
  const overlays: HTMLElement[] = []
  const firstCells = new Map<string, number>()

  const program = buildProgram(board.filter(isOnBoard)).map(({ piece }) => piece)
  const staged = board.filter((piece) => !isOnBoard(piece))
  ;[...program, ...staged].forEach((piece, order) => {
    const { letters } = getWord(piece.wordId)
    const isStaged = order >= program.length
    const pieceEl = createPieceEl(piece, { 'data-uid': piece.uid, ...pieceProps(piece) })
    pieceEl.classList.add('placed')
    pieceEl.classList.toggle('staged', isStaged)
    pieceEl.style.setProperty('--px', String(piece.x))
    pieceEl.style.setProperty('--py', String(piece.y))
    el.append(pieceEl)
    getCells(piece).forEach(([cx, cy], i) => {
      const [x, y] = [piece.x + cx, piece.y + cy]
      const key = `${x},${y}`
      if (seen.has(key)) {
        overlays.unshift(
          h('span', { class: 'cross', 'data-cell': key, style: `--x:${x};--y:${y}` }, letters[i]),
        )
      }
      seen.add(key)
      if (i > 0 || isStaged) return
      const shift = firstCells.get(key) ?? 0
      firstCells.set(key, shift + 1)
      overlays.push(
        h('span', { class: 'order', style: `--x:${x + shift * 0.55};--y:${y}` }, String(order + 1)),
      )
    })
  })
  el.append(...overlays)
  return el
}

const PHASE_NAMES: Record<Phase, string> = { startup: '発生前', active: '動作', recovery: '硬直' }

/** フレームメーター. frames を渡すと, 重なって省略されるフレームも表示する */
export function createFrameMeter(wordId: string, frames?: readonly number[]): HTMLElement {
  const word = getWord(wordId)
  const phases = getPhases(word)
  return h(
    'div',
    { class: 'meter' },
    ...phases.map((phase, i) =>
      h(
        'span',
        { class: `${phase} ${frames?.[i] === 0 ? 'cut' : ''}`, title: PHASE_NAMES[phase] },
        word.letters[i],
      ),
    ),
    h('small', {}, `${frames ? frames.filter((n) => n > 0).length : phases.length}F`),
  )
}
