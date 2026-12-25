// 迷路モード（#429）段階A: 迷路の生成、印刷パターンの割り当て、
// 条件プログラムの判定と、シミュレーター上での自動走行。
// 実機toioでの走行（段階B）は、接続（#40・#174）と位置情報パターンの
// 印刷（#31）の結論に従うため、ここでは扱わない。

export type MazeCellKind = 'wall' | 'path' | 'start' | 'goal'

/** 印刷するパターンの種類。壁は「止まる」、通路は「まっすぐ進む」 */
export type MazePattern = 'stop' | 'straight' | 'start' | 'goal'

export interface Maze {
  cols: number
  rows: number
  cells: MazeCellKind[][]
  start: { x: number; y: number }
  goal: { x: number; y: number }
}

export type MazeAction = 'straight' | 'turn-right' | 'turn-left' | 'stop'
export type MazeCondition = 'bump' | 'right-open' | 'goal'

/** 条件プログラム。「もし〜したら、〜する」の組み合わせ */
export interface MazeProgram {
  /** ぶつかった（止まるパターンに当たった）ときの動作 */
  onBump: MazeAction
  /** 右側が開いていた（通路だった）ときの動作 */
  onRightOpen: MazeAction
  /** ゴールに着いたときの動作 */
  onGoal: MazeAction
}

// 既定は右手の法則（右が開いていれば右へ、ぶつかれば左へ）で、迷路を抜けられる
export const DEFAULT_MAZE_PROGRAM: MazeProgram = { onBump: 'turn-left', onRightOpen: 'turn-right', onGoal: 'stop' }

export const MAZE_ACTION_LABELS: Record<MazeAction, string> = {
  straight: 'まっすぐ進む',
  'turn-right': '右へ90度回転',
  'turn-left': '左へ90度回転',
  stop: '止まる',
}

export const MAZE_CONDITION_LABELS: Record<MazeCondition, string> = {
  bump: 'ぶつかったら',
  'right-open': '右が開いていたら',
  goal: 'ゴールに着いたら',
}

/** 向き。0=東、1=南、2=西、3=北（画面の y は下向き） */
export type MazeDirection = 0 | 1 | 2 | 3

const DELTAS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
]

/** 種から決まる乱数（同じ種なら、同じ迷路） */
function seededRandom(seed: number): () => number {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

/**
 * 迷路を作る。掘り進み法で、通路がすべてつながる迷路にする。
 * cols・rows は奇数にそろえる（外周は壁、スタートは左上、ゴールは右下）。
 */
export function generateMaze(seed: number, cols = 13, rows = 9): Maze {
  const width = cols % 2 === 0 ? cols + 1 : cols
  const height = rows % 2 === 0 ? rows + 1 : rows
  const cells: MazeCellKind[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => 'wall' as MazeCellKind),
  )
  const random = seededRandom(seed)
  const stack = [{ x: 1, y: 1 }]
  cells[1][1] = 'path'
  while (stack.length > 0) {
    const current = stack[stack.length - 1]
    const candidates = DELTAS.map((d) => ({ x: current.x + d.x * 2, y: current.y + d.y * 2 }))
      .filter((p) => p.x > 0 && p.y > 0 && p.x < width - 1 && p.y < height - 1 && cells[p.y][p.x] === 'wall')
    if (candidates.length === 0) {
      stack.pop()
      continue
    }
    const next = candidates[Math.floor(random() * candidates.length)]
    cells[(current.y + next.y) / 2][(current.x + next.x) / 2] = 'path'
    cells[next.y][next.x] = 'path'
    stack.push(next)
  }
  const start = { x: 1, y: 1 }
  const goal = { x: width - 2, y: height - 2 }
  cells[start.y][start.x] = 'start'
  cells[goal.y][goal.x] = 'goal'
  return { cols: width, rows: height, cells, start, goal }
}

/** セルに印刷するパターン。壁は止まるパターン、通路はまっすぐ進むパターン */
export function patternForCell(kind: MazeCellKind): MazePattern {
  if (kind === 'wall') return 'stop'
  if (kind === 'start') return 'start'
  if (kind === 'goal') return 'goal'
  return 'straight'
}

