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

/**
 * 半分ブロックの大きさで統一した迷路の寸法（#457）。
 * 壁の列・行は半分ブロック1つ分、通路の列・行は半分ブロック2つ分。
 * どのブロックも同じ正方形で、壁の厚さだけが通路の半分になる。
 */
const trackBlocks = (index: number): number => (index % 2 === 0 ? 1 : 2)

export interface MazeBlockSize {
  /** 横に並ぶ半分ブロックの数 */
  width: number
  /** 縦に並ぶ半分ブロックの数 */
  height: number
}

export function mazeBlockSize(maze: Maze): MazeBlockSize {
  const sum = (count: number) => Array.from({ length: count }, (_, i) => trackBlocks(i)).reduce((a, b) => a + b, 0)
  return { width: sum(maze.cols), height: sum(maze.rows) }
}

/** 印刷・表示する半分ブロックを、行ごとに返す。全ブロックが同じ大きさ */
export function mazeBlockPatterns(maze: Maze): MazePattern[][] {
  const blocks: MazePattern[][] = []
  maze.cells.forEach((row, y) => {
    const expanded = row.flatMap((kind, x) => Array.from({ length: trackBlocks(x) }, () => patternForCell(kind)))
    for (let i = 0; i < trackBlocks(y); i += 1) blocks.push([...expanded])
  })
  return blocks
}

/** セルの中心を、半分ブロック単位の連続座標で返す */
export function mazeCellCenter(x: number, y: number): { x: number; y: number } {
  const offset = (index: number) =>
    Array.from({ length: index }, (_, i) => trackBlocks(i)).reduce((a, b) => a + b, 0) + trackBlocks(index) / 2
  return { x: offset(x), y: offset(y) }
}

/** 連続座標での位置と向き。x・yは半分ブロック単位、angleDegは東を0度とする */
export interface MazePose {
  x: number
  y: number
  angleDeg: number
}

interface Point {
  x: number
  y: number
}

type TrajectorySegment =
  | { kind: 'line'; from: Point; to: Point; duration: number }
  | { kind: 'arc'; from: Point; control: Point; to: Point; duration: number }
  | { kind: 'turn'; at: Point; fromDeg: number; toDeg: number; duration: number }

export interface MazeTrajectory {
  durationSeconds: number
  segments: TrajectorySegment[]
  startPose: MazePose
  endPose: MazePose
}

const CRUISE_BLOCKS_PER_SECOND = 7
/** 角では速度を落とす。向きが急に変わらないようにする */
const CORNER_BLOCKS_PER_SECOND = 3
const CORNER_RADIUS_BLOCKS = 0.75
const TURN_SECONDS_PER_90_DEG = 0.35

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
const addScaled = (a: Point, d: Point, scale: number): Point => ({ x: a.x + d.x * scale, y: a.y + d.y * scale })
const lengthOf = (p: Point): number => Math.hypot(p.x, p.y)
const unit = (p: Point): Point => {
  const len = lengthOf(p) || 1
  return { x: p.x / len, y: p.y / len }
}
const angleOf = (p: Point): number => (Math.atan2(p.y, p.x) * 180) / Math.PI

/** 角度の差を -180〜180 度にそろえる */
function angleDelta(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180
}

function arcLength(from: Point, control: Point, to: Point): number {
  let total = 0
  let prev = from
  for (let i = 1; i <= 16; i += 1) {
    const t = i / 16
    const point = quadratic(from, control, to, t)
    total += lengthOf(sub(point, prev))
    prev = point
  }
  return total
}

function quadratic(from: Point, control: Point, to: Point, t: number): Point {
  const a = (1 - t) * (1 - t)
  const b = 2 * (1 - t) * t
  const c = t * t
  return { x: a * from.x + b * control.x + c * to.x, y: a * from.y + b * control.y + c * to.y }
}

