import { useEffect, useMemo, useRef, useState } from 'react'
import Shell from './Shell'
import {
  DEFAULT_MAZE_PROGRAM, MAZE_ACTION_LABELS, MAZE_CONDITION_LABELS, buildMazeTrajectory, generateMaze,
  mazeBlockPatterns, mazeBlockSize, mazeCellCenter, mazePoseAt, simulateMaze,
  type MazeAction, type MazeCondition, type MazePose, type MazeProgram, type MazeRunResult,
} from './lib/maze'
const ACTIONS = Object.keys(MAZE_ACTION_LABELS) as MazeAction[]

const PROGRAM_FIELDS: Array<{ condition: MazeCondition; field: keyof MazeProgram }> = [
  { condition: 'bump', field: 'onBump' },
  { condition: 'right-open', field: 'onRightOpen' },
  { condition: 'goal', field: 'onGoal' },
]

function resultText(result: MazeRunResult): string {
  if (result.reachedGoal) {
    return `ゴールに着きました（${result.seconds.toFixed(1)}秒・${result.steps}手・ぶつかった回数 ${result.bumps}回）`
  }
  if (result.reason === 'stopped') return `止まりました（${result.steps}手・ぶつかった回数 ${result.bumps}回）`
  if (result.reason === 'blocked') return '壁に阻まれて進めなくなりました。条件プログラムを変えてみてください。'
  return '手数の上限まで走りましたが、ゴールに着きませんでした。条件プログラムを変えてみてください。'
}


/** 固定バーの結果表示（#482）。始める前も、結果が出る場所が分かるようにする */
function mazeResultLabel(result: MazeRunResult | null, finished: boolean): string {
  if (!result) return 'プレイを押すと、盤面の上で自動走行します'
  return finished ? resultText(result) : '自動走行中…'
}

function cellMark(pattern: string): string {
  if (pattern === 'stop') return '■'
  if (pattern === 'straight') return '→'
  return ''
}

type MazeData = ReturnType<typeof generateMaze>

/** 連続座標の位置を、盤面に対する百分率のスタイルにする */
function poseStyle(maze: MazeData, pose: MazePose): { left: string; top: string; transform: string } {
  const size = mazeBlockSize(maze)
  return {
    left: `${(pose.x / size.width) * 100}%`,
    top: `${(pose.y / size.height) * 100}%`,
    transform: `translate(-50%, -50%) rotate(${pose.angleDeg}deg)`,
  }
}

function MazeLabel({ maze, cell, text }: { maze: MazeData; cell: { x: number; y: number }; text: string }) {
  const center = mazeCellCenter(cell.x, cell.y)
  const size = mazeBlockSize(maze)
  return (
    <span
      className="maze-label"
      style={{ left: `${(center.x / size.width) * 100}%`, top: `${(center.y / size.height) * 100}%` }}
    >
      {text}
    </span>
  )
}

/**
 * 迷路のシート。全ブロックを半分の大きさで統一し（#457）、
 * 壁は半分ブロック1つ分、通路は半分ブロック2つ分の幅にする。
 * toioはブロックに張り付かず、連続座標の上を滑らかに動く。
 */
function MazeSheet({ maze, agentRef }: { maze: MazeData; agentRef: React.RefObject<HTMLSpanElement | null> }) {
  const size = mazeBlockSize(maze)
  const blocks = mazeBlockPatterns(maze)
  return (
    <div className="maze-sheet" aria-label="迷路">
      <div className="maze-board" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
        <div
          className="maze-grid"
          style={{
            gridTemplateColumns: `repeat(${size.width}, 1fr)`,
            gridTemplateRows: `repeat(${size.height}, 1fr)`,
          }}
        >
          {blocks.map((row, y) =>
            row.map((pattern, x) => (
              <div key={`${x}-${y}`} className={`maze-cell maze-${pattern}`} data-pattern={pattern} aria-label={`${x},${y} ${pattern}`}>
                <span aria-hidden="true">{cellMark(pattern)}</span>
              </div>
            )),
          )}
        </div>
        <MazeLabel maze={maze} cell={maze.start} text="スタート" />
        <MazeLabel maze={maze} cell={maze.goal} text="ゴール" />
        <span ref={agentRef} className="maze-agent" aria-label="toio">▶</span>
      </div>
      <p className="info maze-legend">■（壁）＝止まるパターン ／ →（通路）＝まっすぐ進むパターン</p>
    </div>
  )
}

