import { Battle, type BattleResult, type MissReason, type Side } from './battle'
import type { PlacedPiece } from './board'
import { getLabel, getWord, type Word } from './words'

/** 攻撃が通らなかった理由 */
export type FailReason = MissReason | 'guard' | 'armor' | 'clash' | 'interrupt'

/** 攻撃の名辞 1 種類分の記録. 同じ名辞が複数あれば合算する */
export interface AttackStats {
  word: Word
  /** 出そうとした回数. 出る前に中断されたものも含む */
  tries: number
  hits: number
  damage: number
  /** 同じ攻撃の連続で威力が落ちた命中の数 */
  weakHits: number
  fails: Partial<Record<FailReason, number>>
}

export interface Reason {
  text: string
  /** 次に試すこと */
  hint: string
}

export interface Analysis {
  result: BattleResult
  isKo: boolean
  /** [あなた, 相手] が与えたダメージ */
  damages: [number, number]
  attacks: [AttackStats[], AttackStats[]]
  /** 勝因か敗因. 引き分けのときは勝ちきれなかった原因 */
  causes: Reason[]
  /** 勝ったときの, 次に直すとよいところ */
  issue: Reason | null
}

export const FAIL_LABEL: Record<FailReason, string> = {
  range: '届かない',
  air: '跳んでかわされた',
  invincible: '無敵中だった',
  dodge: '回避された',
  waveLeft: '前の弾が残っていた',
  expired: '踏まれずに消えた',
  parry: '受け流された',
  reflect: 'はね返された',
  armor: '受け止められた',
  guard: 'ガードされた',
  clash: '相殺された',
  interrupt: '出る前に止められた',
}

const name = (id: string) => getLabel(getWord(id))

const FAIL_HINT: Record<FailReason, string> = {
  range: `攻撃の前に ${name('go')} や ${name('dash')} を置いて近づくか、${name('near')} の次に置いて近いときだけ出す`,
  air: `近づいて、${name('air')} の次に置いた ${name('upper')} で跳んだ相手を落とす`,
  invincible: '攻撃と攻撃の間に移動やガードを挟み、当たる時間をずらす',
  dodge: '攻撃を出す時間をずらして、回避が終わった隙に当てる',
  waveLeft: '同じ弾の間に別の攻撃や移動を挟む',
  expired: `相手が近づいてくる場所に置く。${name('hook')} で引き寄せてもよい`,
  parry: `${name('grab')} で投げるか、${name('fake')} で誘ってから攻撃する`,
  reflect: '弾を減らし、近づいて直接攻撃する',
  armor: `${name('grab')} で投げるか、${name('combo')} で受け止めきれない回数を当てる`,
  guard: `${name('grab')} で投げるか、${name('smash')} や ${name('combo')} でガードを切る`,
  clash: `弾を減らし、${name('hop')} で跳び越えて近づく`,
  interrupt: `${name('read')} の次に ${name('guard')} を置き、相手の攻撃を防いでから出す`,
}

const REPEAT_HINT = '同じ攻撃が続かないように、別の攻撃を間に置く'

/** 戦闘を最後まで進めて, 結果の原因を調べる */
export function analyzeBattle(you: readonly PlacedPiece[], enemy: readonly PlacedPiece[]): Analysis {
  const battle = new Battle(you, enemy)
  const stats: [Map<string, AttackStats>, Map<string, AttackStats>] = [new Map(), new Map()]
  const damages: [number, number] = [0, 0]

  const get = (side: Side, step: number) => {
    const { word } = battle.fighters[side].program[step]
    let entry = stats[side].get(word.id)
    if (!entry) {
      entry = { word, tries: 0, hits: 0, damage: 0, weakHits: 0, fails: {} }
      stats[side].set(word.id, entry)
    }
    return entry
  }
  const fail = (side: Side, step: number, reason: FailReason) => {
    const { fails } = get(side, step)
    fails[reason] = (fails[reason] ?? 0) + 1
  }

  // 一度も出番がなかった攻撃も, 0 回として内訳に出す
  for (const side of [0, 1] as const) {
    battle.fighters[side].program.forEach(({ word }, step) => {
      if (word.kind === 'attack') get(side, step)
    })
  }

  while (!battle.result) {
    const hp = battle.fighters.map((fighter) => fighter.hp)
    for (const event of battle.step()) {
      if (event.type === 'squeeze') continue
      const attacker: Side = event.side === 0 ? 1 : 0
      switch (event.type) {
        case 'attack':
          get(event.side, event.step).tries++
          break
        case 'hit': {
          // 残り体力を超えた分は数えない
          const damage = Math.min(event.amount, hp[event.side])
          hp[event.side] -= damage
          damages[attacker] += damage
          const entry = get(attacker, event.step)
          entry.hits++
          entry.damage += damage
          if (event.isWeak) entry.weakHits++
          break
        }
        case 'guard':
        case 'guardBreak':
          fail(attacker, event.step, 'guard')
          break
        case 'armor': {
          const damage = Math.min(event.amount, hp[event.side])
          hp[event.side] -= damage
          damages[attacker] += damage
          get(attacker, event.step).damage += damage
          fail(attacker, event.step, 'armor')
          break
        }
        case 'clash':
          event.steps.forEach((step, side) => fail(side as Side, step, 'clash'))
          break
        case 'miss':
          if (event.reason === 'waveLeft') get(event.side, event.step).tries++
          fail(event.side, event.step, event.reason)
          break
        case 'interrupt':
          get(event.side, event.step).tries++
          fail(event.side, event.step, 'interrupt')
          break
      }
    }
  }

  const attacks = stats.map((map) => [...map.values()].sort((a, b) => b.damage - a.damage)) as [
    AttackStats[],
    AttackStats[],
  ]
  const { result } = battle
  const [yours, enemys] = attacks
  const [maxHp, enemyMaxHp] = battle.fighters.map((fighter) => fighter.maxHp)
  const causes: (Reason | null)[] = []
  let issue: Reason | null = null
  if (result === 'win') {
    // 相手の失敗への助言は, 自分には当てはまらないので出さない
    const failure = getFailure(enemys)
    causes.push(getBestAttack(yours), failure && { text: `相手の ${failure.text}`, hint: '' })
    issue = getFailure(yours)
  } else {
    causes.push(getWorstDamage(enemys))
    if (result === 'lose' && damages[0] >= damages[1] && maxHp < enemyMaxHp) {
      causes.push({
        text: `与えたダメージでは負けていないが、最大体力が ${enemyMaxHp - maxHp} 低い`,
        hint: '名辞を増やすか、文字数の多い名辞に替えて体力を上げる',
      })
    }
    causes.push(getFailure(yours) ?? getShortage(yours, enemys))
  }
  return {
    result,
    isKo: battle.fighters.some(({ hp }) => hp === 0),
    damages,
    attacks,
    causes: causes.filter((cause) => cause !== null).slice(0, 2),
    issue,
  }
}