interface Waypoints {
  points: Point[]
  /** その地点で止まって向く角度（無ければ undefined） */
  turnToDeg: Array<number | undefined>
  startDeg: number
  endDeg: number
}

function collectWaypoints(frames: MazeFrame[]): Waypoints {
  const first = frames[0]
  const points: Point[] = [mazeCellCenter(first.x, first.y)]
  const turnToDeg: Array<number | undefined> = [undefined]
  for (const frame of frames.slice(1)) {
    const point = mazeCellCenter(frame.x, frame.y)
    const last = points[points.length - 1]
    if (point.x !== last.x || point.y !== last.y) {
      points.push(point)
      turnToDeg.push(undefined)
    } else {
      turnToDeg[turnToDeg.length - 1] = frame.direction * 90
    }
  }
  return { points, turnToDeg, startDeg: first.direction * 90, endDeg: frames[frames.length - 1].direction * 90 }
}

function pushTurn(segments: TrajectorySegment[], at: Point, fromDeg: number, toDeg: number): number {
  const delta = angleDelta(fromDeg, toDeg)
  if (delta === 0) return fromDeg
  segments.push({
    kind: 'turn',
    at,
    fromDeg,
    toDeg: fromDeg + delta,
    duration: (Math.abs(delta) / 90) * TURN_SECONDS_PER_90_DEG,
  })
  return fromDeg + delta
}

interface SegmentCursor {
  cursor: Point
  heading: number
}

/** 地点 i へ進む区間と、そこで曲がる・向きを変える区間を足す */
function appendPointSegments(
  segments: TrajectorySegment[],
  waypoints: Waypoints,
  i: number,
  state: SegmentCursor,
): SegmentCursor {
  const { points, turnToDeg } = waypoints
  const dirIn = unit(sub(points[i], points[i - 1]))
  const hasNext = i < points.length - 1
  const dirOut = hasNext ? unit(sub(points[i + 1], points[i])) : dirIn
  const reversing = hasNext && dirIn.x * dirOut.x + dirIn.y * dirOut.y < 0
  const turning = hasNext && !reversing && (dirIn.x !== dirOut.x || dirIn.y !== dirOut.y) && turnToDeg[i] === undefined
  const trim = turning
    ? Math.min(CORNER_RADIUS_BLOCKS, lengthOf(sub(points[i], points[i - 1])) / 2, lengthOf(sub(points[i + 1], points[i])) / 2)
    : 0
  const lineEnd = trim > 0 ? addScaled(points[i], dirIn, -trim) : points[i]
  if (lengthOf(sub(lineEnd, state.cursor)) > 0) {
    segments.push({
      kind: 'line',
      from: state.cursor,
      to: lineEnd,
      duration: lengthOf(sub(lineEnd, state.cursor)) / CRUISE_BLOCKS_PER_SECOND,
    })
  }
  if (trim > 0) {
    const arcEnd = addScaled(points[i], dirOut, trim)
    segments.push({
      kind: 'arc',
      from: lineEnd,
      control: points[i],
      to: arcEnd,
      duration: arcLength(lineEnd, points[i], arcEnd) / CORNER_BLOCKS_PER_SECOND,
    })
    return { cursor: arcEnd, heading: angleOf(dirOut) }
  }
  let heading = angleOf(dirIn)
  if (turnToDeg[i] !== undefined) {
    heading = pushTurn(segments, points[i], heading, turnToDeg[i] as number)
    // 止まって向いた向きと、次に進む向きが違うときは、続けて向きを変える
    if (hasNext) heading = pushTurn(segments, points[i], heading, angleOf(dirOut))
  } else if (reversing) {
    // 行き止まりで引き返すときは、その場で向きを変えてから進む
    heading = pushTurn(segments, points[i], heading, angleOf(dirOut))
  }
  return { cursor: points[i], heading }
}

