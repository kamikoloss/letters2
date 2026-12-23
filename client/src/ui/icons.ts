import { MAX_LIVES, WINS_TO_CLEAR, type Run } from '../../../game/run'
import type { BattleResult } from '../../../game/battle'
import { h } from './dom'

/** コインの枚数. sign は増減を示すときに付ける */
export function createCoins(amount: number, sign = ''): HTMLElement {
  return h(
    'span',
    { class: 'coins' },
    h('img', { src: 'images/icon_coin.svg', alt: 'コイン', draggable: 'false' }),
    `${sign}${amount}`,
  )
}

/** 勝つたびに埋まる星. result を渡すと, 今の戦闘で増えた分を目立たせる */
export function createWins({ wins }: Run, result?: BattleResult): HTMLElement {
  return createGauge('star', wins, WINS_TO_CLEAR, '勝利', result === 'win' ? wins - 1 : -1)
}

/** 負けるたびに減るハート. result を渡すと, 今の戦闘で減った分を目立たせる */
export function createLives({ lives }: Run, result?: BattleResult): HTMLElement {
  return createGauge('heart', lives, MAX_LIVES, 'ライフ', result === 'lose' ? lives : -1)
}

function createGauge(
  icon: 'star' | 'heart',
  value: number,
  max: number,
  label: string,
  changed: number,
): HTMLElement {
  return h(
    'span',
    { class: `gauge ${icon}`, role: 'img', 'aria-label': `${label} ${value}/${max}` },
    ...Array.from({ length: max }, (_, i) =>
      h('i', { class: `${i < value ? 'on' : ''} ${i === changed ? 'changed' : ''}` }),
    ),
  )
}
