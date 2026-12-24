import { isValidLayout } from '../../game/board'

import { getBoardPrice, type Run } from '../../game/run'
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
    // なくなった名辞を含む保存データは捨てる
    const ids = [
      ...run.shop.filter((id) => id !== null),
      ...[...run.bench, ...run.board].map((p) => p.wordId),
    ]
    if (!ids.every(hasWord)) return null
    // 枠の番号がない古い保存データは, 左から順に入れる
    run.bench = run.bench.map((p, i) => ({ ...p, slot: p.slot ?? i }))
    // つづりや形が変わって正しく置けなくなった盤面は, 買値で払い戻す
    if (!isValidLayout(run.board)) {
      run.coins += getBoardPrice(run.board)
      run.board = []
    }
    return run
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
