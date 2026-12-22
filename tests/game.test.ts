import { describe, expect, it } from 'vitest'
import { Battle, FIELD_WIDTH, TIME_LIMIT, type Side } from '../game/battle'
import { checkPlacement, getCells, isValidBoard, type PlacedPiece } from '../game/board'
import { createBotBoard, createStrongBotBoard } from '../game/opponent'
import { buildProgram, countFrames, getMaxHp } from '../game/program'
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
    expect(getCells({ wordId: 'jab', rot: 1 })).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ])
    expect(getCells({ wordId: 'back', rot: 4 })).toEqual(getCells({ wordId: 'back', rot: 0 }))
  })
  it('はみ出すと置けない', () => {
    expect(checkPlacement([], put(1, 'jab', 3, 0)).ok).toBe(true)
    expect(checkPlacement([], put(1, 'jab', 4, 0)).ok).toBe(false)
    expect(checkPlacement([], put(1, 'jab', -1, 0)).ok).toBe(false)
  })
  it('同じ文字なら交差でき, 違う文字なら置けない', () => {
    const board = [put(1, 'read', 0, 1)] // R E A D
    // 縦の JAB の A を READ の A に重ねる
    expect(checkPlacement(board, put(2, 'jab', 2, 0, 1))).toMatchObject({ ok: true, crosses: [1] })
    expect(checkPlacement(board, put(2, 'jab', 1, 0, 1)).ok).toBe(false)
  })
  it('同じ組で 2 マス以上は重ねられない', () => {
    expect(checkPlacement([put(1, 'jab', 0, 0)], put(2, 'jab', 0, 0)).ok).toBe(false)
  })
  it('1 マスに 3 つは重ねられない', () => {
    const board = [put(1, 'read', 0, 1), put(2, 'jab', 2, 0, 1)]
    expect(checkPlacement(board, put(3, 'jab', 1, 1)).ok).toBe(false)
  })
})

describe('プログラム', () => {
  it('1 文字目の位置が 上の段から, 左から順に実行する', () => {
    const board = [put(1, 'jab', 3, 2), put(2, 'jab', 0, 2), put(3, 'go', 4, 0), put(4, 'go', 5, 4, 2)]
    expect(buildProgram([...board].slice(0, 3)).map(({ piece }) => piece.uid)).toEqual([3, 2, 1])
  })
  it('回転した名辞は, 回転後の 1 文字目で比べる', () => {
    // 180 度回した JAB は B A J の並びになり, J は右端
    const board = [put(1, 'jab', 0, 0, 2), put(2, 'go', 1, 1), put(3, 'go', 3, 0)]
    expect(buildProgram(board).map(({ piece }) => piece.uid)).toEqual([1, 3, 2])
  })
  it('重なった文字は後の名辞で 0 フレームになり, 体力には両方数える', () => {
    const board = [put(1, 'read', 0, 1), put(2, 'jab', 2, 0, 1)]
    const program = buildProgram(board)
    expect(program.map(({ word, frames }) => [word.letters, frames])).toEqual([
      ['JAB', [1, 1, 1]],
      ['READ', [1, 1, 0, 1]],
    ])
    expect(countFrames(program)).toBe(6)
    expect(getMaxHp(board)).toBe(200 + 15 * 7)
  })
})

