import { describe, expect, it } from 'vitest'
import { analyzeBattle, getHints } from '../game/analysis'
import { Battle } from '../game/battle'
import type { PlacedPiece } from '../game/board'
import { createBotBoard } from '../game/opponent'
import { createRng } from '../game/rng'

const put = (uid: number, wordId: string, x: number, y: number): PlacedPiece => ({
  uid,
  wordId,
  x,
  y,
  rot: 0,
})
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

describe('勝因と敗因', () => {
  it('近づかずに殴ると, 届かないことが敗因になる', () => {
    const analysis = analyzeBattle([put(1, 'jab', 0, 0)], [put(1, 'wave', 0, 0)])
    expect(analysis.result).toBe('lose')
    expect(analysis.causes[0].text).toContain('相手の KIKO (波動) に')
    expect(analysis.causes[1].text).toMatch(/^UTI \(小パンチ\) が .*届かない$/)
    expect(getHints(analysis)).toHaveLength(2)
  })
  it('勝ったときは, 当てた攻撃と相手の失敗を勝因にする', () => {
    const analysis = analyzeBattle([put(1, 'wave', 0, 0)], [put(1, 'jab', 0, 0)])
    expect(analysis.result).toBe('win')
    expect(analysis.causes[0].text).toMatch(/^KIKO \(波動\) が/)
    expect(analysis.causes[1].text).toMatch(/^相手の UTI \(小パンチ\) が .*届かない$/)
    // 相手への助言を, 自分への助言として出さない
    expect(getHints(analysis).join()).not.toContain('近づく')
  })
  it('攻撃の名辞がないと, それを指摘する', () => {
    const { causes } = analyzeBattle([put(1, 'go', 0, 0)], [put(1, 'wave', 0, 0)])
    expect(causes[1].text).toBe('攻撃の名辞が盤面にない')
  })
  it('どの戦闘でも, 結果と数字のつじつまが合う', () => {
    const rng = createRng(11)
    for (let i = 0; i < 60; i++) {
      const boards = [createBotBoard(1 + (i % 9), rng), createBotBoard(1 + (i % 9), rng)]
      const battle = new Battle(boards[0], boards[1])
      const analysis = analyzeBattle(boards[0], boards[1])
      expect(analysis.result).toBe(battle.finish())
      if (analysis.result === 'lose') expect(analysis.causes.length).toBeGreaterThan(0)
      battle.fighters.forEach((fighter, side) => {
        const attacks = analysis.attacks[1 - side]
        expect(analysis.damages[1 - side]).toBe(fighter.maxHp - fighter.hp)
        expect(sum(attacks.map(({ damage }) => damage))).toBe(fighter.maxHp - fighter.hp)
        const flying = battle.waves.filter((wave) => wave.side === 1 - side).length
        // 出した攻撃は, 飛んでいる途中の波動を除いて, 必ず命中か失敗のどちらかになる
        const settled = attacks.map(({ hits, fails }) => hits + sum(Object.values(fails)))
        expect(sum(settled) + flying).toBe(sum(attacks.map(({ tries }) => tries)))
      })
    }
  })
})
