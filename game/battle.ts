import type { PlacedPiece } from './board'
import { buildProgram, getMaxHp, type Step } from './program'
import type { Action, Condition } from './words'

/** フィールドの横幅 (マス) */
export const FIELD_WIDTH = 10
/** この時間で決着しなければ, 残り体力の割合で判定する */
export const TIME_LIMIT = 300
export const MAX_GUARD = 2
/** ガードが切れてから回復するまで */
const GUARD_RECOVERY = 40
/** 攻撃を受けてから動けない時間 */
const STUN = 3
/** 攻撃を受けてから次の攻撃に当たらない時間. 壁際などで何もできずに負けるのを防ぐ */
const INVINCIBLE = 6
/** 直前と同じ攻撃を続けて出したときの威力の倍率. 1 つの技の連発だけで勝てないようにする */
const REPEAT_RATE = 0.5
const START_X = [2, FIELD_WIDTH - 3] as const

export type Side = 0 | 1
export type BattleResult = 'win' | 'lose' | 'draw'

export interface Fighter {
  hp: number
  readonly maxHp: number
  readonly program: Step[]
  x: number
  /** 向き. 1 が右 */
  facing: 1 | -1
  /** 空中にいる残り時間 */
  air: number
  stun: number
  invincible: number
  /** 残りのガード回数. 0 になると切れて, guardRecovery の後に全回復する */
  guard: number
  guardRecovery: number
  isGuarding: boolean
  /** 次に実行する文字 */
  cursor: { step: number; letter: number }
  /** 最後に出した攻撃の名辞 */
  lastAttack: string | null
  /** このフレームに実行した文字 */
  executed: { step: number; letter: number }[]
}

export interface Wave {
  id: number
  side: Side
  x: number
  prevX: number
  dir: 1 | -1
  damage: number
  /** 出した名辞の, プログラムでの番号 */
  step: number
  isWeak: boolean
  /** 無敵の相手を通り抜けた */
  isNullified: boolean
}

/** 当たり判定の 1 マス分. y は 0 が地上, 1 が空中 */
export interface Box {
  /** hit: 攻撃が当たる場所, hurt: 攻撃を受ける場所 */
  kind: 'hit' | 'hurt'
  side: Side
  x: number
  y: 0 | 1
}

/** 攻撃が外れた理由. waveLeft は, 自分の波動が残っていて次を出せなかったとき */
export type MissReason = 'range' | 'air' | 'invincible' | 'waveLeft'

/** step は攻撃した側の名辞の, プログラムでの番号 */
export type BattleEvent =
  // side は攻撃を受けた側
  | { type: 'hit'; side: Side; step: number; amount: number; isWeak: boolean }
  | { type: 'guard' | 'guardBreak'; side: Side; step: number }
  // side は攻撃した側
  | { type: 'attack'; side: Side; step: number }
  | { type: 'miss'; side: Side; step: number; reason: MissReason }
  /** 攻撃が, 発生する前に中断された */
  | { type: 'interrupt'; side: Side; step: number }
  | { type: 'clash'; side: Side; steps: [number, number] }
  | { type: 'condition'; side: Side; ok: boolean }

/** 実行中の動作. どの名辞によるものかを添える */
type ActiveAction = Action & { step: number; isWeak: boolean }
type MoveAction = Extract<ActiveAction, { type: 'move' | 'jump' }>
type MeleeAction = Extract<ActiveAction, { type: 'melee' }>

interface Hit {
  target: Side
  damage: number
  dir: 1 | -1
  isMelee: boolean
  step: number
  isWeak: boolean
}

const SIDES = [0, 1] as const
const other = (side: Side): Side => (side === 0 ? 1 : 0)
const isInField = (x: number) => x >= 0 && x < FIELD_WIDTH

function createFighter(board: readonly PlacedPiece[], side: Side): Fighter {
  const maxHp = getMaxHp(board)
  return {
    hp: maxHp,
    maxHp,
    program: buildProgram(board),
    x: START_X[side],
    facing: side === 0 ? 1 : -1,
    air: 0,
    stun: 0,
    invincible: 0,
    guard: MAX_GUARD,
    guardRecovery: 0,
    isGuarding: false,
    cursor: { step: 0, letter: 0 },
    lastAttack: null,
    executed: [],
  }
}

