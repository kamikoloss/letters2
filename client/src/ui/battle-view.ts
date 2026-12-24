import type { PlacedPiece } from '../../../game/board'
import {
  Battle,
  FIELD_WIDTH,
  MAX_GUARD,
  TIME_LIMIT,
  type BattleEvent,
  type Fighter,
} from '../../../game/battle'
import type { Opponent } from '../../../game/opponent'
import { loadDebug, saveDebug } from '../storage'
import { h } from './dom'
import { createBoardEl } from './piece'

/** 等速のときの 1 フレームの長さ (ミリ秒) */
const FRAME_MS = 200
/** 壁が迫ったときに, 両者を止めて見せる時間 (ミリ秒). 速さに応じて短くなる */
const SQUEEZE_HOLD_MS = 600
const SPEEDS = [1, 2, 4]
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

interface BattleOptions {
  round: number
  board: PlacedPiece[]
  opponent: Opponent
  enemyImage: string
}

function getEventText(event: BattleEvent): string | null {
  switch (event.type) {
    case 'hit':
      return `${event.isThrow ? '投げ ' : event.isCrumple ? 'くずれ ' : ''}-${event.amount}`
    case 'armor':
      return `受け止め -${event.amount}`
    case 'parry':
      return '受け流し'
    case 'reflect':
      return '反射'
    case 'wallHit':
      return '壁に激突'
    case 'guard':
      return 'ガード'
    case 'guardBreak':
      return 'ガード切れ'
    case 'clash':
      return '相殺'
    default:
      return null
  }
}

