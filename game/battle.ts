import type { PlacedPiece } from './board'
import { buildProgram, getMaxHp, type Step } from './program'
import { FAR_DISTANCE, NEAR_DISTANCE, type Action, type Condition, type Melee } from './words'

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
/** 溜めた後の攻撃の威力の倍率 */
const CHARGE_RATE = 1.5
/** 攻撃を受け止めたときに受けるダメージの倍率 */
const ARMOR_RATE = 0.5
/** 大きくのけぞっている時間と, その間の無敵時間. 無敵が先に切れるので追撃できる */
const CRUMPLE_STUN = 10
const CRUMPLE_INVINCIBLE = 4
/** どちらの体力もこの時間減らなければ, 両側の壁が迫り始める */
export const SQUEEZE_START = 40
/** 迫り始めた後, 体力が減るまでこの間隔で迫り続ける */
export const SQUEEZE_INTERVAL = 10
/** 壁が迫っても残る幅 (マス). 両者が隣り合う */
const MIN_WIDTH = 2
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
  isDodging: boolean
  /** 攻撃を受け止められる残り回数と残り時間 */
  armor: number
  armorTime: number
  /** パリィか当て身の動作中なら, その内容 */
  parry: ParryAction | null
  /** 反射の動作中なら, その名辞の番号 */
  reflectStep: number | null
  isCharged: boolean
  /** 次に実行する文字 */
  cursor: { step: number; letter: number }
  /** 最後に出した攻撃の名辞 */
  lastAttack: string | null
  /** 最後に出した攻撃の威力の倍率と, 連続で弱くなっているか */
  power: Power
  /** 最後に出した攻撃が当たった */
  hasLanded: boolean
  /** このフレームに実行した文字 */
  executed: { step: number; letter: number }[]
}

export interface Wave {
  id: number
  side: Side
  x: number
  prevX: number
  dir: 1 | -1
  /** 何フレームに 1 マス進むか. 0 なら動かない */
  interval: number
  age: number
  /** 消えるまでの時間 */
  life: number
  damage: number
  /** 出した名辞の, プログラムでの番号 */
  step: number
  isWeak: boolean
  /** 相手を通り抜けたときの理由 */
  passReason: 'invincible' | 'dodge' | null
}

/** 当たり判定の 1 マス分. y は 0 が地上, 1 が空中 */
export interface Box {
  /** hit: 攻撃が当たる場所, hurt: 攻撃を受ける場所 */
  kind: 'hit' | 'hurt'
  side: Side
  x: number
  y: 0 | 1
}

/**
 * 攻撃が外れた理由
 *
 * waveLeft は自分の同じ弾が残っていて次を出せなかったとき, expired は設置した弾が時間で消えたとき
 */
export type MissReason =
  'range' | 'air' | 'invincible' | 'dodge' | 'waveLeft' | 'expired' | 'parry' | 'reflect'

/** step は攻撃した側の名辞の, プログラムでの番号 */
export type BattleEvent =
  // side は攻撃を受けた側
  | {
      type: 'hit'
      side: Side
      step: number
      amount: number
      isWeak: boolean
      isThrow: boolean
      isCrumple: boolean
    }
  | { type: 'armor'; side: Side; step: number; amount: number }
  // side は防いだ側. 攻撃した側には miss も起きる
  | { type: 'parry' | 'reflect'; side: Side }
  /** 壁にぶつかって大きくのけぞった */
  | { type: 'wallHit'; side: Side }
  | { type: 'guard' | 'guardBreak'; side: Side; step: number }
  // side は攻撃した側
  | { type: 'attack'; side: Side; step: number }
  | { type: 'miss'; side: Side; step: number; reason: MissReason }
  /** 攻撃が, 発生する前に中断された */
  | { type: 'interrupt'; side: Side; step: number }
  | { type: 'clash'; side: Side; steps: [number, number] }
  | { type: 'condition'; side: Side; ok: boolean }
  /** 両側の壁が 1 マスずつ迫った */
  | { type: 'squeeze' }

