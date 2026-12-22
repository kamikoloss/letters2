import type { Play } from '../../../server/src/index'
import { h } from './dom'

const formatTime = (time: number) =>
  new Date(time).toLocaleString('ja-JP', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

function createTable(plays: readonly Play[], currentRunId: string | undefined): HTMLElement {
  return h(
    'table',
    {},
    h('thead', {}, h('tr', {}, ...['最後', '最初', 'ラウンド', 'プレイ'].map((text) => h('th', {}, text)))),
    h(
      'tbody',
      {},
      ...plays.map(({ runId, round, startedAt, lastAt }) =>
        h(
          'tr',
          {},
          h('td', {}, formatTime(lastAt)),
          h('td', {}, formatTime(startedAt)),
          h('td', {}, String(round)),
          h('td', {}, runId, runId === currentRunId && h('em', {}, '自分')),
        ),
      ),
    ),
  )
}

/** 履歴画面 (デバッグ用) を表示する. ボタンを押すまで通信しない */
export function showHistory(
  root: HTMLElement,
  /** この端末で進行中のプレイ */
  currentRunId: string | undefined,
  fetchHistory: () => Promise<Play[]>,
): void {
  const status = h('p', { role: 'status' }, '30 日以内に遊ばれた履歴を出します。')
  const list = h('div', { class: 'list' })

  const load = async () => {
    button.disabled = true
    status.textContent = '読み込んでいます…'
    try {
      const plays = await fetchHistory()
      status.textContent = plays.length > 0 ? `${plays.length} プレイ` : 'まだだれも遊んでいません。'
      list.replaceChildren(...(plays.length > 0 ? [createTable(plays, currentRunId)] : []))
    } catch {
      status.textContent = '読み込めませんでした。'
    }
    button.disabled = false
  }
  const button = h('button', { type: 'button', class: 'primary', onclick: load }, '読み込む')

  root.replaceChildren(
    h(
      'div',
      { class: 'history' },
      h('header', {}, h('h1', {}, '履歴'), h('a', { href: '/' }, 'ゲームへ'), button),
      status,
      list,
    ),
  )
}
