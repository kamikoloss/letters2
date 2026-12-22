import { hc } from 'hono/client'
import { isValidBoard, type PlacedPiece } from '../../game/board'
import type { AppType } from '../../server/src/index'

const TIMEOUT = 2500

// 型はサーバーの実装から共有する. import type なのでサーバーのコードは含まれない
const client = hc<AppType>('/')

/**
 * サーバーから対戦相手の盤面をもらう
 *
 * 相手がいないときや通信できないときは null を返す (呼び出し側でボットなどに切り替える)
 */
export async function fetchOpponentBoard(
  runId: string,
  round: number,
  board: PlacedPiece[],
): Promise<PlacedPiece[] | null> {
  try {
    const res = await client.api.match.$post(
      { json: { runId, round, board } },
      { init: { signal: AbortSignal.timeout(TIMEOUT) } },
    )
    if (!res.ok) return null
    const { board: opponent } = await res.json()
    return opponent && isValidBoard(opponent) ? opponent : null
  } catch {
    return null
  }
}