describe('戦闘', () => {
  /** 1 つの名辞を 1 行ずつ, 書いた順に実行される盤面にする */
  const line = (...ids: string[]) => ids.map((id, i) => put(i + 1, id, 0, i * 2))
  const start = (you: string[], enemy: string[], x: [number, number] = [4, 5]) => {
    const battle = new Battle(line(...you), line(...enemy))
    battle.fighters[0].x = x[0]
    battle.fighters[1].x = x[1]
    return battle
  }
  const run = (battle: Battle, frames: number) => Array.from({ length: frames }, () => battle.step()).flat()
  const lost = (battle: Battle, side: Side) => battle.fighters[side].maxHp - battle.fighters[side].hp

  it('攻撃は発生フレームで当たり, 相手の動作を中断してのけぞらせる', () => {
    const battle = start(['jab'], ['punch'])
    run(battle, 1)
    expect(lost(battle, 1)).toBe(0)
    run(battle, 1)
    expect(lost(battle, 1)).toBe(70)
    expect(battle.fighters[1].x).toBe(6)
    run(battle, 1) // PUNCH の発生は 3 フレーム目だが, 止められている
    expect(lost(battle, 0)).toBe(0)
  })
  it('同時に当たれば相打ちになる', () => {
    const battle = start(['jab'], ['jab'])
    run(battle, 2)
    expect([lost(battle, 0), lost(battle, 1)]).toEqual([70, 70])
    expect(battle.fighters.map(({ x }) => x)).toEqual([3, 6])
  })
  it('射程の外には当たらない', () => {
    const battle = start(['jab'], ['open'], [2, 5])
    run(battle, 9)
    expect(lost(battle, 1)).toBe(0)
  })
  it('同じ攻撃を続けると威力が半分になる', () => {
    const battle = start(['punch'], ['open'])
    const amounts = run(battle, 13).flatMap((event) => (event.type === 'hit' ? [event.amount] : []))
    expect(amounts).toEqual([115, 58])
  })
  it('壁際の相手を殴ると, 殴った側が下がる', () => {
    const battle = start(['jab'], ['open'], [FIELD_WIDTH - 2, FIELD_WIDTH - 1])
    run(battle, 2)
    expect(battle.fighters.map(({ x }) => x)).toEqual([FIELD_WIDTH - 3, FIELD_WIDTH - 1])
  })
  it('波動は進んで当たり, 出ている間は次を出せない', () => {
    const battle = start(['wave'], ['open'], [0, 9])
    run(battle, 7)
    expect(battle.waves).toHaveLength(1)
    run(battle, 4)
    expect(lost(battle, 1)).toBe(65)
  })
  it('波動同士は, 同じマスでもすれ違いでも相殺する', () => {
    for (const x of [
      [1, 8],
      [1, 7],
    ] as [number, number][]) {
      const battle = start(['wave'], ['wave'], x)
      const events = run(battle, 6)
      expect(events.some(({ type }) => type === 'clash')).toBe(true)
      expect([lost(battle, 0), lost(battle, 1), battle.waves.length]).toEqual([0, 0, 0])
    }
  })
  it('ジャンプ中は波動とパンチに当たらず, 昇竜には大ダメージを受ける', () => {
    const punch = start(['jump'], ['punch'])
    run(punch, 3)
    expect(lost(punch, 0)).toBe(0)
    const upper = start(['jump'], ['upper'])
    run(upper, 2)
    expect(lost(upper, 0)).toBe(220)
  })
  it('ガードは 2 回で切れ, その後は当たり, 時間がたつと回復する', () => {
    const battle = start(['guard'], ['open'])
    run(battle, 1)
    const { fighters } = battle
    const attack = () =>
      battle.waves.push({
        id: -1,
        side: 1,
        x: fighters[0].x + 1,
        prevX: 0,
        dir: -1,
        damage: 10,
        step: 0,
        isWeak: false,
        isNullified: false,
      })
    attack()
    expect(run(battle, 1)).toContainEqual({ type: 'guard', side: 0, step: 0 })
    attack()
    expect(run(battle, 1)).toContainEqual({ type: 'guardBreak', side: 0, step: 0 })
    attack()
    run(battle, 1)
    expect(lost(battle, 0)).toBe(10)
    run(battle, 40)
    expect(fighters[0].guard).toBe(2)
  })
  it('条件が外れると次の名辞を飛ばし, 当たればそのまま実行する', () => {
    const skipped = start(['air', 'go', 'jab'], ['open'], [2, 7])
    run(skipped, 5)
    expect(skipped.fighters[0].x).toBe(2)
    expect(skipped.fighters[0].executed).toEqual([{ step: 2, letter: 1 }])
    const passed = start(['air', 'go', 'jab'], ['jump'], [2, 7])
    run(passed, 5)
    expect(passed.fighters[0].x).toBe(3)
  })
  it('READ は発生前の攻撃にも反応する', () => {
    const battle = start(['read', 'go'], ['open', 'punch'], [2, 7])
    // 4 フレーム目の時点で相手はまだ OPEN なので外れる
    expect(run(battle, 4)).toContainEqual({ type: 'condition', side: 0, ok: false })
    const reading = start(['read', 'go'], ['go', 'punch'], [2, 7])
    expect(run(reading, 4)).toContainEqual({ type: 'condition', side: 0, ok: true })
  })
  it('同じマスには入れず, 前ジャンプなら跳び越せる', () => {
    const walk = start(['go'], ['go'], [3, 5])
    run(walk, 2)
    expect(walk.fighters.map(({ x }) => x)).toEqual([3, 5])
    const hop = start(['hop'], ['open'], [4, 5])
    run(hop, 2)
    expect(hop.fighters[0]).toMatchObject({ x: 6, facing: -1 })
    expect(hop.fighters[1].facing).toBe(1)
  })
  it('時間切れは残り体力の割合で決まる', () => {
    const battle = start(['go'], ['go'])
    battle.fighters[0].hp--
    expect(battle.finish()).toBe('lose')
    expect(battle.time).toBe(TIME_LIMIT)
  })
  it('当たり判定の表示は, 射程と高さに合う', () => {
    const hits = (battle: Battle) => battle.boxes.filter((b) => b.kind === 'hit').map(({ x, y }) => [x, y])
    const punch = start(['punch'], ['open'], [2, 7])
    run(punch, 3)
    expect(hits(punch)).toEqual([
      [3, 0],
      [4, 0],
    ])
    const upper = start(['upper'], ['open'], [2, 7])
    run(upper, 2)
    expect(hits(upper)).toEqual([
      [3, 0],
      [3, 1],
    ])
    const jump = start(['jump'], ['open'], [2, 7])
    run(jump, 2)
    expect(jump.boxes).toContainEqual({ kind: 'hurt', side: 0, x: 2, y: 1 })
  })
  it('攻撃が当たるのは, 赤と緑の判定が重なったときだけ', () => {
    const rng = createRng(5)
    for (let i = 0; i < 60; i++) {
      const battle = new Battle(createBotBoard(1 + (i % 7), rng), createBotBoard(1 + (i % 7), rng))
      while (!battle.result) {
        const events = battle.step()
        for (const side of [0, 1] as const) {
          const isHit = events.some((e) => e.side === side && ['hit', 'guard', 'guardBreak'].includes(e.type))
          const isOverlapping = battle.boxes.some(
            (a) =>
              a.kind === 'hurt' &&
              a.side === side &&
              battle.boxes.some((b) => b.kind === 'hit' && b.side !== side && b.x === a.x && b.y === a.y),
          )
          expect(isOverlapping).toBe(isHit)
        }
      }
    }
  })
  it('左右を入れ替えると結果も逆になり, 位置は常に正しい', () => {
    const rng = createRng(1)
    const flip = { win: 'lose', lose: 'win', draw: 'draw' } as const
    for (let i = 0; i < 60; i++) {
      const a = createBotBoard(1 + (i % 7), rng)
      const b = createBotBoard(1 + (i % 7), rng)
      expect(new Battle(a, a).finish()).toBe('draw')
      const battle = new Battle(a, b)
      while (!battle.result) {
        battle.step()
        const [p, q] = battle.fighters
        expect(p.x).not.toBe(q.x)
        expect(Math.min(p.x, q.x)).toBeGreaterThanOrEqual(0)
        expect(Math.max(p.x, q.x)).toBeLessThan(FIELD_WIDTH)
      }
      expect(battle.result).toBe(flip[new Battle(b, a).finish()])
    }
  })
})

