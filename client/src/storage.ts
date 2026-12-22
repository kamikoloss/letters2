import { isValidBoard } from '../../game/board'

import type { Ghost } from '../../game/opponent'
import type { Run } from '../../game/run'
import { hasWord } from '../../game/words'

// データ構造を変えたときは末尾の番号を上げる (古い保存データは読まれなくなる)
const RUN_KEY = 'letters2:run:2'
const GHOSTS_KEY = 'letters2:ghosts:2'
const MAX_GHOSTS = 100

// プライベートモードなどで localStorage が使えなくても遊べるようにする
function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 保存できないだけなので無視する
  }
}

export function loadRun(): Run | null {
  const run = read<Run>(RUN_KEY)
  if (!run) return null
  try {
    // 単語の調整で無効になった保存データは捨てる
    const ids = [...run.shop.filter((id) => id !== null), ...run.bench.map((p) => p.wordId)]
    return ids.every(hasWord) && isValidBoard(run.board) ? run : null
  } catch {
    return null
  }
}

export function saveRun(run: Run | null): void {
  write(RUN_KEY, run)
}

export function loadGhosts(): Ghost[] {
  const ghosts = read<Ghost[]>(GHOSTS_KEY)
  if (!Array.isArray(ghosts)) return []
  return ghosts.filter((ghost) => {
    try {
      return isValidBoard(ghost.board)
    } catch {
      return false
    }
  })
}

export function saveGhost(ghost: Ghost): void {
  write(GHOSTS_KEY, [...loadGhosts(), ghost].slice(-MAX_GHOSTS))
}