function getBestAttack([best]: AttackStats[]): Reason | null {
  if (!best || best.damage === 0) return null
  return { text: `${getLabel(best.word)} が ${best.hits} 回当たり、${best.damage} ダメージ`, hint: '' }
}

/** 一番多くダメージを受けた攻撃と, その防ぎ方 */
function getWorstDamage([worst]: AttackStats[]): Reason | null {
  if (!worst || worst.damage === 0) return null
  const { word, hits, damage } = worst
  return {
    text: `相手の ${getLabel(word)} に ${hits} 回当たり、${damage} ダメージを受けた`,
    hint: getDefenseHint(word),
  }
}

function getDefenseHint({ id, actions }: Word): string {
  if (id === 'counter') return `当て身は投げに弱い。${name('near')} の次に ${name('grab')} を置く`
  if (id === 'mirror') return 'はね返される弾を減らし、近づいて直接攻撃する'
  if (actions.some((action) => action?.type === 'wave')) {
    return `${name('ball')} の次に ${name('jump')} や ${name('mirror')} を置いて、弾をよけるかはね返す`
  }
  if (actions.some((action) => action?.type === 'melee' && action.isThrow)) {
    return `投げはガードできない。${name('near')} の次に ${name('flip')} や ${name('back')} を置いてよける`
  }
  return `${name('read')} の次に ${name('guard')} や ${name('parry')} を置いて、攻撃を防ぐ`
}

/** 通らなかった攻撃のうち, 一番多くダメージを損した理由 */
function getFailure(attacks: AttackStats[]): Reason | null {
  let worst: { loss: number; reason: Reason } | null = null
  const suggest = (loss: number, reason: Reason) => {
    if (loss > (worst?.loss ?? 0)) worst = { loss, reason }
  }
  for (const { word, tries, hits, weakHits, fails } of attacks) {
    const power = getPower(word)
    for (const [key, count] of Object.entries(fails)) {
      // たまたま 1 回外れただけのものは, 原因として扱わない
      if (count < 2 && count < tries / 2) continue
      const reason = key as FailReason
      suggest(count * power, {
        text: `${getLabel(word)} が ${tries} 回中 ${count} 回、${FAIL_LABEL[reason]}`,
        hint: FAIL_HINT[reason],
      })
    }
    if (weakHits >= 2) {
      suggest((weakHits * power) / 2, {
        text: `${getLabel(word)} の命中 ${hits} 回中 ${weakHits} 回が、連続のため威力半減`,
        hint: REPEAT_HINT,
      })
    }
  }
  return (worst as { reason: Reason } | null)?.reason ?? null
}

/** 攻撃は通っているのに負けたとき */
function getShortage(yours: AttackStats[], enemys: AttackStats[]): Reason {
  const count = (attacks: AttackStats[]) => attacks.reduce((sum, { tries }) => sum + tries, 0)
  const [tries, enemyTries] = [count(yours), count(enemys)]
  if (yours.length === 0) {
    return { text: '攻撃の名辞が盤面にない', hint: `${name('jab')} や ${name('punch')} などの赤い名辞を置く` }
  }
  if (tries === 0) {
    return {
      text: '攻撃を一度も出せなかった',
      hint: '攻撃の直前にある条件を外すか、攻撃を上の段に置く',
    }
  }
  if (tries < enemyTries) {
    return {
      text: `攻撃の回数が ${tries} 回で、相手の ${enemyTries} 回より少ない`,
      hint: '攻撃を増やすか、同じ文字を重ねて 1 周を短くする',
    }
  }
  return {
    text: '攻撃は通っているが、威力が足りない',
    hint: `${name('punch')} や ${name('upper')} など強い攻撃に替える`,
  }
}

function getPower({ actions }: Word): number {
  return Math.max(0, ...actions.map((action) => (action && 'damage' in action ? action.damage : 0)))
}

/** 次の準備画面に出す, 次に試すこと. 同じ内容は 1 つにまとめる */
export function getHints({ causes, issue }: Analysis): string[] {
  return [...new Set([...causes, issue].map((reason) => reason?.hint ?? '').filter((hint) => hint !== ''))]
}

/** 攻撃が通らなかった理由を, 多い順に並べた文 */
export function describeFails({ fails }: AttackStats): string {
  return Object.entries(fails)
    .sort(([, a], [, b]) => b - a)
    .map(([reason, count]) => `${FAIL_LABEL[reason as FailReason]} ${count}`)
    .join('、')
}
