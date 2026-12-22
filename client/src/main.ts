import { Battle } from '../../game/battle'
import { pickLocalOpponent } from '../../game/opponent'
import { pick } from '../../game/rng'
import {
  COINS_PER_ROUND,
  MAX_LIVES,
  WINS_TO_CLEAR,
  applyResult,
  createRun,
  getRunStatus,
} from '../../game/run'
import { loadGhosts, loadRun, saveGhost, saveRun } from './storage'
import { fetchOpponentBoard } from './api'
import { playBattle } from './ui/battle-view'
import { h, openDialog } from './ui/dom'
import { showPrep } from './ui/prep'

const root = document.getElementById('app')!
const ENEMY_IMAGES = ['images/shark_b.webp', 'images/shark_c.webp']
const RESULT_TITLE = { win: '勝ち！', lose: '負け…', draw: '引き分け' }

const savedRun = loadRun()
let run = savedRun ?? createRun(Math.random)
let closePrep: (() => void) | null = null

function startPrep() {
  closePrep?.()
  closePrep = showPrep(root, run, { onBattle: startBattle, onHelp: showHelp, onRestart: confirmRestart })
}

function restart() {
  run = createRun(Math.random)
  saveRun(run)
  startPrep()
}

async function startBattle() {
  closePrep?.()
  closePrep = null
  root.replaceChildren(h('p', { class: 'loading' }, '対戦相手を探しています…'))
  const { round } = run
  const board = structuredClone(run.board)
  const onlineBoard = await fetchOpponentBoard(run.id, round, board)
  const opponent = onlineBoard
    ? { name: 'だれかのサメ', board: onlineBoard }
    : pickLocalOpponent(round, run.id, loadGhosts(), Math.random)

  // 途中で再読み込みして負けをなかったことにできないよう, 再生前に結果を確定させる
  const result = new Battle(board, opponent.board, round).finish()
  applyResult(run, result, Math.random)
  const status = getRunStatus(run)
  saveGhost({ runId: run.id, round, board })
  saveRun(status === 'playing' ? run : null)

  await playBattle(root, { round, board, opponent, enemyImage: pick(ENEMY_IMAGES, Math.random) })

  const score = `${run.wins} 勝、残りライフ ${run.lives}`
  if (status === 'playing') {
    await openDialog(
      RESULT_TITLE[result],
      [h('p', {}, `${score}。${COINS_PER_ROUND} コインを受け取りました。`)],
      ['次へ'],
    )
    startPrep()
    return
  }
  const title = status === 'clear' ? '海の覇者！' : 'ゲームオーバー'
  await openDialog(title, [h('p', {}, `ラウンド ${round} で終了。${score}。`)], ['もう一度'])
  restart()
}

async function confirmRestart() {
  const answer = await openDialog(
    '最初からやり直しますか？',
    [h('p', {}, '今の盤面とコインは失われます。')],
    ['やめる', 'やり直す'],
  )
  if (answer === 1) restart()
}

function showHelp() {
  const items = [
    '毎ラウンド、コインで単語を買い、6×6 の盤面に並べます。',
    '同じ文字のマスは 1 か所だけ重ねられます。重ねた単語は両方とも、効果が 30% 上がります。',
    '戦闘は自動です。盤面の単語が一定時間ごとに発動します。',
    `${WINS_TO_CLEAR} 勝でクリア、${MAX_LIVES} 敗でゲームオーバーです。`,
    '回転は「回す」ボタンか R キー。ドラッグ中は右クリックでも回せます。',
  ]
  return openDialog('遊び方', [h('ul', {}, ...items.map((text) => h('li', {}, text)))], ['はじめる'])
}

startPrep()
if (!savedRun) showHelp()
