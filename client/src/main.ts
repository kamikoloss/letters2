import { analyzeBattle, getHints } from '../../game/analysis'
import { MAX_GUARD, SQUEEZE_START, TIME_LIMIT } from '../../game/battle'
import { createBot } from '../../game/opponent'
import { pick } from '../../game/rng'
import {
  COINS_PER_ROUND,
  MAX_LIVES,
  WINS_TO_CLEAR,
  applyResult,
  createRun,
  getRunStatus,
} from '../../game/run'
import { loadRun, saveRun } from './storage'
import { fetchHistory, fetchOpponentBoard } from './api'
import { playBattle } from './ui/battle-view'
import { h, openDialog } from './ui/dom'
import { showHistory } from './ui/history'
import { createCoins, createLives, createWins } from './ui/icons'
import { createFrameMeter } from './ui/piece'
import { showPrep } from './ui/prep'
import { createReport } from './ui/report'

const root = document.getElementById('app')!
const ENEMY_IMAGES = ['images/shark_b.webp', 'images/shark_c.webp']
const RESULT_TITLE = { win: '勝ち！', lose: '負け…', draw: '引き分け' }

const savedRun = loadRun()
let run = savedRun ?? createRun(Math.random)
let closePrep: (() => void) | null = null
/** 直前の戦闘から分かった, 次に試すこと */
let hints: string[] = []

function startPrep() {
  closePrep?.()
  closePrep = showPrep(root, run, hints, {
    onBattle: startBattle,
    onHelp: showHelp,
    onRestart: confirmRestart,
  })
}

function restart() {
  run = createRun(Math.random)
  hints = []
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
  const opponent = onlineBoard ? { name: 'だれかのサメ', board: onlineBoard } : createBot(round, Math.random)

  // 途中で再読み込みして負けをなかったことにできないよう, 再生前に結果を確定させる
  const analysis = analyzeBattle(board, opponent.board)
  const { result, isKo } = analysis
  const reason = isKo ? 'KO' : '時間切れの判定'
  hints = getHints(analysis)
  applyResult(run, result, Math.random)
  const status = getRunStatus(run)
  saveRun(status === 'playing' ? run : null)

  await playBattle(root, { round, board, opponent, enemyImage: pick(ENEMY_IMAGES, Math.random) })

  const score = h(
    'div',
    { class: 'score' },
    createWins(run, result),
    createLives(run, result),
    status === 'playing' && createCoins(COINS_PER_ROUND, '+'),
  )
  if (status === 'playing') {
    await openDialog(
      RESULT_TITLE[result],
      [score, h('p', {}, `${reason}。`), ...createReport(analysis)],
      ['次へ'],
    )
    startPrep()
    return
  }
  const title = status === 'clear' ? '海の覇者！' : 'ゲームオーバー'
  await openDialog(
    title,
    [score, h('p', {}, `${reason}。ラウンド ${round} で終了。`), ...createReport(analysis)],
    ['もう一度'],
  )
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
    '名辞を買って盤面に並べると、それがサメの行動プログラムになります。',
    '1 文字目の位置が上の段から、左から順に実行します。1 文字が 1 フレームです。',
    '名辞は 8 種類の文字だけでできています。同じ文字は 1 か所だけ重ねられます。重ねた文字は 1 回で済むので、動きが早くつながります。',
    h(
      'span',
      {},
      '名辞を選ぶと、1 文字ごとの動きが出ます。実線の枠は動く前の準備、塗りつぶしは効果が出るところ、点線の枠は動いた後の隙です。薄い文字は、重ねて省略されるところです。',
      createFrameMeter('jab'),
    ),
    '名辞の色は種類です。赤は攻撃、緑は移動、青は防御、茶は補助、紫は条件です。',
    '条件が外れると、次の名辞を飛ばします。',
    '攻撃はガードや受け止めに弱く、ガードや受け止めは投げに弱く、投げは出の早い攻撃やジャンプに弱いです。',
    `攻撃を受けると動作が中断します。ガードは ${MAX_GUARD} 回防ぐと切れて、しばらく使えません。`,
    '同じ攻撃を続けて出すと、威力が半分になります。',
    `${SQUEEZE_START} フレームの間どちらの体力も減らないと、両側の壁が迫ってきます。壁に押されても、動作は止まりません。`,
    `体力を 0 にすれば勝ち。${TIME_LIMIT} フレームで決着しなければ、残り体力の割合で判定します。`,
    `勝つと星が 1 つ埋まり、${WINS_TO_CLEAR} つでクリア。負けるとハートが 1 つ減り、${MAX_LIVES} つ失うとゲームオーバーです。`,
    '盤面の外周 1 マスには、名辞を仮置きできます。残っている間は「たたかう」を押せません。',
    '「回す」ボタンか R キーで回せます。',
  ]
  return openDialog('遊び方', [h('ul', {}, ...items.map((item) => h('li', {}, item)))], ['はじめる'])
}

if (new URLSearchParams(location.search).has('history')) {
  showHistory(root, savedRun?.id, fetchHistory)
} else {
  startPrep()
  if (!savedRun) showHelp()
}