/**
 * ゴーレム同士の戦闘
 *
 * 乱数を使わないので, 同じ盤面同士なら必ず同じ結果になる.
 * 左右で有利不利が出ないように, 判定は両者の動きを出そろえてから同時に行う.
 * 画面側は step() を時間に合わせて呼び, 状態をそのまま描画する.
 */
export class Battle {
  readonly fighters: [Fighter, Fighter]
  waves: Wave[] = []
  /** このフレームで判定に使ったマス. ノックバックで動く前の位置になる (デバッグ表示用) */
  boxes: Box[] = []
  time = 0
  /** fighters[0] から見た結果. 決着前は null */
  result: BattleResult | null = null
  private nextWaveId = 1

  constructor(you: readonly PlacedPiece[], enemy: readonly PlacedPiece[]) {
    this.fighters = [createFighter(you, 0), createFighter(enemy, 1)]
    this.addHurtBoxes()
  }

  /** 1 フレーム進める */
  step(): BattleEvent[] {
    if (this.result) return []
    this.time++
    const events: BattleEvent[] = []

    this.fighters.forEach(tickTimers)
    // 条件は, 両者が動く前の状態で判断する
    const checks = SIDES.map((side) => this.observe(other(side)))
    const actions = SIDES.map((side) => this.advance(side, checks[side], events))
    const prevX = this.fighters.map(({ x }) => x)

    this.move(actions)
    SIDES.forEach((side) => {
      this.fighters[side].isGuarding = actions[side].some(({ type }) => type === 'guard')
    })
    this.updateWaves(actions, events)
    this.boxes = []
    this.addHurtBoxes()
    const meleeHits = this.getMeleeHits(actions, events)
    this.applyHits([...meleeHits, ...this.getWaveHits(prevX)], events)
    // 空中で攻撃すると, 判定がすべて終わってから着地する
    SIDES.forEach((side) => {
      if (actions[side].some(({ type }) => type === 'melee')) this.fighters[side].air = 0
    })
    this.judge()
    return events
  }

  /** side の状態を, 条件の判断に使う形で返す */
  private observe(side: Side): Record<Condition, boolean> {
    const { air, guard, program, cursor } = this.fighters[side]
    const step = program[cursor.step]
    const isAttacking =
      cursor.letter > 0 &&
      step?.word.kind === 'attack' &&
      step.word.actions.slice(cursor.letter).some((action) => action !== null)
    return {
      enemyAir: air > 0,
      enemyAttacking: isAttacking || this.waves.some((wave) => wave.side === side),
      enemyGuardBroken: guard === 0,
    }
  }

  /** プログラムを 1 フレーム分進めて, 起きる動作を返す */
  private advance(side: Side, checks: Record<Condition, boolean>, events: BattleEvent[]): ActiveAction[] {
    const fighter = this.fighters[side]
    const { program, cursor } = fighter
    fighter.executed = []
    if (fighter.stun > 0 || program.length === 0) return []

    const actions: ActiveAction[] = []
    // 0 フレームの文字は, 次の文字と同じフレームにまとめて実行する.
    // 全文字が 0 フレームの区間を回り続けないよう, 1 周で打ち切る
    for (let count = 0; count < program.length * 8; count++) {
      const { step, letter } = cursor
      const { word, frames } = program[step]
      fighter.executed.push({ step, letter })
      cursor.letter++
      if (cursor.letter >= word.letters.length) nextStep(fighter)

      const action = word.actions[letter]
      if (action?.type === 'condition') {
        const ok = checks[action.test]
        if (!ok) nextStep(fighter)
        events.push({ type: 'condition', side, ok })
      } else if (action?.type === 'wave' && this.waves.some((wave) => wave.side === side)) {
        // 自分の波動が残っている間は, 次の波動を出せない
        events.push({ type: 'miss', side, step, reason: 'waveLeft' })
      } else if (action?.type === 'wave' || action?.type === 'melee') {
        const isWeak = fighter.lastAttack === word.id
        actions.push({ ...(isWeak ? weaken(action) : action), step, isWeak })
        fighter.lastAttack = word.id
      } else if (action) {
        actions.push({ ...action, step, isWeak: false })
      }
      if (frames[letter] === 1) break
    }
    return actions
  }

