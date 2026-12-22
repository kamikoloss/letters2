import { isValidBoard } from '../../game/board'

import type { Run } from '../../game/run'
import { hasWord } from '../../game/words'

// データ構造を変えたときは末尾の番号を上げる (古い保存データは読まれなくなる)
const DEBUG_KEY = 'letters2:debug:1'
const RUN_KEY = 'letters2:run:2'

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

/** 戦闘画面のデバッグ表示の設定 */
export function loadDebug(): boolean {
  return read<boolean>(DEBUG_KEY) === true
}

export function saveDebug(isDebug: boolean): void {
  write(DEBUG_KEY, isDebug)
}
