import {
  BOARD_SIZE,
  EDGE_SIZE,
  checkPlacement,
  getCells,
  isInArea,
  type Piece,
  type PlacedPiece,
} from '../../../game/board'
import { h } from './dom'
import { createPieceEl } from './piece'

const DRAG_THRESHOLD = 6
/** 指で隠れないように, タッチのときはつまんだ文字を少し上に表示する (px) */
const TOUCH_LIFT = 48
/** 指の太さの分だけ, 入った場所から少しはみ出しても出たことにしない (px) */
const LEAVE_MARGIN = 16

export type Drop =
  | { type: 'board'; x: number; y: number; rot: number }
  /** 盤面と外周の外. zone は落とした場所の data-zone */
  | { type: 'zone'; zone: string | null }

interface DragOptions {
  piece: Piece
  getBoardEl: () => HTMLElement
  getBoard: () => readonly PlacedPiece[]
  /** ドラッグだけを禁止する (タップはできる) */
  disabled?: boolean
  /** 盤面の外の zone で受け取れるか. 重ねている間の見た目に使う */
  canDropZone: (zone: string) => boolean
  onTap: () => void
  onStart?: () => void
  onDrop: (drop: Drop) => void
}

/** 押してから離すまでの間は true. 同時に 2 つ以上を動かせないようにする */
let active = false

export const isDragging = () => active

/** タップとドラッグを受け付ける. ドラッグ中は R キーか右クリックで回せる */
export function makeDraggable(el: HTMLElement, options: DragOptions): void {
  el.addEventListener('click', (e) => {
    // マウスやタッチは pointerup で処理済みなので, キーボード操作だけを拾う
    if (e.detail === 0) options.onTap()
  })
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || active) return
    startDrag(el, e, options)
  })
}

/**
 * ボタンの上で押して離したら実行する.
 * タッチの click は指が少し滑ると発生しないので, 続けて押すボタンではこちらを使う
 */
export function makeTappable(el: HTMLElement, onTap: () => void): void {
  let pressed: number | null = null
  el.addEventListener('click', (e) => {
    // pointerup で処理済みなので, キーボード操作だけを拾う
    if (e.detail === 0) onTap()
  })
  el.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && !active) pressed = e.pointerId
  })
  el.addEventListener('pointercancel', () => {
    pressed = null
  })
  el.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pressed) return
    pressed = null
    // 押したまま外へ出して離したときは取り消す
    if (!active && el.contains(document.elementFromPoint(e.clientX, e.clientY))) onTap()
  })
}

