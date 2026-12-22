import { checkPlacement, getEffects, type PlacedPiece } from './board'
import { getWord, type Effect } from './words'

/** 1 秒あたりのステップ数 */
export const STEPS_PER_SECOND = 10
/** この秒数を過ぎると, 両者が毎秒増えていくダメージを受ける */
export const FATIGUE_START = 20
const FATIGUE_DAMAGE = 20

export type Side = 0 | 1
export type BattleResult = 'win' | 'lose' | 'draw'

export interface Unit {
  piece: PlacedPiece
  cooldown: number
  /** 溜まった時間 (0.1 秒単位). cooldown に達すると発動する */
  timer: number
  effects: Effect[]
  /** 交差している単語の uid */
  crosses: number[]
}

export interface Fighter {
  hp: number
  maxHp: number
  guard: number
  poison: number
  units: Unit[]
}

export interface AmountEvent {
  type: 'damage' | 'poison' | 'fatigue' | 'heal' | 'guard'
  side: Side
  amount: number
}

export type BattleEvent = { type: 'fire'; side: Side; uid: number } | AmountEvent

export function getMaxHp(round: number): number {
  return 500 + 200 * (round - 1)
}

function createFighter(board: readonly PlacedPiece[], maxHp: number): Fighter {
  return {
    hp: maxHp,
    maxHp,
    guard: 0,
    poison: 0,
    units: board.map((piece) => {
      const { crosses } = checkPlacement(board, piece)
      return {
        piece,
        cooldown: getWord(piece.wordId).cooldown,
        timer: 0,
        effects: getEffects(piece.wordId, crosses.length),
        crosses,
      }
    }),
  }
}

/**
 * オートバトル
 *
 * 乱数を使わないので, 同じ盤面同士なら必ず同じ結果になる.
 * 画面側は step() を時間に合わせて呼び, 状態をそのまま描画する.
 */
export class Battle {
  readonly fighters: [Fighter, Fighter]
  time = 0
  /** fighters[0] から見た結果. 決着前は null */
  result: BattleResult | null = null

  constructor(you: readonly PlacedPiece[], enemy: readonly PlacedPiece[], round: number) {
    const maxHp = getMaxHp(round)
    this.fighters = [createFighter(you, maxHp), createFighter(enemy, maxHp)]
  }

  step(): BattleEvent[] {
    if (this.result) return []
    this.time++
    const events: BattleEvent[] = []

    // 先に両者の発動する単語を確定させ, 左右で有利不利が出ないようにする
    const fired: { side: Side; unit: Unit }[] = []
    for (const side of [0, 1] as const) {
      for (const unit of this.fighters[side].units) {
        unit.timer++
        if (unit.timer < unit.cooldown) continue
        unit.timer = 0
        fired.push({ side, unit })
        events.push({ type: 'fire', side, uid: unit.piece.uid })
      }
    }
    // 防御 → 時間操作 → 攻撃 の順に, 種類ごとにまとめて処理する
    for (const kind of ['guard', 'heal', 'charge', 'slow', 'poison', 'attack'] as const) {
      for (const { side, unit } of fired) {
        for (const effect of unit.effects) {
          if (effect.kind === kind) this.apply(side, unit, effect, events)
        }
      }
    }

    if (this.time % STEPS_PER_SECOND === 0) this.everySecond(events)
    this.judge()
    return events
  }

  private apply(side: Side, unit: Unit, { kind, amount }: Effect, events: BattleEvent[]): void {
    const enemySide: Side = side === 0 ? 1 : 0
    const self = this.fighters[side]
    const enemy = this.fighters[enemySide]
    switch (kind) {
      case 'guard':
        self.guard += amount
        events.push({ type: 'guard', side, amount })
        break
      case 'heal': {
        const healed = Math.min(amount, self.maxHp - self.hp)
        self.hp += healed
        if (healed > 0) events.push({ type: 'heal', side, amount: healed })
        break
      }
      case 'charge':
        for (const other of self.units) {
          if (unit.crosses.includes(other.piece.uid)) other.timer += amount
        }
        break
      case 'slow':
        for (const other of enemy.units) other.timer = Math.max(0, other.timer - amount)
        break
      case 'poison':
        enemy.poison += amount
        break
      case 'attack': {
        const blocked = Math.min(enemy.guard, amount)
        enemy.guard -= blocked
        enemy.hp -= amount - blocked
        events.push({ type: 'damage', side: enemySide, amount })
        break
      }
    }
  }

  private everySecond(events: BattleEvent[]): void {
    const fatigueCount = this.time / STEPS_PER_SECOND - FATIGUE_START
    for (const side of [0, 1] as const) {
      const fighter = this.fighters[side]
      if (fighter.poison > 0) {
        fighter.hp -= fighter.poison
        events.push({ type: 'poison', side, amount: fighter.poison })
      }
      if (fatigueCount > 0) {
        const amount = FATIGUE_DAMAGE * fatigueCount
        fighter.hp -= amount
        events.push({ type: 'fatigue', side, amount })
      }
    }
  }

  private judge(): void {
    const [you, enemy] = this.fighters
    if (you.hp > 0 && enemy.hp > 0) return
    if (you.hp <= 0 && enemy.hp <= 0) this.result = 'draw'
    else if (enemy.hp <= 0) this.result = 'win'
    else this.result = 'lose'
    you.hp = Math.max(0, you.hp)
    enemy.hp = Math.max(0, enemy.hp)
  }

  /** 決着まで一気に進める */
  finish(): BattleResult {
    while (!this.result) this.step()
    return this.result
  }
}
