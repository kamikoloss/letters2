import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { WORDS, getPhases } from '../game/words'

// 名辞を調整したときに SPEC.md の直し忘れに気づけるようにする
const rows = readFileSync('SPEC.md', 'utf8')
  .split('\n')
  .filter((line) => /^\| [A-Z]+ /.test(line))
  .map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  )

it('SPEC.md の名辞の表が実装と一致する', () => {
  const actual = rows.map(([letters, , id, meaning, , price, length, frames, effect]) => ({
    head: [letters, id, meaning, price, length, frames],
    damages: [...effect.matchAll(/(\d+) ダメージ/g)].map(([, n]) => Number(n)),
  }))
  const expected = WORDS.map((word) => {
    const phases = getPhases(word)
    const [first, last] = [phases.indexOf('active') + 1, phases.lastIndexOf('active') + 1]
    const damages = word.actions.flatMap((action) => {
      if (action?.type === 'wave') return [action.damage]
      if (action?.type === 'melee') return [action.damage, action.airDamage, action.punishDamage]
      if (action?.type === 'parry') return [action.damage]
      return []
    })
    const frames = first === last ? `${first}` : `${first}-${last}`
    return {
      head: [
        word.letters,
        `\`${word.id}\``,
        word.meaning,
        `${word.price}`,
        `${word.letters.length}F`,
        frames,
      ],
      // 連打や当て身のように同じ威力が続くものは, 1 回だけ書く
      damages: [...new Set(damages.filter((n) => n))],
    }
  })
  expect(actual).toEqual(expected)
})
