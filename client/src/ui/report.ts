import { describeFails, type Analysis, type AttackStats, type Reason } from '../../../game/analysis'
import { h } from './dom'

const CAUSE_TITLE = { win: '勝因', lose: '敗因', draw: '勝ちきれなかった原因' }

/** 戦闘の結果の原因と, 攻撃ごとの内訳を表示する */
export function createReport({ result, damages, attacks, causes, issue }: Analysis): HTMLElement[] {
  const [you, enemy] = damages
  return [
    h('p', {}, `与えたダメージ ${you}、受けたダメージ ${enemy}`),
    createReasons(CAUSE_TITLE[result], causes),
    ...(issue ? [createReasons('次に直すなら', [issue])] : []),
    h(
      'details',
      { class: 'report' },
      h('summary', {}, '攻撃の内訳'),
      createTable('あなた', attacks[0]),
      createTable('相手', attacks[1]),
    ),
  ]
}

function createReasons(title: string, reasons: Reason[]): HTMLElement {
  const items = reasons.map(({ text, hint }) => h('li', {}, text, hint !== '' && h('small', {}, `→ ${hint}`)))
  return h('section', { class: 'report' }, h('h3', {}, title), h('ul', {}, ...items))
}

function createTable(name: string, attacks: AttackStats[]): HTMLElement {
  const rows = attacks.map((stats) =>
    h(
      'tr',
      {},
      h('td', {}, stats.word.letters, h('small', {}, stats.word.meaning)),
      h('td', { class: 'num' }, `${stats.hits}/${stats.tries}`),
      h('td', { class: 'num' }, String(stats.damage)),
      h('td', {}, describeFails(stats)),
    ),
  )
  const empty = h('tr', {}, h('td', { colspan: 4 }, '攻撃の名辞なし'))
  return h(
    'table',
    {},
    h(
      'tr',
      {},
      h('th', {}, name),
      h('th', { class: 'num' }, '命中'),
      h('th', { class: 'num' }, 'ダメージ'),
      h('th', {}, '通らなかった理由'),
    ),
    ...(rows.length > 0 ? rows : [empty]),
  )
}