/** 実行中の動作. どの名辞によるものかを添える */
type ActiveAction = Action & { step: number }
type MoveAction = Extract<ActiveAction, { type: 'move' | 'jump' }>
type MeleeAction = Extract<ActiveAction, { type: 'melee' }>
type ParryAction = Extract<ActiveAction, { type: 'parry' }>

interface Power {
  rate: number
  isWeak: boolean
}

interface Hit {
  target: Side
  damage: number
  dir: 1 | -1
  /** 弾でない攻撃なら, その性質 */
  melee: Melee | null
  step: number
  isWeak: boolean
  isCrumple: boolean
}

const SIDES = [0, 1] as const
const other = (side: Side): Side => (side === 0 ? 1 : 0)
/** 殴った相手に返す攻撃の性質. 距離は動かさない */
const COUNTER_MELEE: Melee = { type: 'melee', range: 0, damage: 0, push: 0 }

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
    isDodging: false,
    armor: 0,
    armorTime: 0,
    parry: null,
    reflectStep: null,
    isCharged: false,
    cursor: { step: 0, letter: 0 },
    lastAttack: null,
    power: { rate: 1, isWeak: false },
    hasLanded: false,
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
  /** 両側の壁が, それぞれ何マス迫ったか */
  squeezed = 0
  /** どちらの体力も減っていない時間 */
  private quietTime = 0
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
    const checks = SIDES.map((side) => this.observe(side))
    // 差し返しなどの判定に使う. 条件と同じく, 両者が動く前の状態で決める
    const isExecutingAttack = this.fighters.map(({ program, cursor }) => {
      return cursor.letter > 0 && program[cursor.step].word.kind === 'attack'
    })
    const actions = SIDES.map((side) => this.advance(side, checks[side], events))
    const prevX = this.fighters.map(({ x }) => x)
    const prevHp = this.fighters.map(({ hp }) => hp)

    this.move(actions)
    const prevSqueezed = this.squeezed
    this.squeeze(events)
    SIDES.forEach((side) => {
      setStance(this.fighters[side], actions[side])
    })
    this.updateWaves(actions, prevSqueezed, events)
    this.boxes = []
    this.addHurtBoxes()
    const meleeHits = this.getMeleeHits(actions, isExecutingAttack, events)
    this.applyHits([...meleeHits, ...this.getWaveHits(prevX, events)], events)
    // 空中で攻撃すると, 判定がすべて終わってから着地する
    SIDES.forEach((side) => {
      if (actions[side].some(({ type }) => type === 'melee')) this.fighters[side].air = 0
    })
    const isQuiet = this.fighters.every(({ hp }, side) => hp === prevHp[side])
    this.quietTime = isQuiet ? this.quietTime + 1 : 0
    this.judge()
    return events
  }

  /** squeezed は, 壁が迫ったマス数 */
  private isInField(x: number, squeezed = this.squeezed): boolean {
    return x >= squeezed && x < FIELD_WIDTH - squeezed
  }

  /**
   * 膠着したら, 両側の壁を 1 マスずつ同時に迫らせる
   *
   * 壁に触れた側は運ばれるだけで, 動作は中断しない. 片方だけが止められる不公平をなくすため
   */
  private squeeze(events: BattleEvent[]): void {
    const time = this.quietTime - SQUEEZE_START
    if (time < 0 || time % SQUEEZE_INTERVAL !== 0) return
    if (FIELD_WIDTH - this.squeezed * 2 <= MIN_WIDTH) return
    this.squeezed++
    const [left, right] = [...this.fighters].sort((a, b) => a.x - b.x)
    const [min, max] = [this.squeezed, FIELD_WIDTH - 1 - this.squeezed]
    // 運ばれた先に相手がいれば, 相手も一緒に運ばれる
    left.x = Math.max(left.x, min)
    right.x = Math.min(Math.max(right.x, left.x + 1), max)
    left.x = Math.min(left.x, right.x - 1)
    events.push({ type: 'squeeze' })
  }

  /** 条件の判断に使う, side から見た状況を返す */
  private observe(side: Side): Record<Condition, boolean> {
    const self = this.fighters[side]
    const enemy = this.fighters[other(side)]
    const { cursor } = enemy
    const word = cursor.letter > 0 ? enemy.program[cursor.step].word : null
    const isPending = word?.actions.slice(cursor.letter).some((action) => action !== null) ?? false
    const isFeint = word?.actions.some((action) => action?.type === 'feint') ?? false
    const isShooting = this.waves.some((wave) => wave.side !== side)
    const distance = Math.abs(self.x - enemy.x)
    return {
      enemyAir: enemy.air > 0,
      enemyAttacking: (isPending && (word?.kind === 'attack' || isFeint)) || isShooting,
      enemyGuardBroken: enemy.guard === 0,
      enemyNear: distance <= NEAR_DISTANCE,
      enemyFar: distance >= FAR_DISTANCE,
      enemyRecovering: word?.kind === 'attack' && !isPending,
      enemyGuarding: enemy.isGuarding && enemy.guard > 0,
      enemyShooting: isShooting,
      enemyCornered: !this.isInField(enemy.x - 2) || !this.isInField(enemy.x + 2),
      selfLanded: self.hasLanded,
      selfBehind: self.hp * enemy.maxHp < enemy.hp * self.maxHp,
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
      } else if (action?.type === 'wave' && this.hasWave(side, word.id)) {
        // 自分の同じ弾が残っている間は, 次を出せない
        events.push({ type: 'miss', side, step, reason: 'waveLeft' })
      } else if (action?.type === 'wave' || action?.type === 'melee') {
        // 連打は, 1 回当たったら残りを出さない
        const isFirst = word.actions.findIndex((a) => a?.type === action.type) === letter
        if (isFirst) startAttack(fighter, word.id)
        if (isFirst || !fighter.hasLanded) actions.push({ ...action, step })
      } else if (action?.type === 'charge') {
        fighter.isCharged = true
      } else if (action?.type === 'feint') {
        fighter.lastAttack = null
      } else if (action?.type === 'recharge') {
        fighter.guard = MAX_GUARD
        fighter.guardRecovery = 0
      } else if (action) {
        actions.push({ ...action, step })
      }
      if (frames[letter] === 1) break
    }
    return actions
  }

  private hasWave(side: Side, wordId: string): boolean {
    const { program } = this.fighters[side]
    return this.waves.some((wave) => wave.side === side && program[wave.step].word.id === wordId)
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
        const max = FIELD_WIDTH - 1 - this.squeezed
        return Math.max(this.squeezed, Math.min(max, x + facing * (pair[side]?.dx ?? 0)))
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
    this.faceEachOther()
  }

  private faceEachOther(): void {
    const [a, b] = this.fighters
    a.facing = a.x < b.x ? 1 : -1
    b.facing = a.x < b.x ? -1 : 1
  }

  private updateWaves(actions: ActiveAction[][], prevSqueezed: number, events: BattleEvent[]): void {
    for (const wave of this.waves) {
      wave.prevX = wave.x
      wave.age++
      if (wave.interval > 0 && wave.age % wave.interval === 0) wave.x += wave.dir
    }
    for (const side of SIDES) {
      const { x, facing, power } = this.fighters[side]
      for (const action of actions[side]) {
        if (action.type !== 'wave') continue
        const start = x + facing
        this.waves.push({
          id: this.nextWaveId++,
          side,
          x: start,
          prevX: start,
          dir: facing,
          interval: action.interval,
          age: 0,
          life: action.life ?? Infinity,
          damage: Math.round(action.damage * power.rate),
          step: action.step,
          isWeak: power.isWeak,
          passReason: null,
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
      const isExpired = wave.age >= wave.life
      // 壁に運ばれた相手とすれ違う弾が, 当たる前に消えないよう, 迫る前の広さで判断する
      if (this.isInField(wave.x, prevSqueezed) && !isExpired) return true
      // 地上の相手は通り抜けられないので, 無敵でなければ跳んでかわされている
      const reason = wave.passReason ?? (isExpired || wave.interval === 0 ? 'expired' : 'air')
      events.push({ type: 'miss', side: wave.side, step: wave.step, reason })
      return false
    })
  }

  private addBox(box: Box): void {
    const isAdded = this.boxes.some(
      ({ kind, side, x, y }) => kind === box.kind && side === box.side && x === box.x && y === box.y,
    )
    if (this.isInField(box.x) && !isAdded) this.boxes.push(box)
  }

  /** 無敵の間は攻撃を受けないので出さない */
  private addHurtBoxes(): void {
    for (const side of SIDES) {
      const { x, air, invincible } = this.fighters[side]
      if (invincible === 0) this.addBox({ kind: 'hurt', side, x, y: air > 0 ? 1 : 0 })
    }
  }

  private getMeleeHits(
    actions: ActiveAction[][],
    isExecutingAttack: boolean[],
    events: BattleEvent[],
  ): Hit[] {
    const hits: Hit[] = []
    for (const side of SIDES) {
      const self = this.fighters[side]
      const target = other(side)
      const enemy = this.fighters[target]
      for (const action of actions[side].filter((a): a is MeleeAction => a.type === 'melee')) {
        const { step, airDamage = 0, punishDamage, isCrumple = false } = action
        const { rate, isWeak } = self.power
        events.push({ type: 'attack', side, step })
        for (let i = 1; i <= action.range; i++) {
          const x = self.x + self.facing * i
          this.addBox({ kind: 'hit', side, x, y: 0 })
          if (self.air > 0 || airDamage > 0) this.addBox({ kind: 'hit', side, x, y: 1 })
        }
        const isLow = self.air === 0 && enemy.air > 0
        const isPunish = isExecutingAttack[target]
        const base = isLow ? airDamage : isPunish ? (punishDamage ?? action.damage) : action.damage
        const damage = Math.round(base * rate)
        const isFar = Math.abs(enemy.x - self.x) > action.range
        if (isFar || damage === 0) {
          events.push({ type: 'miss', side, step, reason: isFar ? 'range' : 'air' })
          continue
        }
        hits.push({
          target,
          damage,
          dir: self.facing,
          melee: action,
          step,
          isWeak,
          isCrumple: isCrumple && isPunish,
        })
      }
    }
    return hits
  }

  private getWaveHits(prevX: number[], events: BattleEvent[]): Hit[] {
    const hits: Hit[] = []
    this.waves = this.waves.filter((wave) => {
      const target = other(wave.side)
      const enemy = this.fighters[target]
      const isPassing = enemy.x === wave.prevX && prevX[target] === wave.x
      // すれ違うときは, 相手のいるマスで当たったことにする
      this.addBox({ kind: 'hit', side: wave.side, x: isPassing ? enemy.x : wave.x, y: 0 })
      if (enemy.air > 0 || (enemy.x !== wave.x && !isPassing)) return true
      if (enemy.invincible > 0) {
        wave.passReason = enemy.isDodging ? 'dodge' : 'invincible'
        return true
      }
      if (enemy.reflectStep !== null) {
        this.reflect(wave, enemy.reflectStep, events)
        return true
      }
      const { damage, dir, step, isWeak } = wave
      hits.push({ target, damage, dir, melee: null, step, isWeak, isCrumple: false })
      return false
    })
    return hits
  }

  /** 弾の持ち主と向きを変える. 設置された弾も, はね返すと進む */
  private reflect(wave: Wave, step: number, events: BattleEvent[]): void {
    events.push({ type: 'miss', side: wave.side, step: wave.step, reason: 'reflect' })
    const side = other(wave.side)
    Object.assign(wave, { side, step, dir: -wave.dir, prevX: wave.x, age: 0, life: Infinity })
    Object.assign(wave, { interval: Math.max(1, wave.interval), isWeak: false, passReason: null })
    events.push({ type: 'reflect', side }, { type: 'attack', side, step })
  }

  private applyHits(hits: Hit[], events: BattleEvent[]): void {
    const counters: Hit[] = []
    const landed = hits.filter((hit) => this.applyHit(hit, counters, events))
    // 当て身の反撃は, 同時に出た攻撃がすべて終わってから当てる
    for (const counter of counters) {
      const { x, air } = this.fighters[counter.target]
      const side = other(counter.target)
      this.addBox({ kind: 'hit', side, x, y: air > 0 ? 1 : 0 })
      events.push({ type: 'attack', side, step: counter.step })
      if (this.applyHit(counter, null, events)) landed.push(counter)
    }
    this.knockBack(landed, events)
    if (landed.filter(({ melee }) => melee?.isSwap).length === 1) {
      const [a, b] = this.fighters
      ;[a.x, b.x] = [b.x, a.x]
      this.faceEachOther()
    }
  }

  /** 攻撃を 1 つ当てる. 防がれずに当たれば true を返す. counters が null なら, パリィでは防げない */
  private applyHit(hit: Hit, counters: Hit[] | null, events: BattleEvent[]): boolean {
    const { target: side, damage, dir, melee, step, isWeak, isCrumple } = hit
    const isThrow = melee?.isThrow ?? false
    const attacker = other(side)
    const fighter = this.fighters[side]
    const enemy = this.fighters[attacker]
    if (fighter.invincible > 0) {
      const reason = fighter.isDodging ? 'dodge' : 'invincible'
      events.push({ type: 'miss', side: attacker, step, reason })
      return false
    }
    if (fighter.parry && counters && !isThrow) {
      const { parry } = fighter
      events.push({ type: 'miss', side: attacker, step, reason: 'parry' }, { type: 'parry', side })
      if (!melee) return false
      if (parry.damage > 0) {
        const base = { target: attacker, damage: parry.damage, step: parry.step, melee: COUNTER_MELEE }
        counters.push({ ...base, dir: dir === 1 ? -1 : 1, isWeak: false, isCrumple: false })
      } else {
        interrupt(enemy)
        enemy.stun = Math.max(enemy.stun, parry.stun)
      }
      return false
    }
    if (!isThrow && fighter.isGuarding && fighter.guard > 0 && fighter.facing !== dir) {
      fighter.guard = Math.max(0, fighter.guard - (melee?.guardDamage ?? 1))
      if (fighter.guard === 0) fighter.guardRecovery = GUARD_RECOVERY
      events.push({ type: fighter.guard === 0 ? 'guardBreak' : 'guard', side, step })
      return false
    }
    if (!isThrow && fighter.armor > 0) {
      const amount = Math.round(damage * ARMOR_RATE)
      fighter.armor--
      fighter.hp = Math.max(0, fighter.hp - amount)
      events.push({ type: 'armor', side, step, amount })
      return false
    }
    const stun = isCrumple ? CRUMPLE_STUN : (melee?.stun ?? STUN)
    fighter.hp = Math.max(0, fighter.hp - damage)
    fighter.stun = Math.max(fighter.stun, stun)
    fighter.invincible = isCrumple ? CRUMPLE_INVINCIBLE : Math.max(INVINCIBLE, stun + 1)
    fighter.air = 0
    fighter.isGuarding = false
    fighter.armor = 0
    fighter.isCharged = false
    enemy.hasLanded = true
    // 実行中の名辞は中断して, 次の名辞に進む
    const { cursor, program } = fighter
    if (cursor.letter > 0) {
      const { word } = program[cursor.step]
      const isPending = word.actions.slice(cursor.letter).some((action) => action !== null)
      if (word.kind === 'attack' && isPending) events.push({ type: 'interrupt', side, step: cursor.step })
    }
    interrupt(fighter)
    events.push({ type: 'hit', side, step, amount: damage, isWeak, isThrow, isCrumple })
    return true
  }

  /** 当たった相手を動かす. 左右で差が出ないよう, 両者を 1 マスずつ同時に動かす */
  private knockBack(hits: Hit[], events: BattleEvent[]): void {
    const pushes = hits
      .filter(({ melee }) => !melee?.isSwap)
      .map((hit) => ({ ...hit, push: hit.melee?.push ?? 1 }))
    const wallHits = new Set<Side>()
    const max = Math.max(0, ...pushes.map(({ push }) => Math.abs(push)))
    for (let i = 0; i < max; i++) {
      const from = this.fighters.map(({ x }) => x)
      const to = [...from]
      const pushedBack: Hit[] = []
      for (const hit of pushes) {
        if (Math.abs(hit.push) <= i) continue
        const { target, dir, push, melee } = hit
        const x = to[target] + dir * Math.sign(push)
        if (this.isInField(x)) {
          to[target] = x
          continue
        }
        if (melee?.isCrumple) {
          if (!wallHits.has(target)) events.push({ type: 'wallHit', side: target })
          wallHits.add(target)
          this.fighters[target].stun = CRUMPLE_STUN
          this.fighters[target].invincible = CRUMPLE_INVINCIBLE
        }
        if (i === 0 && melee) pushedBack.push(hit)
      }
      const isSwapped = to[0] === from[1] && to[1] === from[0]
      const isBlocked = to[0] === to[1] || isSwapped
      SIDES.forEach((side) => (this.fighters[side].x = isBlocked ? from[side] : to[side]))
      for (const { target, dir } of pushedBack) {
        // 壁際では, 殴った側が押し戻される
        const enemy = this.fighters[other(target)]
        const x = enemy.x - dir
        if (this.isInField(x) && x !== this.fighters[target].x) enemy.x = x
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

/** このフレームの動作に合わせて, 攻撃を受けたときの構えを決める */
function setStance(fighter: Fighter, actions: ActiveAction[]): void {
  fighter.isGuarding = actions.some(({ type }) => type === 'guard')
  fighter.isDodging = actions.some(
    (action) => action.type === 'dodge' || ('isSafe' in action && action.isSafe),
  )
  if (fighter.isDodging) fighter.invincible = Math.max(fighter.invincible, 1)
  fighter.parry = actions.find((action): action is ParryAction => action.type === 'parry') ?? null
  fighter.reflectStep = actions.find(({ type }) => type === 'reflect')?.step ?? null
  for (const action of actions) {
    if (action.type !== 'armor') continue
    fighter.armor = action.hits
    fighter.armorTime = action.time
  }
}

/** 攻撃を出し始める. 威力の倍率は, 1 つの名辞の間は変わらない */
function startAttack(fighter: Fighter, wordId: string): void {
  const isWeak = fighter.lastAttack === wordId
  const rate = (isWeak ? REPEAT_RATE : 1) * (fighter.isCharged ? CHARGE_RATE : 1)
  fighter.power = { rate, isWeak }
  fighter.lastAttack = wordId
  fighter.isCharged = false
  fighter.hasLanded = false
}

/** 実行中の名辞を中断して, 次の名辞に進む */
function interrupt(fighter: Fighter): void {
  if (fighter.cursor.letter > 0) nextStep(fighter)
}

function tickTimers(fighter: Fighter): void {
  fighter.air = Math.max(0, fighter.air - 1)
  fighter.stun = Math.max(0, fighter.stun - 1)
  fighter.invincible = Math.max(0, fighter.invincible - 1)
  fighter.armorTime = Math.max(0, fighter.armorTime - 1)
  if (fighter.armorTime === 0) fighter.armor = 0
  if (fighter.guardRecovery > 0 && --fighter.guardRecovery === 0) fighter.guard = MAX_GUARD
}

function nextStep(fighter: Fighter): void {
  fighter.cursor.step = (fighter.cursor.step + 1) % fighter.program.length
  fighter.cursor.letter = 0
}
