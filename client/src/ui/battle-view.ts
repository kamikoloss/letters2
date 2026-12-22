import {
  Battle,
  FATIGUE_START,
  STEPS_PER_SECOND,
  type AmountEvent,
  type BattleEvent,
} from '../../../game/battle'
import type { PlacedPiece } from '../../../game/board'
import type { Opponent } from '../../../game/opponent'
import { h } from './dom'
import { createBoardEl } from './piece'

const SPEEDS = [1, 2, 4]
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

const POPUP_TEXT: Record<AmountEvent['type'], (n: number) => string> = {
  damage: (n) => `-${n}`,
  poison: (n) => `毒 -${n}`,
  fatigue: (n) => `疲労 -${n}`,
  heal: (n) => `+${n}`,
  guard: (n) => `盾 +${n}`,
}

interface BattleOptions {
  round: number
  board: PlacedPiece[]
  opponent: Opponent
  enemyImage: string
}

/**
 * 戦闘を再生する. 終わったら解決する Promise を返す
 */
export function playBattle(
  root: HTMLElement,
  { round, board, opponent, enemyImage }: BattleOptions,
): Promise<void> {
  return new Promise((resolve) => {
    const battle = new Battle(board, opponent.board, round)
    let speed = SPEEDS[0]
    let elapsed = 0
    let last: number | null = null

    const sides = [
      { name: 'あなた', image: 'images/shark_a.webp', board },
      { name: opponent.name, image: enemyImage, board: opponent.board },
    ].map(({ name, image, board: pieces }, side) => {
      const boardEl = createBoardEl(pieces)
      const parts = {
        hpBar: h('i', { class: 'hp' }),
        hpText: h('span', { class: 'hp-text' }),
        status: h('p', { class: 'status' }),
        shark: h('img', { class: 'shark', src: image, alt: '' }),
        popups: h('div', { class: 'popups' }),
        pieceEls: new Map(
          [...boardEl.querySelectorAll<HTMLElement>('.piece')].map((el) => [Number(el.dataset.uid), el]),
        ),
      }
      const el = h(
        'section',
        { class: side === 0 ? 'fighter you' : 'fighter enemy' },
        h('h2', {}, name),
        h('div', { class: 'bar' }, parts.hpBar, parts.hpText),
        parts.status,
        h('div', { class: 'stage' }, parts.shark, parts.popups),
        boardEl,
      )
      return { ...parts, el }
    })

    const clock = h('p', { class: 'clock' })
    const speedButton = h(
      'button',
      {
        type: 'button',
        onclick: () => {
          speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
          speedButton.textContent = `速さ ×${speed}`
        },
      },
      `速さ ×${speed}`,
    )
    const skipButton = h('button', { type: 'button', onclick: () => battle.finish() }, 'スキップ')

    const draw = () => {
      battle.fighters.forEach((fighter, side) => {
        const { hpBar, hpText, status, pieceEls } = sides[side]
        hpBar.style.width = `${(fighter.hp / fighter.maxHp) * 100}%`
        hpText.textContent = `${fighter.hp} / ${fighter.maxHp}`
        status.textContent = [
          fighter.guard > 0 && `ガード ${fighter.guard}`,
          fighter.poison > 0 && `毒 ${fighter.poison}/秒`,
        ]
          .filter(Boolean)
          .join('　')
        for (const { piece, timer, cooldown } of fighter.units) {
          pieceEls.get(piece.uid)?.style.setProperty('--charge', String(Math.min(1, timer / cooldown)))
        }
      })
      const time = battle.time / STEPS_PER_SECOND
      clock.textContent = time > FATIGUE_START ? `${time.toFixed(1)} 秒 疲労中` : `${time.toFixed(1)} 秒`
    }

    const popup = ({ side, type, amount }: AmountEvent) => {
      const el = h('span', { class: `popup ${type}` }, POPUP_TEXT[type](amount))
      el.style.left = `${15 + Math.random() * 50}%`
      el.addEventListener('animationend', () => el.remove())
      sides[side].popups.append(el)
    }

    const animate = (event: BattleEvent) => {
      if (event.type === 'fire') {
        if (reducedMotion.matches) return
        sides[event.side].pieceEls.get(event.uid)?.animate(
          [
            { filter: 'brightness(1.6)', scale: 1.08 },
            { filter: 'none', scale: 1 },
          ],
          280,
        )
        return
      }
      popup(event)
      if (event.type === 'damage' && !reducedMotion.matches) {
        sides[event.side].shark.animate(
          [{ translate: '-6px' }, { translate: '6px' }, { translate: '0' }],
          160,
        )
      }
    }

    const tick = (now: number) => {
      // 別タブから戻ったときに一気に進まないよう, 1 フレームの時間に上限を付ける
      elapsed += Math.min(100, now - (last ?? now)) * speed
      last = now
      const stepMs = 1000 / STEPS_PER_SECOND
      while (elapsed >= stepMs && !battle.result) {
        elapsed -= stepMs
        battle.step().forEach(animate)
      }
      draw()
      if (!battle.result) return requestAnimationFrame(tick)
      if (battle.result === 'win') sides[1].el.classList.add('down')
      else if (battle.result === 'lose') sides[0].el.classList.add('down')
      else sides.forEach(({ el }) => el.classList.add('down'))
      skipButton.disabled = true
      setTimeout(() => resolve(), reducedMotion.matches ? 0 : 700)
    }

    root.replaceChildren(
      h(
        'div',
        { class: 'battle' },
        h('header', {}, h('h1', {}, `ラウンド ${round}`), clock, speedButton, skipButton),
        h('div', { class: 'fighters' }, ...sides.map(({ el }) => el)),
      ),
    )
    draw()
    requestAnimationFrame(tick)
  })
}