function ProgramEditor({ program, onChange }: { program: MazeProgram; onChange: (field: keyof MazeProgram, action: MazeAction) => void }) {
  return (
    <>
      <h2>条件プログラム</h2>
      {PROGRAM_FIELDS.map(({ condition, field }) => (
        <label key={field} className="pick">
          もし{MAZE_CONDITION_LABELS[condition]}
          <select
            aria-label={`もし${MAZE_CONDITION_LABELS[condition]}`}
            value={program[field]}
            onChange={(e) => onChange(field, e.target.value as MazeAction)}
          >
            {ACTIONS.map((action) => (
              <option key={action} value={action}>{MAZE_ACTION_LABELS[action]}</option>
            ))}
          </select>
        </label>
      ))}
      <p className="info">
        既定は右手の法則（右が開いていたら右へ90度回転、ぶつかったら左へ90度回転）です。
        「もしぶつかったら右へ90度回転」のような組み方もできます。
      </p>
    </>
  )
}


/** 自動走行のアニメーション。位置と向きを連続的に変え、滑らかに動かす（#457） */
function useMazeRun(maze: MazeData, program: MazeProgram) {
  const [result, setResult] = useState<MazeRunResult | null>(null)
  const [playing, setPlaying] = useState(false)
  const [finished, setFinished] = useState(false)
  const raf = useRef<number | null>(null)
  const agentRef = useRef<HTMLSpanElement | null>(null)

  const placeAgent = (pose: MazePose) => {
    const el = agentRef.current
    if (!el) return
    const style = poseStyle(maze, pose)
    el.style.left = style.left
    el.style.top = style.top
    el.style.transform = style.transform
  }

  const stop = () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current)
    raf.current = null
    setPlaying(false)
  }
  useEffect(() => stop, [])
  // 迷路が変わったら、toioをスタートへ戻す
  useEffect(() => {
    placeAgent({ ...mazeCellCenter(maze.start.x, maze.start.y), angleDeg: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maze])

  const clear = () => {
    stop()
    setResult(null)
    setFinished(false)
  }

  const play = () => {
    const run = simulateMaze(maze, program)
    const trajectory = buildMazeTrajectory(run.frames)
    setResult(run)
    setFinished(false)
    setPlaying(true)
    if (raf.current !== null) cancelAnimationFrame(raf.current)
    placeAgent(trajectory.startPose)
    let startAt: number | null = null
    const step = (now: number) => {
      if (startAt === null) startAt = now
      const elapsed = (now - startAt) / 1000
      placeAgent(mazePoseAt(trajectory, elapsed))
      if (elapsed >= trajectory.durationSeconds) {
        raf.current = null
        setPlaying(false)
        setFinished(true)
        return
      }
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }

  return { result, playing, finished, agentRef, play, stop, clear }
}

/** 迷路モード（#429）。迷路を印刷し、条件プログラムを組んで、シミュレーター上で自動走行する。実機走行は段階B */
export default function Maze() {
  const [seed, setSeed] = useState(42)
  const [program, setProgram] = useState<MazeProgram>(DEFAULT_MAZE_PROGRAM)
  const maze = useMemo(() => generateMaze(seed), [seed])
  const { result, playing, finished, agentRef, play, stop, clear } = useMazeRun(maze, program)
  const sheetRef = useRef<HTMLDivElement | null>(null)

  const reset = (nextSeed: number) => {
    clear()
    setSeed(nextSeed)
  }

  // 条件プログラムの編集で盤面が画面外にあっても、プレイを押したら盤面が見える位置へ戻る（#482）
  const playFromBar = () => {
    sheetRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    play()
  }

  return (
    <Shell active="maze">
      <div className="maze">
        <h2 style={{ marginTop: 12 }}>迷路モード</h2>
        <p className="info">
          迷路をプリントで用意し、その上をtoioが自動走行します。
          壁に当たる部分には「止まる」パターン、通路には「まっすぐ進む」パターンを印刷します。
          走り方は、下の条件プログラムで決めます。
        </p>

        <div ref={sheetRef} className="maze-sheet-wrap">
          <MazeSheet maze={maze} agentRef={agentRef} />
        </div>

        <div className="ctl-row">
          <button type="button" onClick={() => reset(seed + 1)}>別の迷路にする</button>
          <button type="button" onClick={() => window.print()}>迷路を印刷する</button>
        </div>

        <ProgramEditor
          program={program}
          onChange={(field, action) => {
            clear()
            setProgram((p) => ({ ...p, [field]: action }))
          }}
        />

        <p className="info" style={{ marginTop: 8 }}>
          いまはシミュレーター上での自動走行です。印刷した迷路の上を実機toioで走るのは、
          実機との接続と位置情報パターンの印刷がそろってからです。
        </p>

        {/* 再生操作と結果は、盤面・条件プログラムのどちらを見ていても届くよう、画面下部に固定する（#482） */}
        <div className="bottom-bar maze-play-bar" id="maze-play-bar">
          <div id="maze-result" role="status">{mazeResultLabel(result, finished)}</div>
          <div className="ctl-row">
            <button id="maze-play" type="button" onClick={playFromBar} disabled={playing}>▶ プレイ</button>
            <button type="button" onClick={stop} disabled={!playing}>止める</button>
          </div>
        </div>
        <div className="bottom-bar-spacer" aria-hidden="true" />
      </div>
    </Shell>
  )
}
