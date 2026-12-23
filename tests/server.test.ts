import { describe, expect, it, vi } from 'vitest'
import app from '../server/src/index'

const headers = { 'Content-Type': 'application/json' }

function createKv() {
  const map = new Map<string, { value: string; metadata: unknown }>()
  return {
    map,
    list: async ({ prefix = '', limit = 1000 }) => {
      const keys = [...map]
        .filter(([name]) => name.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, { metadata }]) => ({ name, metadata }))
      return { keys: keys.slice(0, limit), list_complete: keys.length <= limit }
    },
    get: async (name: string) => JSON.parse(map.get(name)!.value),
    put: async (name: string, value: string, { metadata }: { metadata: unknown }) =>
      void map.set(name, { value, metadata }),
  }
}

const match = (GHOSTS: ReturnType<typeof createKv>, body: object) =>
  app.request('/api/match', { method: 'POST', headers, body: JSON.stringify(body) }, { GHOSTS })

const board = [{ uid: 1, wordId: 'jab', rot: 0, x: 0, y: 0 }]

describe('POST /api/match', () => {
  it('同じラウンドの他人の盤面を返し, 自分とは当たらない', async () => {
    const kv = createKv()
    expect(await (await match(kv, { runId: 'a', round: 1, board })).json()).toEqual({ board: null })
    expect(await (await match(kv, { runId: 'a', round: 1, board })).json()).toEqual({ board: null })
    expect(await (await match(kv, { runId: 'b', round: 10, board })).json()).toEqual({ board: null })
    expect(await (await match(kv, { runId: 'b', round: 1, board })).json()).toEqual({ board })
  })
  it('つづりを変える前の盤面とは当たらない', async () => {
    const kv = createKv()
    kv.map.set('1:0:x', { value: JSON.stringify(board), metadata: { runId: 'old' } })
    expect(await (await match(kv, { runId: 'a', round: 1, board })).json()).toEqual({ board: null })
  })
  it.each([
    ['空の盤面', { board: [] }],
    ['存在しない単語', { board: [{ ...board[0], wordId: 'xxx' }] }],
    ['はみ出し', { board: [{ ...board[0], x: 5 }] }],
    ['不正な回転', { board: [{ ...board[0], rot: 1.5 }] }],
    [
      '予算オーバー',
      {
        board: [0, 2, 4].flatMap((x, i) =>
          [0, 1].map((n) => ({ uid: i * 2 + n, wordId: n ? 'go' : 'upper', rot: 0, x, y: n * 4 })),
        ),
      },
    ],
    ['不正なラウンド', { round: 0 }],
    ['不正な ID', { runId: '<b>' }],
  ])('%s は拒否して保存しない', async (_, patch) => {
    const kv = createKv()
    expect((await match(kv, { runId: 'a', round: 1, board, ...patch })).status).toBe(400)
    expect(kv.map.size).toBe(0)
  })
  it('JSON でないリクエストは拒否する', async () => {
    const res = await app.request(
      '/api/match',
      { method: 'POST', headers, body: '{' },
      { GHOSTS: createKv() },
    )
    expect(res.status).toBe(400)
  })
})

describe('GET /api/history', () => {
  const getPlays = async (GHOSTS: ReturnType<typeof createKv>) =>
    (await app.request('/api/history', {}, { GHOSTS })).json()

  it('プレイごとにまとめて, 新しい順に返す', async () => {
    const kv = createKv()
    vi.useFakeTimers()
    try {
      for (const [time, runId, round] of [
        [1000, 'a', 1],
        [2000, 'b', 1],
        [3000, 'a', 2],
      ] as const) {
        vi.setSystemTime(time)
        await match(kv, { runId, round, board })
      }
    } finally {
      vi.useRealTimers()
    }
    expect(await getPlays(kv)).toEqual({
      plays: [
        { runId: 'a', round: 2, startedAt: 1000, lastAt: 3000 },
        { runId: 'b', round: 1, startedAt: 2000, lastAt: 2000 },
      ],
      isPartial: false,
    })
  })
  it('list は 1 回だけで, 最新 50 プレイまで返す', async () => {
    const kv = createKv()
    for (let i = 0; i < 1001; i++) {
      const desc = String(1e13 - i).padStart(13, '0')
      kv.map.set(`1:${desc}:x`, { value: '[]', metadata: { runId: `r${i}` } })
    }
    const list = vi.spyOn(kv, 'list')
    const { plays, isPartial } = await getPlays(kv)
    expect(list).toHaveBeenCalledTimes(1)
    expect(plays).toHaveLength(50)
    expect(plays[0].runId).toBe('r1000')
    expect(isPartial).toBe(true)
  })
})