describe('進行', () => {
  it('買う, 動かす, 売る', () => {
    const run = createRun(createRng(1))
    run.shop = ['read', 'jab', 'upper', null, 'jab']
    run.coins = 5
    expect(buy(run, 0, { x: 0, y: 1, rot: 0 })).toBe(true)
    expect(buy(run, 1, 'bench')).toBe(true)
    expect(run.coins).toBe(2)
    expect(buy(run, 2, 'bench')).toBe(false) // コイン不足
    expect(buy(run, 3, 'bench')).toBe(false) // 売り切れ
    expect(move(run, 2, { x: 1, y: 0, rot: 1 })).toBe(false) // 文字が違う
    expect(run.bench).toHaveLength(1)
    expect(move(run, 2, { x: 2, y: 0, rot: 1 })).toBe(true)
    expect([run.bench.length, run.board.length]).toEqual([0, 2])
    expect(sell(run, 2)).toBe(true)
    expect(run.coins).toBe(3)
    expect(reroll(run, createRng(2))).toBe(true)
    expect(run.coins).toBe(2)
  })
  it('勝敗でクリアとゲームオーバーになる', () => {
    const rng = createRng(1)
    const a = createRun(rng)
    for (let i = 0; i < 7; i++) applyResult(a, 'win', rng)
    expect(getRunStatus(a)).toBe('clear')
    const b = createRun(rng)
    applyResult(b, 'draw', rng)
    expect(b).toMatchObject({ round: 2, wins: 0, lives: 4, coins: 15 })
    for (let i = 0; i < 4; i++) applyResult(b, 'lose', rng)
    expect(getRunStatus(b)).toBe('over')
  })
})

describe('対戦相手', () => {
  it('ボットの盤面は常に正しい', () => {
    const rng = createRng(3)
    for (let round = 1; round <= 8; round++) {
      const board = createStrongBotBoard(round, rng)
      expect(board.length).toBeGreaterThan(0)
      expect(isValidBoard(board)).toBe(true)
    }
  })
})
