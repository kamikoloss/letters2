import type { KVNamespace } from '@cloudflare/workers-types'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { validator } from 'hono/validator'
import { isValidBoard, type PlacedPiece } from '../../game/board'
import { getBoardPrice, getMaxBoardPrice } from '../../game/run'

interface Bindings {
  GHOSTS: KVNamespace
}

interface GhostMetadata {
  runId: string
}

export interface MatchRequest {
  runId: string
  round: number
  board: PlacedPiece[]
}

/** 1 プレイ分の履歴 */
export interface Play {
  runId: string
  /** 最後に戦ったラウンド */
  round: number
  /** 最初と最後に「たたかう」を押した時刻 (ミリ秒) */
  startedAt: number
  lastAt: number
}

/** 記録を残す期間 (秒) */
const GHOST_TTL = 60 * 60 * 24 * 30
/** 対戦相手の候補にする最新の記録の数 */
const CANDIDATES = 100
const MAX_ROUND = 100

/** 新しい記録ほど先に並ぶキー. KV の list は辞書順で返る */
function createGhostKey(round: number): string {
  const desc = String(1e13 - Date.now()).padStart(13, '0')
  return `${round}:${desc}:${crypto.randomUUID().slice(0, 8)}`
}

function parseGhostKey(name: string): { round: number; time: number } {
  const [round, desc] = name.split(':')
  return { round: Number(round), time: 1e13 - Number(desc) }
}

/** 残っている記録をすべて読み, プレイごとにまとめて新しい順に返す */
async function listPlays(kv: KVNamespace): Promise<Play[]> {
  const plays = new Map<string, Play>()
  let cursor: string | undefined
  do {
    const page = await kv.list<GhostMetadata>({ cursor })
    for (const { name, metadata } of page.keys) {
      if (!metadata) continue
      const { runId } = metadata
      const { round, time } = parseGhostKey(name)
      const play = plays.get(runId) ?? { runId, round, startedAt: time, lastAt: time }
      play.round = Math.max(play.round, round)
      play.startedAt = Math.min(play.startedAt, time)
      play.lastAt = Math.max(play.lastAt, time)
      plays.set(runId, play)
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return [...plays.values()].sort((a, b) => b.lastAt - a.lastAt)
}

/** クライアントの値は信用せず, ルール上ありえる盤面だけを受け付ける */
function parseMatchRequest(body: unknown): MatchRequest | null {
  try {
    const { runId, round, board } = body as MatchRequest
    if (typeof runId !== 'string' || !/^[a-z0-9]{1,16}$/.test(runId)) return null
    if (!Number.isInteger(round) || round < 1 || round > MAX_ROUND) return null
    const pieces = board.map(({ uid, wordId, rot, x, y }) => ({ uid, wordId, rot, x, y }))
    const areIntegers = pieces.every((p) => [p.uid, p.rot, p.x, p.y].every(Number.isInteger))
    if (!areIntegers || pieces.some(({ rot }) => rot < 0 || rot > 3)) return null
    if (pieces.length === 0 || !isValidBoard(pieces)) return null
    if (getBoardPrice(pieces) > getMaxBoardPrice(round)) return null
    return { runId, round, board: pieces }
  } catch {
    return null
  }
}

const app = new Hono<{ Bindings: Bindings }>()
  /**
   * 対戦相手を探し, 自分の盤面を記録する
   *
   * 相手がいなければ board は null になる
   */
  .post(
    '/api/match',
    bodyLimit({ maxSize: 16 * 1024 }),
    validator('json', (body, c) => parseMatchRequest(body) ?? c.json({ error: 'invalid request' }, 400)),
    async (c) => {
      const { runId, round, board } = c.req.valid('json')
      const { keys } = await c.env.GHOSTS.list<GhostMetadata>({ prefix: `${round}:`, limit: CANDIDATES })
      const candidates = keys.filter(({ metadata }) => metadata?.runId !== runId)
      const key = candidates[Math.floor(Math.random() * candidates.length)]
      const opponent = key ? await c.env.GHOSTS.get<PlacedPiece[]>(key.name, 'json') : null

      const metadata: GhostMetadata = { runId }
      await c.env.GHOSTS.put(createGhostKey(round), JSON.stringify(board), {
        expirationTtl: GHOST_TTL,
        metadata,
      })
      return c.json({ board: opponent }, 200)
    },
  )
  /** だれかが遊んだ履歴 (デバッグ用) */
  .get('/api/history', async (c) => c.json({ plays: await listPlays(c.env.GHOSTS) }, 200))

/** クライアントの hc で使う API の型 */
export type AppType = typeof app

export default app