  private move(actions: ActiveAction[][]): void {
    const moves = actions.map((list) =>
      list.filter((action): action is MoveAction => action.type === 'move' || action.type === 'jump'),
    )
    const [a, b] = this.fighters
    for (let i = 0; i < Math.max(moves[0].length, moves[1].length); i++) {
      const pair = [moves[0][i], moves[1][i]]
      const from = [a.x, b.x]
      const to = SIDES.map((side) => {
        const { x, facing } = this.fighters[side]
        return Math.max(0, Math.min(FIELD_WIDTH - 1, x + facing * (pair[side]?.dx ?? 0)))
      })
      const isWalkSwap = to[0] === from[1] && to[1] === from[0]
      // 同じマスに入ろうとしたら 1 マス手前で止まる. それでも重なるなら動かない
      if (to[0] === to[1]) SIDES.forEach((side) => (to[side] -= Math.sign(to[side] - from[side])))
      const [ax, bx] = to[0] === to[1] || isWalkSwap ? from : to
      a.x = ax
      b.x = bx
      SIDES.forEach((side) => {
        const move = pair[side]
        if (move?.type === 'jump') this.fighters[side].air = move.air
      })
    }
    a.facing = a.x < b.x ? 1 : -1
    b.facing = a.x < b.x ? -1 : 1
  }

  private updateWaves(actions: ActiveAction[][], events: BattleEvent[]): void {
    for (const wave of this.waves) {
      wave.prevX = wave.x
      wave.x += wave.dir
    }
    for (const side of SIDES) {
      const { x, facing } = this.fighters[side]
      for (const action of actions[side]) {
        if (action.type !== 'wave') continue
        const start = x + facing
        this.waves.push({
          id: this.nextWaveId++,
          side,
          x: start,
          prevX: start,
          dir: facing,
          damage: action.damage,
          step: action.step,
          isWeak: action.isWeak,
          isNullified: false,
        })
        this.fighters[side].air = 0
        events.push({ type: 'attack', side, step: action.step })
      }
    }
    // 向かい合う波動は相殺する
    const clashed = new Set<Wave>()
    for (const a of this.waves.filter(({ side }) => side === 0)) {
      const b = this.waves.find(
        (wave) =>
          wave.side === 1 &&
          !clashed.has(wave) &&
          (wave.x === a.x || (wave.x === a.prevX && wave.prevX === a.x)),
      )
      if (!b) continue
      clashed.add(a).add(b)
      events.push({ type: 'clash', side: 0, steps: [a.step, b.step] })
    }
    this.waves = this.waves.filter((wave) => {
      if (clashed.has(wave)) return false
      if (isInField(wave.x)) return true
      // 地上の相手は通り抜けられないので, 無敵でなければ跳んでかわされている
      const reason = wave.isNullified ? 'invincible' : 'air'
      events.push({ type: 'miss', side: wave.side, step: wave.step, reason })
      return false
    })
  }

  private addBox(box: Box): void {
    const isAdded = this.boxes.some(
      ({ kind, side, x, y }) => kind === box.kind && side === box.side && x === box.x && y === box.y,
    )
    if (isInField(box.x) && !isAdded) this.boxes.push(box)
  }

  /** 無敵の間は攻撃を受けないので出さない */
  private addHurtBoxes(): void {
    for (const side of SIDES) {
      const { x, air, invincible } = this.fighters[side]
      if (invincible === 0) this.addBox({ kind: 'hurt', side, x, y: air > 0 ? 1 : 0 })
    }
  }

  private getMeleeHits(actions: ActiveAction[][], events: BattleEvent[]): Hit[] {
    const hits: Hit[] = []
    for (const side of SIDES) {
      const self = this.fighters[side]
      const target = other(side)
      const enemy = this.fighters[target]
      for (const action of actions[side].filter((a): a is MeleeAction => a.type === 'melee')) {
        const { step, isWeak } = action
        events.push({ type: 'attack', side, step })
        for (let i = 1; i <= action.range; i++) {
          const x = self.x + self.facing * i
          this.addBox({ kind: 'hit', side, x, y: 0 })
          if (self.air > 0 || action.airDamage > 0) this.addBox({ kind: 'hit', side, x, y: 1 })
        }
        const isLow = self.air === 0 && enemy.air > 0
        const damage = isLow ? action.airDamage : action.damage
        const isFar = Math.abs(enemy.x - self.x) > action.range
        if (isFar || damage === 0) {
          events.push({ type: 'miss', side, step, reason: isFar ? 'range' : 'air' })
          continue
        }
        hits.push({ target, damage, dir: self.facing, isMelee: true, step, isWeak })
      }
    }
    return hits
  }