function buildSegments(waypoints: Waypoints): TrajectorySegment[] {
  const { points, turnToDeg } = waypoints
  const segments: TrajectorySegment[] = []
  let heading = waypoints.startDeg
  if (points.length === 1) {
    pushTurn(segments, points[0], heading, waypoints.endDeg)
    return segments
  }
  const firstDir = angleOf(sub(points[1], points[0]))
  if (turnToDeg[0] !== undefined) heading = pushTurn(segments, points[0], heading, turnToDeg[0])
  else if (angleDelta(heading, firstDir) !== 0) heading = pushTurn(segments, points[0], heading, firstDir)

  let state: SegmentCursor = { cursor: points[0], heading }
  for (let i = 1; i < points.length; i += 1) {
    state = appendPointSegments(segments, waypoints, i, state)
  }
  if (angleDelta(state.heading, waypoints.endDeg) !== 0) {
    pushTurn(segments, points[points.length - 1], state.heading, waypoints.endDeg)
  }
  return segments
}

/**
 * 条件プログラムの手（フレーム列）を、実機らしい連続した軌跡に変える（#457）。
 * ブロックを1つずつトレースせず、角は丸く曲がり、向きも少しずつ変わる。
 * 判定そのもの（どこを通るか）は simulateMaze の結果のまま。
 */
export function buildMazeTrajectory(frames: MazeFrame[]): MazeTrajectory {
  const waypoints = collectWaypoints(frames)
  const segments = buildSegments(waypoints)
  const durationSeconds = segments.reduce((sum, segment) => sum + segment.duration, 0)
  const startPose: MazePose = { ...waypoints.points[0], angleDeg: waypoints.startDeg }
  const endPose: MazePose = { ...waypoints.points[waypoints.points.length - 1], angleDeg: waypoints.endDeg }
  return { durationSeconds, segments, startPose, endPose }
}

/**
 * 出だしと止まり際だけ、少しゆっくりにする時間の進み方。
 * 途中の速度はほぼ一定で、角での減速は区間ごとの所要時間で付ける。
 */
function warpedTime(trajectory: MazeTrajectory, elapsedSeconds: number): number {
  const total = trajectory.durationSeconds
  const u = Math.min(1, Math.max(0, elapsedSeconds / total))
  return total * (u - (0.4 * Math.sin(2 * Math.PI * u)) / (2 * Math.PI))
}

function poseInSegment(segment: TrajectorySegment, localSeconds: number): MazePose {
  const t = segment.duration === 0 ? 1 : Math.min(1, Math.max(0, localSeconds / segment.duration))
  if (segment.kind === 'line') {
    const point = addScaled(segment.from, sub(segment.to, segment.from), t)
    return { ...point, angleDeg: angleOf(sub(segment.to, segment.from)) }
  }
  if (segment.kind === 'turn') {
    const eased = t * t * (3 - 2 * t)
    return { ...segment.at, angleDeg: segment.fromDeg + (segment.toDeg - segment.fromDeg) * eased }
  }
  const point = quadratic(segment.from, segment.control, segment.to, t)
  const tangent = {
    x: 2 * (1 - t) * (segment.control.x - segment.from.x) + 2 * t * (segment.to.x - segment.control.x),
    y: 2 * (1 - t) * (segment.control.y - segment.from.y) + 2 * t * (segment.to.y - segment.control.y),
  }
  return { ...point, angleDeg: angleOf(tangent) }
}

/** 経過時間（秒）のときの、連続座標での位置と向き */
export function mazePoseAt(trajectory: MazeTrajectory, elapsedSeconds: number): MazePose {
  if (trajectory.segments.length === 0 || elapsedSeconds <= 0) return trajectory.startPose
  if (elapsedSeconds >= trajectory.durationSeconds) return trajectory.endPose
  let remaining = warpedTime(trajectory, elapsedSeconds)
  for (const segment of trajectory.segments) {
    if (remaining <= segment.duration) return poseInSegment(segment, remaining)
    remaining -= segment.duration
  }
  return trajectory.endPose
}
