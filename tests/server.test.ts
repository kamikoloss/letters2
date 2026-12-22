import { describe, expect, it } from 'vitest'
import app from '../server/src/index'

const headers = { 'Content-Type': 'application/json' }

function createKv() {
  const map = new Map<string, { value: string; metadata: unknown }>()
  return {
    map,
    list: async ({ prefix, limit }: { prefix: string; limit: number }) => ({
      keys: [...map]
        .filter(([name]) => name.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(0, limit)
        .map(([name, { metadata }]) => ({ name, metadata })),
    }),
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
