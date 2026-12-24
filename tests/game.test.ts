import { describe, expect, it } from 'vitest'
import { Battle, FIELD_WIDTH, SQUEEZE_INTERVAL, SQUEEZE_START, TIME_LIMIT, type Side } from '../game/battle'
import { checkPlacement, getCells, isValidBoard, isValidLayout, type PlacedPiece } from '../game/board'
import { createBotBoard, createStrongBotBoard } from '../game/opponent'
import { buildProgram, countFrames, getMaxHp } from '../game/program'
import { createRng } from '../game/rng'
import {
  BENCH_SIZE,
  applyResult,
  buy,
  canBattle,
  createRun,
  getRunStatus,
  move,
  reroll,
  sell,
} from '../game/run'
import { LETTERS, WORDS } from '../game/words'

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
    expect([...word.letters].every((letter) => LETTERS.includes(letter))).toBe(true)
    for (let i = 1; i < word.cells.length; i++) {
      const [a, b] = [word.cells[i - 1], word.cells[i]]
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBe(1)
    }
  })
})

it('つづりと ID は重複しない', () => {
  expect(new Set(WORDS.map(({ letters }) => letters)).size).toBe(WORDS.length)
  expect(new Set(WORDS.map(({ id }) => id)).size).toBe(WORDS.length)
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
  it('外周の 1 マスまでは仮置きでき, その外には置けない', () => {
    const states = (piece: PlacedPiece) => checkPlacement([], piece).cells.map(({ state }) => state)
    expect(states(put(1, 'jab', 3, 0))).toEqual(['ok', 'ok', 'ok'])
    expect(states(put(1, 'jab', 4, 0))).toEqual(['ok', 'ok', 'edge'])
    expect(checkPlacement([], put(1, 'jab', 4, 0)).ok).toBe(true)
    expect(checkPlacement([], put(1, 'jab', -1, -1)).ok).toBe(true)
    expect(checkPlacement([], put(1, 'jab', 5, 0)).ok).toBe(false)
    expect(checkPlacement([], put(1, 'jab', -2, 0)).ok).toBe(false)
    expect(isValidLayout([put(1, 'jab', 4, 0)])).toBe(true)
    expect(isValidBoard([put(1, 'jab', 4, 0)])).toBe(false)
  })
  it('同じ文字なら交差でき, 違う文字なら置けない', () => {
    const board = [put(1, 'read', 0, 1)] // K I T A
    // 縦の UTI の T を KITA の T に重ねる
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
    // 180 度回した UTI は I T U の並びになり, U は右端
    const board = [put(1, 'jab', 0, 0, 2), put(2, 'go', 1, 1), put(3, 'go', 3, 0)]
    expect(buildProgram(board).map(({ piece }) => piece.uid)).toEqual([1, 3, 2])
  })
  it('重なった文字は後の名辞で 0 フレームになり, 体力には両方数える', () => {
    const board = [put(1, 'read', 0, 1), put(2, 'jab', 2, 0, 1)]
    const program = buildProgram(board)
    expect(program.map(({ word, frames }) => [word.letters, frames])).toEqual([
      ['UTI', [1, 1, 1]],
      ['KITA', [1, 1, 0, 1]],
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
    run(battle, 1) // 大パンチの発生は 3 フレーム目だが, 止められている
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
        interval: 1,
        age: 0,
        life: Infinity,
        damage: 10,
        step: 0,
        isWeak: false,
        passReason: null,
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
  it('攻撃読みは発生前の攻撃にも反応する', () => {
    const battle = start(['read', 'go'], ['open', 'punch'], [2, 7])
    // 4 フレーム目の時点で相手はまだ open なので外れる
    expect(run(battle, 4)).toContainEqual({ type: 'condition', side: 0, ok: false })
    const reading = start(['read', 'go'], ['go', 'punch'], [2, 7])
    expect(run(reading, 4)).toContainEqual({ type: 'condition', side: 0, ok: true })
  })
  it('インパクトは攻撃を受け止めて打ち返し, 投げには負け, 3 回目の攻撃は受け止められない', () => {
    const punch = start(['impact'], ['punch'])
    const events = run(punch, 4)
    expect(events).toContainEqual({ type: 'armor', side: 0, step: 0, amount: 58 })
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'hit', side: 1, amount: 100, isCrumple: true }),
    )
    expect(punch.fighters[1].stun).toBeGreaterThan(punch.fighters[1].invincible)
    const grab = start(['impact'], ['grab'])
    run(grab, 6)
    expect([lost(grab, 0), lost(grab, 1)]).toEqual([105, 0])
    const combo = start(['impact'], ['combo'])
    run(combo, 4)
    expect([lost(combo, 0), lost(combo, 1)]).toEqual([33 + 33 + 65, 100])
  })
  it('インパクトで壁にぶつけると, 攻撃中でなくても大きくのけぞる', () => {
    const battle = start(['impact'], ['open'], [FIELD_WIDTH - 4, FIELD_WIDTH - 2])
    expect(run(battle, 4)).toContainEqual({ type: 'wallHit', side: 1 })
    expect(battle.fighters[1].stun).toBe(10)
  })
  it('投げはガードもパリィも無視し, 空中の相手には当たらない', () => {
    for (const id of ['guard', 'parry', 'counter']) {
      const battle = start([id], ['grab'])
      run(battle, 3)
      expect(lost(battle, 0)).toBe(105)
    }
    const jump = start(['jump'], ['grab'])
    run(jump, 3)
    expect(lost(jump, 0)).toBe(0)
  })
  it('ガード崩しは 1 回でガードを切り, 連打は 2 回で切って 3 回目が当たる', () => {
    const smash = start(['guard'], ['smash'])
    expect(run(smash, 4)).toContainEqual({ type: 'guardBreak', side: 0, step: 0 })
    const combo = start(['guard'], ['combo'])
    run(combo, 4)
    expect(lost(combo, 0)).toBe(65)
  })
  it('連打は 1 回当たると残りを出さず, 同じ名辞の中では弱くならない', () => {
    const events = run(start(['combo'], ['open']), 5)
    expect(events.filter(({ type }) => type === 'attack')).toHaveLength(1)
  })
  it('パリィは殴った相手を止め, 当て身は反撃する', () => {
    const parry = start(['parry'], ['jab'])
    run(parry, 2)
    expect(lost(parry, 0)).toBe(0)
    expect(parry.fighters[1].stun).toBe(7)
    const counter = start(['counter'], ['jab'])
    run(counter, 2)
    expect([lost(counter, 0), lost(counter, 1)]).toEqual([0, 160])
  })
  it('反射した波動は相手に当たり, 自分の攻撃として数える', () => {
    const battle = start(['mirror'], ['wave'], [2, 4])
    const events = run(battle, 7)
    expect(events).toContainEqual({ type: 'reflect', side: 0 })
    expect([lost(battle, 0), lost(battle, 1)]).toEqual([0, 65])
  })
  it('差し返しは, 攻撃中の相手にだけ大ダメージになる', () => {
    const attacking = start(['punish'], ['laser'])
    run(attacking, 3)
    expect(lost(attacking, 1)).toBe(150)
    const waiting = start(['punish'], ['open'])
    run(waiting, 3)
    expect(lost(waiting, 1)).toBe(45)
  })
  it('無敵昇竜は, 同時に出た攻撃に一方的に勝つ', () => {
    const battle = start(['dragon'], ['jab'])
    run(battle, 2)
    expect([lost(battle, 0), lost(battle, 1)]).toEqual([0, 100])
  })
  it('回避と前転は攻撃をすり抜ける', () => {
    const dodge = start(['dodge'], ['grab'])
    expect(run(dodge, 3)).toContainEqual({ type: 'miss', side: 1, step: 0, reason: 'dodge' })
    const roll = start(['roll'], ['jab'])
    run(roll, 2)
    expect(lost(roll, 0)).toBe(0)
    expect(roll.fighters[0]).toMatchObject({ x: 6, facing: -1, air: 0 })
  })
  it('入れ替え投げは位置を入れ替え, 引き寄せは手前で止まる', () => {
    const swap = start(['switch'], ['open'], [0, 1])
    run(swap, 2)
    expect(swap.fighters.map(({ x, facing }) => [x, facing])).toEqual([
      [1, -1],
      [0, 1],
    ])
    const hook = start(['hook'], ['open'], [2, 6])
    run(hook, 3)
    expect(hook.fighters[1].x).toBe(4)
    const close = start(['hook'], ['open'], [2, 4])
    run(close, 3)
    expect(close.fighters[1].x).toBe(3)
  })
  it('設置した罠は動かずに残り, 時間で消える', () => {
    const battle = start(['mine'], ['open'], [2, 7])
    run(battle, 10)
    expect(battle.waves.map(({ x }) => x)).toEqual([3])
    expect(run(battle, 24)).toContainEqual({ type: 'miss', side: 0, step: 0, reason: 'expired' })
  })
  it('溜めると次の攻撃だけ強くなり, フェイントを挟むと連続にならない', () => {
    const focus = start(['focus', 'jab'], ['open'])
    run(focus, 7)
    expect(lost(focus, 1)).toBe(105)
    const amounts = (ids: string[]) =>
      run(start(ids, ['open'], [4, 5]), 14).flatMap((e) => (e.type === 'hit' ? [e.isWeak] : []))
    expect(amounts(['kick'])).toContain(true)
    expect(amounts(['kick', 'fake'])).not.toContain(true)
  })
  it('立て直しは, 切れたガードを戻す', () => {
    const battle = start(['rest'], ['open'], [2, 7])
    Object.assign(battle.fighters[0], { guard: 0, guardRecovery: 40 })
    run(battle, 4)
    expect(battle.fighters[0].guard).toBe(2)
  })
  it.each([
    ['near', ['open'], [4, 6], true],
    ['near', ['open'], [4, 7], false],
    ['far', ['open'], [3, 7], true],
    ['far', ['open'], [4, 7], false],
    ['hit', ['open'], [4, 7], false],
    ['whiff', ['open'], [2, 9], false],
    ['whiff', ['go', 'jab'], [2, 9], true],
    ['block', ['guard'], [2, 7], true],
    ['ball', ['wave'], [0, 9], true],
    ['ball', ['punch'], [0, 9], false],
    ['corner', ['open'], [4, 8], true],
    ['corner', ['open'], [4, 7], false],
    ['lose', ['open'], [4, 7], false],
  ] as [string, string[], [number, number], boolean][])('%s の判断: 相手 %j, 位置 %j', (id, enemy, x, ok) => {
    const length = id.length
    const events = run(start([id], enemy, x), length)
    expect(events).toContainEqual({ type: 'condition', side: 0, ok })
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
  it('体力が動かないと両側の壁が迫り, 隣り合うまで狭まる', () => {
    const battle = start(['open'], ['open'], [0, 7])
    run(battle, SQUEEZE_START)
    expect(battle.squeezed).toBe(0)
    expect(run(battle, 1)).toContainEqual({ type: 'squeeze' })
    // 壁に触れていない側は動かない
    expect(battle.fighters.map(({ x }) => x)).toEqual([1, 7])
    run(battle, SQUEEZE_INTERVAL * 3)
    expect(battle.squeezed).toBe(4)
    expect(battle.fighters.map(({ x }) => x)).toEqual([4, 5])
    run(battle, SQUEEZE_INTERVAL * 2)
    expect(battle.squeezed).toBe(4)
  })
  it('壁に運ばれても, 動作は中断しない', () => {
    const battle = start(['punch'], ['punch'], [0, 9])
    // 5 フレームの名辞なので, 41 フレーム目は 1 文字目になる. 2 文字目で運ばれるようにずらす
    battle.fighters.forEach(({ cursor }) => (cursor.letter = 1))
    run(battle, SQUEEZE_START + 1)
    expect(battle.fighters.map(({ x }) => x)).toEqual([1, 8])
    for (const { cursor, stun, hp, maxHp } of battle.fighters) {
      expect(cursor).toEqual({ step: 0, letter: 2 })
      expect(stun).toBe(0)
      expect(hp).toBe(maxHp)
    }
  })
  it('体力が減ると, 壁が迫るまでの時間を数え直す. 迫った壁は戻らない', () => {
    const battle = start(['open'], ['open'])
    run(battle, SQUEEZE_START + 1)
    battle.fighters[1].x = 6
    battle.fighters[0].x = 5
    battle.fighters[0].program.splice(0, 1, ...start(['jab'], ['open']).fighters[0].program)
    battle.fighters[0].cursor = { step: 0, letter: 0 }
    run(battle, 2)
    expect(lost(battle, 1)).toBe(70)
    battle.fighters[0].program.splice(0, 1, ...start(['open'], ['open']).fighters[0].program)
    battle.fighters[0].cursor = { step: 0, letter: 0 }
    run(battle, SQUEEZE_START)
    expect(battle.squeezed).toBe(1)
    run(battle, 1)
    expect(battle.squeezed).toBe(2)
  })
  it('壁に運ばれた相手とすれ違う弾も当たる', () => {
    const battle = start(['open'], ['open'], [7, 0])
    run(battle, SQUEEZE_START)
    const wave = { id: 99, side: 0, x: 1, prevX: 2, dir: -1, interval: 1, age: 0, life: Infinity } as const
    battle.waves.push({ ...wave, damage: 65, step: 0, isWeak: false, passReason: null })
    run(battle, 1)
    expect(lost(battle, 1)).toBe(65)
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
          const isHit = events.some(
            (e) =>
              'side' in e &&
              e.side === side &&
              ['hit', 'guard', 'guardBreak', 'armor', 'parry', 'reflect'].includes(e.type),
          )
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
    for (let i = 0; i < 120; i++) {
      const a = createBotBoard(1 + (i % 7), rng)
      const b = createBotBoard(1 + (i % 7), rng)
      expect(new Battle(a, a).finish()).toBe('draw')
      const battle = new Battle(a, b)
      while (!battle.result) {
        battle.step()
        const [p, q] = battle.fighters
        expect(p.x).not.toBe(q.x)
        expect(Math.min(p.x, q.x)).toBeGreaterThanOrEqual(battle.squeezed)
        expect(Math.max(p.x, q.x)).toBeLessThan(FIELD_WIDTH - battle.squeezed)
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
  it('外周に名辞が残っている間は戦えない', () => {
    const run = createRun(createRng(1))
    run.shop = ['jab', 'jab', 'jab', 'jab', 'jab']
    expect(canBattle(run)).toBe(false)
    expect(buy(run, 0, { x: 0, y: 0, rot: 0 })).toBe(true)
    expect(canBattle(run)).toBe(true)
    expect(buy(run, 1, { x: 0, y: 6, rot: 0 })).toBe(true)
    expect(canBattle(run)).toBe(false)
    expect(move(run, 2, { x: 0, y: 5, rot: 0 })).toBe(true)
    expect(canBattle(run)).toBe(true)
  })
  it('手持ちは枠を選んで入れられる', () => {
    const run = createRun(createRng(1))
    run.shop = ['jab', 'jab', 'jab', 'jab', 'jab']
    run.coins = 100
    const slots = () => Object.fromEntries(run.bench.map((p) => [p.uid, p.slot]))
    expect(buy(run, 0, { slot: 4 })).toBe(true)
    expect(buy(run, 1, { slot: 4 })).toBe(false) // 埋まっている
    expect(buy(run, 1, { slot: BENCH_SIZE })).toBe(false) // 枠がない
    expect(buy(run, 1, 'bench')).toBe(true)
    expect(slots()).toEqual({ 1: 4, 2: 0 })
    expect(move(run, 2, { slot: 4 })).toBe(true) // 入れ替え
    expect(slots()).toEqual({ 1: 0, 2: 4 })
    expect(move(run, 1, { slot: 1 })).toBe(true)
    expect(move(run, 1, { slot: 1 })).toBe(true) // 元の枠に戻す
    expect(slots()).toEqual({ 1: 1, 2: 4 })
    expect(buy(run, 2, { x: 0, y: 0, rot: 0 })).toBe(true)
    expect(move(run, 3, { slot: 4 })).toBe(false) // 盤面からは入れ替えない
    expect(move(run, 3, 'bench')).toBe(true)
    expect(slots()).toEqual({ 1: 1, 2: 4, 3: 0 })
    expect(sell(run, 1)).toBe(true)
    expect(slots()).toEqual({ 2: 4, 3: 0 }) // 売っても詰めない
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