/** 戦闘を再生する. 終わったら解決する Promise を返す */
export function playBattle(
  root: HTMLElement,
  { round, board, opponent, enemyImage }: BattleOptions,
): Promise<void> {
  return new Promise((resolve) => {
    const battle = new Battle(board, opponent.board)
    let speed = SPEEDS[0]
    let isPaused = false
    let elapsed = 0
    let last: number | null = null

    const sides = [
      { name: 'あなた', image: 'images/shark_a.webp', board },
      { name: opponent.name, image: enemyImage, board: opponent.board },
    ].map(({ name, image, board: pieces }, side) => {
      const boardEl = createBoardEl(pieces)
      const hpBar = h('i', { class: 'hp' })
      const hpText = h('span', { class: 'hp-text' })
      const guard = h('span', { class: 'guard-stock' })
      const current = h('p', { class: 'current' })
      const image_ = h('img', { src: image, alt: name })
      return {
        hpBar,
        hpText,
        guard,
        current,
        shark: h('div', { class: 'shark' }, image_),
        pieceEls: new Map(
          [...boardEl.querySelectorAll<HTMLElement>('.piece')].map((el) => [Number(el.dataset.uid), el]),
        ),
        crossEls: new Map(
          [...boardEl.querySelectorAll<HTMLElement>('.cross')].map((el) => [el.dataset.cell, el]),
        ),
        lit: [] as HTMLElement[],
        status: h(
          'section',
          { class: side === 0 ? 'status you' : 'status enemy' },
          h('h2', {}, name, guard),
          h('div', { class: 'bar' }, hpBar, hpText),
        ),
        brain: h('section', { class: 'brain' }, current, boardEl),
      }
    })

    const field = h(
      'div',
      { class: 'field', style: `--width:${FIELD_WIDTH}` },
      ...sides.map(({ shark }) => shark),
    )
    // デバッグ表示: マス目と当たり判定
    const boxLayer = h('div', { class: 'boxes' })
    field.prepend(h('div', { class: 'grid' }, ...Array.from({ length: FIELD_WIDTH }, () => h('i'))))
    field.append(boxLayer)
    field.prepend(h('div', { class: 'wall left' }), h('div', { class: 'wall right' }))
    let isDebug = loadDebug()
    const applyDebug = () => {
      field.classList.toggle('debug', isDebug)
      debugButton.setAttribute('aria-pressed', String(isDebug))
    }
    const debugButton = h(
      'button',
      {
        type: 'button',
        class: 'toggle',
        onclick: () => {
          isDebug = !isDebug
          saveDebug(isDebug)
          applyDebug()
        },
      },
      'デバッグ',
    )
    applyDebug()
    const waveEls = new Map<number, HTMLElement>()
    const clock = h('p', { class: 'clock' })

    const speedButton = h(
      'button',
      {
        type: 'button',
        onclick: () => {
          speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
          speedButton.textContent = `速さ ×${speed}`
          field.style.setProperty('--frame', `${FRAME_MS / speed}ms`)
        },
      },
      `速さ ×${speed}`,
    )
    const pauseButton = h(
      'button',
      {
        type: 'button',
        onclick: () => {
          isPaused = !isPaused
          pauseButton.textContent = isPaused ? '再開' : '停止'
          stepButton.disabled = !isPaused
        },
      },
      '停止',
    )
    const stepButton = h('button', { type: 'button', disabled: true, onclick: () => advance() }, 'コマ送り')
    const skipButton = h('button', { type: 'button', onclick: () => battle.finish() }, 'スキップ')

    const drawFighter = (fighter: Fighter, side: number) => {
      const { hpBar, hpText, guard, current, shark, pieceEls, crossEls } = sides[side]
      hpBar.style.width = `${(fighter.hp / fighter.maxHp) * 100}%`
      hpText.textContent = `${fighter.hp} / ${fighter.maxHp}`
      guard.textContent = fighter.guard > 0 ? `ガード ${fighter.guard}/${MAX_GUARD}` : 'ガード切れ'
      guard.classList.toggle('broken', fighter.guard === 0)

      shark.style.setProperty('--x', String(fighter.x))
      shark.style.setProperty('--y', fighter.air > 0 ? '1' : '0')
      shark.style.setProperty('--dir', String(fighter.facing))
      shark.classList.toggle('stunned', fighter.stun > 0)
      shark.classList.toggle('dodging', fighter.isDodging)
      shark.classList.toggle('armored', fighter.armor > 0)
      shark.classList.toggle('parrying', fighter.parry !== null || fighter.reflectStep !== null)
      shark.classList.toggle('charged', fighter.isCharged)
      shark.classList.toggle('guarding', fighter.isGuarding && fighter.guard > 0)

      // 実行中の名辞と文字を光らせる
      sides[side].lit.forEach((el) => el.classList.remove('running', 'lit'))
      const lit: HTMLElement[] = []
      for (const { step, letter } of fighter.executed) {
        const { piece } = fighter.program[step]
        const pieceEl = pieceEls.get(piece.uid)
        const cell = pieceEl?.querySelector<HTMLElement>(`[data-index="${letter}"]`)
        if (!pieceEl || !cell) continue
        pieceEl.classList.add('running')
        cell.classList.add('lit')
        lit.push(pieceEl, cell)
        const x = piece.x + Number(cell.style.getPropertyValue('--x'))
        const y = piece.y + Number(cell.style.getPropertyValue('--y'))
        const cross = crossEls.get(`${x},${y}`)
        if (!cross) continue
        cross.classList.add('lit')
        lit.push(cross)
      }
      sides[side].lit = lit

      const latest = fighter.executed.at(-1)
      if (fighter.stun > 0) current.textContent = 'のけぞり中'
      else if (latest) {
        const { word } = fighter.program[latest.step]
        current.textContent = `${word.letters} ${word.meaning}`
      }
    }

    const draw = () => {
      battle.fighters.forEach(drawFighter)
      field.style.setProperty('--squeezed', String(battle.squeezed))
      boxLayer.replaceChildren(
        ...battle.boxes.map(({ kind, x, y }) => h('span', { class: kind, style: `--x:${x};--y:${y}` })),
      )
      const alive = new Set(battle.waves.map(({ id }) => id))
      for (const [id, el] of waveEls) {
        if (alive.has(id)) continue
        el.remove()
        waveEls.delete(id)
      }
      for (const { id, x, dir, interval } of battle.waves) {
        let el = waveEls.get(id)
        if (!el) {
          el = h('div')
          waveEls.set(id, el)
          field.append(el)
        }
        el.className = interval === 0 ? 'wave mine' : interval > 1 ? 'wave orb' : 'wave'
        el.style.setProperty('--x', String(x))
        el.style.setProperty('--dir', String(dir))
      }
      clock.textContent = `残り ${TIME_LIMIT - battle.time}F`
    }

    const showPopup = (type: BattleEvent['type'], text: string, x: number) => {
      const popup = h('span', { class: `popup ${type}` }, text)
      popup.style.setProperty('--x', String(x))
      popup.addEventListener('animationend', () => popup.remove())
      field.append(popup)
    }

    const animate = (event: BattleEvent) => {
      if (event.type === 'miss' || event.type === 'interrupt') return
      if (event.type === 'squeeze') {
        showPopup('squeeze', '壁が迫る！', (FIELD_WIDTH - 1) / 2)
        if (!reducedMotion.matches) {
          const shake = ['0', '-0.25rem', '0.25rem', '-0.25rem', '0.25rem', '0']
          field.animate({ translate: shake }, SQUEEZE_HOLD_MS / speed)
        }
        return
      }
      const { shark, current } = sides[event.side]
      if (event.type === 'condition') {
        current.classList.toggle('ng', !event.ok)
        current.append(event.ok ? '：はい' : '：いいえ → 次を飛ばす')
        return
      }
      current.classList.remove('ng')
      const { facing } = battle.fighters[event.side]
      if (event.type === 'attack') {
        if (reducedMotion.matches) return
        shark.firstElementChild!.animate([{ translate: `${facing * 28}%` }, { translate: '0' }], 220 / speed)
        return
      }
      const text = getEventText(event)
      if (!text) return
      showPopup(event.type, text, battle.fighters[event.side].x)
    }

    const advance = () => {
      if (battle.result) return []
      const events = battle.step()
      draw()
      events.forEach(animate)
      return events
    }

    const tick = (now: number) => {
      // 別タブから戻ったときに一気に進まないよう, 1 回の描画で進む時間に上限を付ける
      if (!isPaused) elapsed += Math.min(FRAME_MS, now - (last ?? now)) * speed
      last = now
      while (elapsed >= FRAME_MS && !battle.result) {
        elapsed -= FRAME_MS
        if (advance().some(({ type }) => type === 'squeeze')) elapsed -= SQUEEZE_HOLD_MS
      }
      if (!battle.result) return requestAnimationFrame(tick)

      draw()
      if (battle.result !== 'win') sides[0].shark.classList.add('down')
      if (battle.result !== 'lose') sides[1].shark.classList.add('down')
      for (const button of [speedButton, pauseButton, stepButton, skipButton]) button.disabled = true
      setTimeout(() => resolve(), reducedMotion.matches ? 0 : 900)
    }

    field.style.setProperty('--frame', `${FRAME_MS}ms`)
    root.replaceChildren(
      h(
        'div',
        { class: 'battle' },
        h('header', {}, h('h1', {}, `ラウンド ${round}`), clock, debugButton),
        h('div', { class: 'pair' }, ...sides.map(({ status }) => status)),
        field,
        h('div', { class: 'controls' }, speedButton, pauseButton, stepButton, skipButton),
        h('div', { class: 'pair' }, ...sides.map(({ brain }) => brain)),
      ),
    )
    draw()
    requestAnimationFrame(tick)
  })
}