function startDrag(
  el: HTMLElement,
  down: PointerEvent,
  { piece, getBoardEl, getBoard, disabled, canDropZone, onTap, onStart, onDrop }: DragOptions,
): void {
  const abort = new AbortController()
  const grab = Number((down.target as Element).closest<HTMLElement>('.cell')?.dataset.index ?? 0)
  const lift = down.pointerType === 'touch' ? TOUCH_LIFT : 0
  let { rot } = piece
  let ghost: HTMLElement | null = null
  let marks: HTMLElement | null = null
  let target: Drop = { type: 'zone', zone: null }
  /** いま反応させている置き先 */
  let overEl: HTMLElement | null = null
  let [px, py] = [down.clientX, down.clientY]

  const cellSize = () => getBoardEl().clientWidth / BOARD_SIZE

  const drawGhost = () => {
    ghost?.remove()
    ghost = createPieceEl({ ...piece, rot }, { class: 'ghost' })
    ghost.style.setProperty('--cell', `${cellSize()}px`)
    document.body.append(ghost)
  }

  /** 離したら入る場所を目立たせる. 入らないときは ok を false にする */
  const setOver = (next: HTMLElement | null, ok = true) => {
    if (overEl !== next) overEl?.classList.remove('drop-ok', 'drop-ng')
    overEl = next
    overEl?.classList.toggle('drop-ok', ok)
    overEl?.classList.toggle('drop-ng', !ok)
    ghost?.classList.toggle('over', next !== null)
  }

  /** 指か, つまんでいる名辞の 1 文字でも el にかかっているか */
  const touches = (el: HTMLElement) => {
    const zone = el.getBoundingClientRect()
    const dx = Math.max(zone.left - px, px - zone.right)
    const dy = Math.max(zone.top - py, py - zone.bottom)
    if (Math.max(dx, dy) < LEAVE_MARGIN) return true
    return [...ghost!.querySelectorAll('.cell')].some((cell) => {
      const { left, right, top, bottom } = cell.getBoundingClientRect()
      return left < zone.right && right > zone.left && top < zone.bottom && bottom > zone.top
    })
  }

  /**
   * いまの置き先 (盤面か data-zone の要素) を返す.
   * 境目で判定が揺れないように, 一度入った場所は出きるまで保つ
   */
  const findOver = (isInBoard: boolean): HTMLElement | null => {
    const boardEl = getBoardEl()
    if (isInBoard && overEl === boardEl) return boardEl
    const zoneEl = document.elementFromPoint(px, py)?.closest<HTMLElement>('[data-zone]')
    if (zoneEl) return zoneEl
    if (isInBoard) return boardEl
    return overEl && overEl !== boardEl && touches(overEl) ? overEl : null
  }

  const update = () => {
    if (!ghost || !marks) return
    const size = cellSize()
    const [gx, gy] = getCells({ ...piece, rot })[grab]
    ghost.style.transform = `translate(${px - (gx + 0.5) * size}px, ${py - lift - (gy + 0.5) * size}px)`

    const rect = getBoardEl().getBoundingClientRect()
    const cx = Math.floor((px - rect.left) / size)
    const cy = Math.floor((py - lift - rect.top) / size)
    marks.replaceChildren()
    const next = findOver(isInArea(cx, cy, EDGE_SIZE))
    if (next !== getBoardEl()) {
      const zone = next?.dataset.zone ?? null
      target = { type: 'zone', zone }
      return setOver(next, zone !== null && canDropZone(zone))
    }
    const placed = { ...piece, rot, x: cx - gx, y: cy - gy }
    const { ok, cells } = checkPlacement(getBoard(), placed)
    target = { type: 'board', x: placed.x, y: placed.y, rot }
    setOver(next, ok)
    for (const { x, y, state } of cells) {
      if (state === 'out') continue
      const look = !ok && (state === 'ok' || state === 'edge') ? 'blocked' : state
      marks.append(h('span', { class: `mark ${look}`, style: `--x:${x};--y:${y}` }))
    }
  }

  const rotate = () => {
    rot = (rot + 1) % 4
    drawGhost()
    update()
  }

  const end = () => {
    abort.abort()
    setOver(null)
    ghost?.remove()
    marks?.remove()
    el.classList.remove('dragging')
    document.body.classList.remove('is-dragging')
    active = false
  }

  const on = <K extends keyof WindowEventMap>(type: K, handler: (e: WindowEventMap[K]) => void) =>
    window.addEventListener(type, handler, { signal: abort.signal })
  active = true

  on('pointermove', (e) => {
    if (e.pointerId !== down.pointerId) return
    ;[px, py] = [e.clientX, e.clientY]
    if (!ghost) {
      if (disabled || Math.hypot(px - down.clientX, py - down.clientY) < DRAG_THRESHOLD) return
      onStart?.()
      el.classList.add('dragging')
      document.body.classList.add('is-dragging')
      marks = h('div', { class: 'marks' })
      getBoardEl().append(marks)
      drawGhost()
    }
    update()
  })
  on('pointerup', (e) => {
    if (e.pointerId !== down.pointerId) return
    const moved = ghost !== null
    ;[px, py] = [e.clientX, e.clientY]
    update()
    end()
    if (!moved) return onTap()
    onDrop(target)
  })
  on('pointercancel', (e) => {
    if (e.pointerId !== down.pointerId) return
    const moved = ghost !== null
    end()
    if (moved) onDrop({ type: 'zone', zone: null })
  })
  on('keydown', (e) => {
    if (ghost && e.key.toLowerCase() === 'r') rotate()
  })
  on('contextmenu', (e) => {
    e.preventDefault()
    if (ghost && down.pointerType === 'mouse') rotate()
  })
}