/** 印刷データ。迷路の全セル分のパターンを、行ごとに返す */
export function printPatterns(maze: Maze): MazePattern[][] {
  return maze.cells.map((row) => row.map(patternForCell))
}

export interface MazeFrame {
  x: number
  y: number
  direction: MazeDirection
  /** このフレームで起きたこと */
  event: 'start' | 'move' | 'bump' | 'turn' | 'goal' | 'stop'
}

export interface MazeRunResult {
  reachedGoal: boolean
  /** 止まった理由 */
  reason: 'goal' | 'stopped' | 'blocked' | 'max-steps'
  steps: number
  bumps: number
  /** 1手0.5秒として数えた、かかった時間（秒） */
  seconds: number
  frames: MazeFrame[]
}

export const MAZE_STEP_SECONDS = 0.5

function cellAt(maze: Maze, x: number, y: number): MazeCellKind {
  if (x < 0 || y < 0 || x >= maze.cols || y >= maze.rows) return 'wall'
  return maze.cells[y][x]
}

const turn = (direction: MazeDirection, action: MazeAction): MazeDirection => {
  if (action === 'turn-right') return ((direction + 1) % 4) as MazeDirection
  if (action === 'turn-left') return ((direction + 3) % 4) as MazeDirection
  return direction
}

interface MazeState {
  x: number
  y: number
  direction: MazeDirection
  bumps: number
}

/** 回転して、進めるならそのまま1セル進む */
function turnAndMove(maze: Maze, state: MazeState, action: MazeAction): void {
  state.direction = turn(state.direction, action)
  const delta = DELTAS[state.direction]
  if (cellAt(maze, state.x + delta.x, state.y + delta.y) !== 'wall') {
    state.x += delta.x
    state.y += delta.y
  }
}

type StepOutcome = { frame: MazeFrame; done?: MazeRunResult['reason'] }

/** 1手進める。条件は、ゴール、右が開いている、ぶつかった、の順に判定する */
function stepMaze(maze: Maze, program: MazeProgram, state: MazeState): StepOutcome {
  const frame = (event: MazeFrame['event']): MazeFrame => ({ x: state.x, y: state.y, direction: state.direction, event })
  if (state.x === maze.goal.x && state.y === maze.goal.y) return { frame: frame('goal'), done: 'goal' }
  const right = DELTAS[(state.direction + 1) % 4]
  if (cellAt(maze, state.x + right.x, state.y + right.y) !== 'wall' && program.onRightOpen !== 'straight') {
    if (program.onRightOpen === 'stop') return { frame: frame('stop'), done: 'stopped' }
    turnAndMove(maze, state, program.onRightOpen)
    return { frame: frame('turn') }
  }
  const delta = DELTAS[state.direction]
  if (cellAt(maze, state.x + delta.x, state.y + delta.y) === 'wall') {
    state.bumps += 1
    if (program.onBump === 'stop') return { frame: frame('stop'), done: 'stopped' }
    if (program.onBump === 'straight') return { frame: frame('bump'), done: 'blocked' }
    turnAndMove(maze, state, program.onBump)
    return { frame: frame('bump') }
  }
  state.x += delta.x
  state.y += delta.y
  return { frame: frame('move') }
}

/**
 * 条件プログラムに従って、シミュレーター上で自動走行する。
 * 通路ではまっすぐ進み、壁（止まるパターン）に当たったら、
 * プログラムした動作を実行する。ゴールでは止まって終わる。
 */
export function simulateMaze(maze: Maze, program: MazeProgram, maxSteps = 1000): MazeRunResult {
  const state: MazeState = { x: maze.start.x, y: maze.start.y, direction: 0, bumps: 0 }
  const frames: MazeFrame[] = [{ x: state.x, y: state.y, direction: state.direction, event: 'start' }]
  const finish = (reason: MazeRunResult['reason']): MazeRunResult => ({
    reachedGoal: reason === 'goal',
    reason,
    steps: frames.length - 1,
    bumps: state.bumps,
    seconds: (frames.length - 1) * MAZE_STEP_SECONDS,
    frames,
  })
  for (let step = 0; step < maxSteps; step += 1) {
    const outcome = stepMaze(maze, program, state)
    frames.push(outcome.frame)
    if (outcome.done) return finish(outcome.done)
  }
  return finish('max-steps')
}
