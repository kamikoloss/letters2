import { checkPlacement, getCells, isOnBoard, type Piece } from '../../../game/board'
import { buildProgram, countFrames, getMaxHp } from '../../../game/program'
import {
  BENCH_SIZE,
  REROLL_COST,
  buy,
  canBattle,
  canBench,
  canBuy,
  findPiece,
  getSellPrice,
  move,
  reroll,
  sell,
  type Destination,
  type Run,
} from '../../../game/run'
import { saveRun } from '../storage'
import { getLabel, getWord } from '../../../game/words'
import { h } from './dom'
import { isDragging, makeDraggable, makeTappable, type Drop } from './drag'
import { createCoins, createLives, createWins } from './icons'
import { createBoardEl, createFrameMeter, createPieceEl } from './piece'

interface PrepHandlers {
  onBattle: () => void
  onHelp: () => void
  onRestart: () => void
}

type Selection = { type: 'shop'; index: number } | { type: 'piece'; uid: number } | null

/** 手持ちの枠の data-zone から, 枠の番号を取り出す */
const toSlot = (zone: string | null) => (zone?.startsWith('bench:') ? Number(zone.slice(6)) : null)

/** 準備画面 (買い物と配置) を表示し, 後片付け用の関数を返す */
export function showPrep(
  root: HTMLElement,
  run: Run,
  /** 直前の戦闘から分かった, 次に試すこと */
  hints: readonly string[],
  { onBattle, onHelp, onRestart }: PrepHandlers,
): () => void {
  let selected: Selection = null
  let message = ''
  let boardEl: HTMLElement

  /** 操作の結果を保存して描き直す */
  const commit = (ok: boolean, failMessage = '') => {
    message = ok ? '' : failMessage
    if (ok) saveRun(run)
    render()
  }

  /** 外周に仮置きした名辞を除いた, 実際に動く盤面 */
  const getActive = () => run.board.filter(isOnBoard)

  const isSelected = (uid: number) => selected?.type === 'piece' && selected.uid === uid

  const getPlaced = (uid: number) => run.board.find((p) => p.uid === uid)

  const toDestination = (drop: Drop): Destination | null => {
    if (drop.type === 'board') return drop
    const slot = toSlot(drop.zone)
    return slot === null ? null : { slot }
  }

  const canDropZone = (zone: string, uid: number) => {
    const slot = toSlot(zone)
    return slot === null || canBench(run, uid, slot)
  }

  const rotateSelected = () => {
    if (selected?.type !== 'piece') return
    const { uid } = selected
    const piece = getPlaced(uid)
    if (!piece) {
      const benched = findPiece(run, uid)
      if (!benched) return
      benched.rot = (benched.rot + 1) % 4
      return commit(true)
    }
    // 1 文字目の位置を保って回し, だめなら周囲にずらして置ける向きを探す
    const [ax, ay] = getCells(piece)[0]
    for (let i = 1; i < 4; i++) {
      const rot = (piece.rot + i) % 4
      const [bx, by] = getCells({ ...piece, rot })[0]
      const spots = [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
        .map(([dx, dy]) => ({ ...piece, x: piece.x + ax - bx + dx, y: piece.y + ay - by + dy, rot }))
        .filter((to) => checkPlacement(run.board, to).ok)
      // 外周よりも, 盤面に収まる場所を優先する
      const to = spots.find(isOnBoard) ?? spots[0]
      if (to) return commit(move(run, piece.uid, to))
    }
    commit(false, 'ここでは回せません')
  }

  const buyToBench = (index: number) => {
    const uid = run.nextUid
    const ok = buy(run, index, 'bench')
    if (ok) selected = { type: 'piece', uid }
    commit(ok, '手持ちがいっぱいです')
  }

  const sellPiece = (uid: number) => {
    selected = null
    commit(sell(run, uid))
  }

  const dropFail = (drop: Drop) => {
    if (drop.type === 'board') return 'そこには置けません'
    return toSlot(drop.zone) === null ? '' : 'その枠は埋まっています'
  }

  const shopCard = (wordId: string | null, index: number) => {
    if (!wordId) return h('div', { class: 'card sold' }, '売切')
    const isChosen = selected?.type === 'shop' && selected.index === index
    const word = getWord(wordId)
    const card = h(
      'button',
      {
        type: 'button',
        class: `card ${isChosen ? 'selected' : ''} ${canBuy(run, index) ? '' : 'poor'}`,
        'aria-label': `${getLabel(word)} ${word.price} コイン`,
      },
      h('span', { class: 'fit' }, createPieceEl({ wordId, rot: 0 })),
      h('span', { class: 'price' }, createCoins(word.price)),
    )
    makeDraggable(card, {
      piece: { uid: -1, wordId, rot: 0 },
      disabled: !canBuy(run, index),
      getBoardEl: () => boardEl,
      getBoard: () => run.board,
      canDropZone: (zone) => canDropZone(zone, -1),
      onTap: () => {
        selected = { type: 'shop', index }
        commit(false)
      },
      onDrop: (drop) => {
        const uid = run.nextUid
        const to = toDestination(drop)
        const ok = to !== null && buy(run, index, to)
        if (ok) selected = { type: 'piece', uid }
        commit(ok, dropFail(drop))
      },
    })
    return card
  }

  const rerollButton = () => {
    const el = h(
      'button',
      { type: 'button', disabled: run.coins < REROLL_COST },
      '入れ替え ',
      createCoins(REROLL_COST),
    )
    makeTappable(el, () => {
      if (selected?.type === 'shop') selected = null
      commit(reroll(run, Math.random))
    })
    return el
  }

  const attachOwned = (el: HTMLElement, piece: Piece) => {
    makeDraggable(el, {
      piece,
      getBoardEl: () => boardEl,
      getBoard: () => run.board,
      canDropZone: (zone) => canDropZone(zone, piece.uid),
      onStart: () => {
        root
          .querySelector('.sell')!
          .replaceChildren('ここで売る ', createCoins(getSellPrice(piece.wordId), '+'))
        document.body.classList.add('can-sell')
      },
      onTap: () => {
        selected = { type: 'piece', uid: piece.uid }
        commit(false)
      },
      onDrop: (drop) => {
        document.body.classList.remove('can-sell')
        if (drop.type === 'zone' && drop.zone === 'sell') return sellPiece(piece.uid)
        selected = { type: 'piece', uid: piece.uid }
        const to = toDestination(drop)
        commit(to !== null && move(run, piece.uid, to), dropFail(drop))
      },
    })
    return el
  }

  const infoPanel = () => {
    if (selected?.type === 'shop' && !run.shop[selected.index]) selected = null
    if (!selected) {
      return h(
        'div',
        { class: 'info' },
        hints.length > 0
          ? h(
              'div',
              { class: 'hint' },
              h('strong', {}, '次に試すこと'),
              h('ul', {}, ...hints.map((text) => h('li', {}, text))),
            )
          : h(
              'p',
              { class: 'hint' },
              '名辞を盤面へドラッグ。番号の順に、1 文字 1 フレームで実行されます。同じ文字を重ねると、その分だけ早くつながります。',
            ),
      )
    }
    const shopIndex = selected.type === 'shop' ? selected.index : -1
    const piece = selected.type === 'piece' ? findPiece(run, selected.uid) : undefined
    const wordId = piece?.wordId ?? run.shop[shopIndex]
    if (!wordId) return h('div', { class: 'info' })
    const placed = piece && getPlaced(piece.uid)
    const program = buildProgram(getActive())
    const order = program.findIndex((step) => step.piece.uid === placed?.uid)
    const word = getWord(wordId)
    const button = (label: string, onclick: () => void, disabled = false, coins?: HTMLElement) =>
      h('button', { type: 'button', onclick, disabled }, label, coins ?? null)
    return h(
      'div',
      { class: 'info' },
      h(
        'p',
        { class: 'name' },
        h('strong', {}, word.letters),
        ` ${word.meaning}`,
        order >= 0 && h('em', {}, `${order + 1} 番目`),
        placed !== undefined && order < 0 && h('em', {}, '仮置き'),
      ),
      h('p', {}, word.description),
      createFrameMeter(wordId, program[order]?.frames),
      h(
        'div',
        { class: 'buttons' },
        ...(piece
          ? [
              button('回す', rotateSelected),
              placed !== undefined &&
                button('しまう', () => commit(move(run, piece.uid, 'bench'), '手持ちがいっぱいです')),
              button('売る ', () => sellPiece(piece.uid), false, createCoins(getSellPrice(wordId), '+')),
            ]
          : [button('買う ', () => buyToBench(shopIndex), !canBuy(run, shopIndex), createCoins(word.price))]),
      ),
    )
  }

  const render = () => {
    boardEl = createBoardEl(run.board, (piece) => ({
      class: isSelected(piece.uid) ? 'selected' : '',
      role: 'button',
      'aria-label': getLabel(getWord(piece.wordId)),
    }))
    for (const piece of run.board)
      attachOwned(boardEl.querySelector<HTMLElement>(`[data-uid="${piece.uid}"]`)!, piece)

    const bench = Array.from({ length: BENCH_SIZE }, (_, i) => {
      const piece = run.bench.find((p) => p.slot === i)
      const zone = `bench:${i}`
      if (!piece) return h('div', { class: 'slot empty', 'data-zone': zone })
      const el = h(
        'button',
        {
          type: 'button',
          class: `slot ${isSelected(piece.uid) ? 'selected' : ''}`,
          'data-zone': zone,
          'aria-label': getLabel(getWord(piece.wordId)),
        },
        h('span', { class: 'fit' }, createPieceEl(piece)),
      )
      return attachOwned(el, piece)
    })

    const active = getActive()
    const isStaging = active.length < run.board.length
    const warning = message || (isStaging ? '外周を空けると、たたかえます' : '')
    const summary = `1 周 ${countFrames(buildProgram(active))}F　体力 ${getMaxHp(active)}`

    root.replaceChildren(
      h(
        'div',
        { class: 'prep' },
        h(
          'header',
          {},
          h('h1', {}, 'LETTERS 2'),
          h('button', { type: 'button', onclick: onHelp }, '遊び方'),
          h('button', { type: 'button', onclick: onRestart }, '最初から'),
        ),
        h(
          'div',
          { class: 'stats' },
          h('p', {}, h('small', {}, 'ラウンド'), String(run.round)),
          h('p', {}, createWins(run)),
          h('p', {}, createLives(run)),
          h('p', { class: 'wallet' }, createCoins(run.coins)),
        ),
        h(
          'section',
          { class: 'main' },
          boardEl,
          h('p', { class: warning ? 'message error' : 'message', role: 'status' }, warning || summary),
        ),
        h(
          'section',
          { class: 'side' },
          infoPanel(),
          h('h2', {}, '手持ち'),
          h('div', { class: 'bench' }, ...bench),
          h('div', { class: 'shop-head' }, h('h2', {}, 'ショップ'), rerollButton()),
          h('div', { class: 'shop' }, ...run.shop.map(shopCard)),
          h(
            'div',
            { class: 'actions' },
            h(
              'button',
              { type: 'button', class: 'primary fight', disabled: !canBattle(run), onclick: onBattle },
              'たたかう',
            ),
            h('div', { class: 'sell', 'data-zone': 'sell' }),
          ),
        ),
      ),
    )
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !isDragging()) rotateSelected()
  }
  window.addEventListener('keydown', onKey)
  render()
  return () => window.removeEventListener('keydown', onKey)
}