  private getWaveHits(prevX: number[]): Hit[] {
    const hits: Hit[] = []
    this.waves = this.waves.filter((wave) => {
      const target = other(wave.side)
      const enemy = this.fighters[target]
      const isPassing = enemy.x === wave.prevX && prevX[target] === wave.x
      // すれ違うときは, 相手のいるマスで当たったことにする
      this.addBox({ kind: 'hit', side: wave.side, x: isPassing ? enemy.x : wave.x, y: 0 })
      if (enemy.air > 0 || (enemy.x !== wave.x && !isPassing)) return true
      if (enemy.invincible > 0) {
        wave.isNullified = true
        return true
      }
      const { damage, dir, step, isWeak } = wave
      hits.push({ target, damage, dir, isMelee: false, step, isWeak })
      return false
    })
    return hits
  }

  private applyHits(hits: Hit[], events: BattleEvent[]): void {
    const knockbacks: Hit[] = []
    for (const hit of hits) {
      const { target: side, damage, dir, step, isWeak } = hit
      const fighter = this.fighters[side]
      if (fighter.invincible > 0) {
        events.push({ type: 'miss', side: other(side), step, reason: 'invincible' })
        continue
      }
      if (fighter.isGuarding && fighter.guard > 0 && fighter.facing !== dir) {
        fighter.guard--
        if (fighter.guard === 0) fighter.guardRecovery = GUARD_RECOVERY
        events.push({ type: fighter.guard === 0 ? 'guardBreak' : 'guard', side, step })
        continue
      }
      fighter.hp = Math.max(0, fighter.hp - damage)
      fighter.stun = STUN
      fighter.invincible = INVINCIBLE
      fighter.air = 0
      fighter.isGuarding = false
      // 実行中の名辞は中断して, 次の名辞に進む
      const { cursor, program } = fighter
      if (cursor.letter > 0) {
        const { word } = program[cursor.step]
        const isPending = word.actions.slice(cursor.letter).some((action) => action !== null)
        if (word.kind === 'attack' && isPending) events.push({ type: 'interrupt', side, step: cursor.step })
        nextStep(fighter)
      }
      knockbacks.push(hit)
      events.push({ type: 'hit', side, step, amount: damage, isWeak })
    }

    for (const { target, dir, isMelee } of knockbacks) {
      const fighter = this.fighters[target]
      const enemy = this.fighters[other(target)]
      const to = fighter.x + dir
      if (isInField(to)) {
        if (to !== enemy.x) fighter.x = to
      } else if (isMelee && isInField(enemy.x - dir)) {
        // 壁際では, 殴った側が押し戻される
        enemy.x -= dir
      }
    }
  }

  private judge(): void {
    const [you, enemy] = this.fighters
    if (you.hp > 0 && enemy.hp > 0 && this.time < TIME_LIMIT) return
    // 割り算の誤差を避けるため, 体力の割合をたすき掛けで比べる
    const diff = you.hp * enemy.maxHp - enemy.hp * you.maxHp
    this.result = diff > 0 ? 'win' : diff < 0 ? 'lose' : 'draw'
  }

  /** 決着まで一気に進める */
  finish(): BattleResult {
    while (!this.result) this.step()
    return this.result
  }
}

function weaken<T extends Extract<Action, { type: 'melee' | 'wave' }>>(action: T): T {
  const weakened = { ...action, damage: Math.round(action.damage * REPEAT_RATE) }
  if (weakened.type === 'melee') weakened.airDamage = Math.round(weakened.airDamage * REPEAT_RATE)
  return weakened
}

function tickTimers(fighter: Fighter): void {
  fighter.air = Math.max(0, fighter.air - 1)
  fighter.stun = Math.max(0, fighter.stun - 1)
  fighter.invincible = Math.max(0, fighter.invincible - 1)
  if (fighter.guardRecovery > 0 && --fighter.guardRecovery === 0) fighter.guard = MAX_GUARD
}

function nextStep(fighter: Fighter): void {
  fighter.cursor.step = (fighter.cursor.step + 1) % fighter.program.length
  fighter.cursor.letter = 0
}
