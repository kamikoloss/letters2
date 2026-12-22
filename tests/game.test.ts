import { describe, expect, it } from 'vitest'
import { Battle, getMaxHp } from '../game/battle'
import { checkPlacement, getCells, getEffects, isValidBoard, type PlacedPiece } from '../game/board'
import { createBotBoard, pickLocalOpponent } from '../game/opponent'
import { createRng } from '../game/rng'
import { applyResult, buy, createRun, getRunStatus, move, reroll, sell } from '../game/run'
import { WORDS } from '../game/words'

const put = (uid: number, wordId: string, x: number, y: number, rot = 0): PlacedPiece => ({
  uid,
  wordId,
  x,
  y,
  rot,
})

describe('単語', () => {
  it.each(WORDS.map((w) => [w.letters, w]))('%s は一筆書きの形をしている', (_, word) => {
    expect(word.cells).toHaveLength(word.letters.length)
    expect(new Set(word.cells.map(String)).size).toBe(word.letters.length)
    for (let i = 1; i < word.cells.length; i++) {
      const [a, b] = [word.cells[i - 1], word.cells[i]]
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBe(1)
    }
  })
})

describe('配置', () => {
  it('回転は左上に詰め, 4 回で元に戻る', () => {
    expect(getCells({ wordId: 'fin', rot: 1 })).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ])
    expect(getCells({ wordId: 'reef', rot: 4 })).toEqual(getCells({ wordId: 'reef', rot: 0 }))
  })
  it('はみ出すと置けない', () => {
    expect(checkPlacement([], put(1, 'fin', 3, 0)).ok).toBe(true)
    expect(checkPlacement([], put(1, 'fin', 4, 0)).ok).toBe(false)
    expect(checkPlacement([], put(1, 'fin', -1, 0)).ok).toBe(false)
  })
  it('同じ文字なら交差でき, 違う文字なら置けない', () => {
    const board = [put(1, 'bite', 0, 1)] // B I T E
    // 縦の FIN の I を BITE の I に重ねる
    expect(checkPlacement(board, put(2, 'fin', 1, 0, 1))).toMatchObject({ ok: true, crosses: [1] })
    expect(checkPlacement(board, put(2, 'fin', 2, 0, 1)).ok).toBe(false)
  })
  it('同じ組で 2 マス以上は重ねられない', () => {
    expect(checkPlacement([put(1, 'fin', 0, 0)], put(2, 'fin', 0, 0)).ok).toBe(false)
  })
  it('1 マスに 3 単語は重ねられない', () => {
    const board = [put(1, 'bite', 0, 1), put(2, 'fin', 1, 0, 1)]
    expect(checkPlacement(board, put(3, 'fin', 0, 1)).ok).toBe(false)
  })
  it('交差すると効果が上がる', () => {
    expect(getEffects('fin', 0)[0].amount).toBe(40)
    expect(getEffects('fin', 2)[0].amount).toBe(64)
  })
})

describe('戦闘', () => {
  it('クールダウンごとに攻撃し, ガードが先に減る', () => {
    const battle = new Battle([put(1, 'fin', 0, 0)], [], 1)
    battle.fighters[1].guard = 50
    for (let i = 0; i < 20; i++) battle.step()
    expect(battle.fighters[1]).toMatchObject({ guard: 10, hp: getMaxHp(1) })
    for (let i = 0; i < 20; i++) battle.step()
    expect(battle.fighters[1]).toMatchObject({ guard: 0, hp: getMaxHp(1) - 30 })
  })
  it('charge は交差している単語だけを早める', () => {
    const echo = put(1, 'echo', 0, 1) // E は [2, 1]
    const net = put(2, 'net', 2, 0, 2) // E は [2, 1]
    expect(checkPlacement([echo], net)).toMatchObject({ ok: true, crosses: [1] })
    const battle = new Battle([echo, net, put(3, 'fin', 3, 5)], [], 1)
    for (let i = 0; i < 30; i++) battle.step()
    const timer = (uid: number) => battle.fighters[0].units.find((u) => u.piece.uid === uid)!.timer
    expect(timer(2)).toBe(30 - 26 + 18) // 交差ボーナスで 1.4 秒 → 1.8 秒
    expect(timer(3)).toBe(10)
  })
  it('同じ盤面同士は引き分け, 左右を入れ替えると結果も逆になる', () => {
    const rng = createRng(1)
    const flip = { win: 'lose', lose: 'win', draw: 'draw' } as const
    for (let i = 0; i < 50; i++) {
      const a = createBotBoard(1 + (i % 7), rng)
      const b = createBotBoard(1 + (i % 7), rng)
      expect(new Battle(a, a, 3).finish()).toBe('draw')
      expect(new Battle(a, b, 3).finish()).toBe(flip[new Battle(b, a, 3).finish()])
    }
  })
})

describe('進行', () => {
  it('買う, 動かす, 売る', () => {
    const run = createRun(createRng(1))
    run.shop = ['bite', 'fin', 'letters', null, 'fin']
    expect(buy(run, 0, { x: 0, y: 1, rot: 0 })).toBe(true)
    expect(buy(run, 1, 'bench')).toBe(true)
    expect(run.coins).toBe(5)
    expect(buy(run, 2, 'bench')).toBe(false) // コイン不足
    expect(buy(run, 3, 'bench')).toBe(false) // 売り切れ
    expect(move(run, 2, { x: 2, y: 0, rot: 1 })).toBe(false) // 文字が違う
    expect(run.bench).toHaveLength(1)
    expect(move(run, 2, { x: 1, y: 0, rot: 1 })).toBe(true)
    expect([run.bench.length, run.board.length]).toEqual([0, 2])
    expect(sell(run, 1)).toBe(true)
    expect(run.coins).toBe(6)
    expect(reroll(run, createRng(2))).toBe(true)
    expect(run.coins).toBe(5)
  })
  it('勝敗でクリアとゲームオーバーになる', () => {
    const rng = createRng(1)
    const a = createRun(rng)
    for (let i = 0; i < 7; i++) applyResult(a, 'win', rng)
    expect(getRunStatus(a)).toBe('clear')
    const b = createRun(rng)
    applyResult(b, 'draw', rng)
    expect(b).toMatchObject({ round: 2, wins: 0, lives: 4, coins: 20 })
    for (let i = 0; i < 4; i++) applyResult(b, 'lose', rng)
    expect(getRunStatus(b)).toBe('over')
  })
})

describe('対戦相手', () => {
  it('ボットの盤面は常に正しい', () => {
    const rng = createRng(3)
    for (let round = 1; round <= 10; round++) {
      const board = createBotBoard(round, rng)
      expect(board.length).toBeGreaterThan(0)
      expect(isValidBoard(board)).toBe(true)
    }
  })
  it('進行中のプレイ自身のゴーストとは戦わない', () => {
    const rng = createRng(4)
    const ghost = { runId: 'me', round: 1, board: [put(1, 'fin', 0, 0)] }
    for (let i = 0; i < 20; i++)
      expect(pickLocalOpponent(1, 'me', [ghost], rng).name).not.toBe('過去のあなた')
  })
})
