import { useEffect, useMemo, useRef, useState } from 'react'
import Shell from './Shell'
import {
  DEFAULT_MAZE_PROGRAM, MAZE_ACTION_LABELS, MAZE_CONDITION_LABELS, generateMaze, patternForCell,
  simulateMaze, type MazeAction, type MazeCondition, type MazeProgram, type MazeRunResult,
} from './lib/maze'

const DIRECTION_ARROWS = ['▶', '▼', '◀', '▲']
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


function cellMark(pattern: string): string {
  if (pattern === 'stop') return '■'
  if (pattern === 'start') return 'スタート'
  if (pattern === 'goal') return 'ゴール'
  return '→'
}

type MazeData = ReturnType<typeof generateMaze>

/** 偶数番目は壁列・壁行、奇数番目は通路列・通路行。壁の厚さは通路の半分にする（#440） */
function mazeTrackSizes(count: number): string {
  return Array.from({ length: count }, (_, i) => (i % 2 === 0 ? '0.5fr' : '1fr')).join(' ')
}

/** トラック幅の合計（壁0.5・通路1）。グリッド全体の縦横比を決める */
function mazeTrackTotal(count: number): number {
  return Math.ceil(count / 2) * 0.5 + Math.floor(count / 2)
}

function MazeSheet({ maze, agent }: { maze: MazeData; agent: { x: number; y: number; direction: number } }) {
  return (
    <div className="maze-sheet" aria-label="迷路">
      <div
        className="maze-grid"
        style={{
          gridTemplateColumns: mazeTrackSizes(maze.cols),
          gridTemplateRows: mazeTrackSizes(maze.rows),
          aspectRatio: `${mazeTrackTotal(maze.cols)} / ${mazeTrackTotal(maze.rows)}`,
        }}
      >
        {maze.cells.map((row, y) =>
          row.map((kind, x) => {
            const pattern = patternForCell(kind)
            const isAgent = agent.x === x && agent.y === y
            return (
              <div key={`${x}-${y}`} className={`maze-cell maze-${pattern}`} data-pattern={pattern} aria-label={`${x},${y} ${pattern}`}>
                {isAgent ? (
                  <span className="maze-agent" aria-label="toio">{DIRECTION_ARROWS[agent.direction]}</span>
                ) : (
                  <span aria-hidden={pattern === 'stop' || pattern === 'straight'}>{cellMark(pattern)}</span>
                )}
              </div>
            )
          }),
        )}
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

/** 迷路モード（#429）。迷路を印刷し、条件プログラムを組んで、シミュレーター上で自動走行する。実機走行は段階B */
export default function Maze() {
  const [seed, setSeed] = useState(42)
  const [program, setProgram] = useState<MazeProgram>(DEFAULT_MAZE_PROGRAM)
  const [result, setResult] = useState<MazeRunResult | null>(null)
  const [frameIndex, setFrameIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const maze = useMemo(() => generateMaze(seed), [seed])
  const frame = result?.frames[Math.min(frameIndex, result.frames.length - 1)]
  const agent = frame ?? { x: maze.start.x, y: maze.start.y, direction: 0 as const }

  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    setPlaying(false)
  }
  useEffect(() => stopTimer, [])

  const reset = (nextSeed: number) => {
    stopTimer()
    setSeed(nextSeed)
    setResult(null)
    setFrameIndex(0)
  }

  const play = () => {
    const run = simulateMaze(maze, program)
    setResult(run)
    setFrameIndex(0)
    setPlaying(true)
    if (timer.current) clearInterval(timer.current)
    let index = 0
    timer.current = setInterval(() => {
      index += 1
      setFrameIndex(index)
      if (index >= run.frames.length - 1) stopTimer()
    }, 120)
  }

  const finished = result !== null && !playing && frameIndex >= result.frames.length - 1

  return (
    <Shell active="maze">
      <div className="maze">
        <h2 style={{ marginTop: 12 }}>迷路モード</h2>
        <p className="info">
          迷路をプリントで用意し、その上をtoioが自動走行します。
          壁に当たる部分には「止まる」パターン、通路には「まっすぐ進む」パターンを印刷します。
          走り方は、下の条件プログラムで決めます。
        </p>

        <MazeSheet maze={maze} agent={agent} />

        <div className="ctl-row">
          <button type="button" onClick={() => reset(seed + 1)}>別の迷路にする</button>
          <button type="button" onClick={() => window.print()}>迷路を印刷する</button>
        </div>

        <ProgramEditor
          program={program}
          onChange={(field, action) => {
            stopTimer()
            setResult(null)
            setFrameIndex(0)
            setProgram((p) => ({ ...p, [field]: action }))
          }}
        />

        <div className="ctl-row">
          <button id="maze-play" type="button" onClick={play} disabled={playing}>▶ プレイ</button>
          <button type="button" onClick={stopTimer} disabled={!playing}>止める</button>
        </div>
        {result && (
          <div id="maze-result" role="status">
            {finished ? resultText(result) : '自動走行中…'}
          </div>
        )}
        <p className="info" style={{ marginTop: 8 }}>
          いまはシミュレーター上での自動走行です。印刷した迷路の上を実機toioで走るのは、
          実機との接続と位置情報パターンの印刷がそろってからです。
        </p>
      </div>
    </Shell>
  )
}
