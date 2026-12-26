import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAZE_PROGRAM, buildMazeTrajectory, generateMaze, mazeBlockPatterns, mazeBlockSize,
  mazeCellCenter, mazePoseAt, patternForCell, printPatterns, simulateMaze,
} from './maze'

describe('迷路の生成（#429）', () => {
  it('同じ種なら同じ迷路になり、外周は壁でスタートとゴールがある', () => {
    const a = generateMaze(42)
    const b = generateMaze(42)
    expect(a.cells).toEqual(b.cells)
    expect(a.cells[a.start.y][a.start.x]).toBe('start')
    expect(a.cells[a.goal.y][a.goal.x]).toBe('goal')
    expect(a.cells[0].every((c) => c === 'wall')).toBe(true)
    expect(a.cells[a.rows - 1].every((c) => c === 'wall')).toBe(true)
  })

  it('偶数の大きさを指定しても奇数にそろえる', () => {
    const maze = generateMaze(1, 12, 8)
    expect(maze.cols).toBe(13)
    expect(maze.rows).toBe(9)
  })
})

describe('印刷パターン（#429）', () => {
  it('壁には止まるパターン、通路にはまっすぐ進むパターンを割り当てる', () => {
    expect(patternForCell('wall')).toBe('stop')
    expect(patternForCell('path')).toBe('straight')
    expect(patternForCell('start')).toBe('start')
    expect(patternForCell('goal')).toBe('goal')
  })

  it('印刷データは全セル分あり、壁と通路のパターンが混ざらない', () => {
    const maze = generateMaze(7)
    const patterns = printPatterns(maze)
    expect(patterns).toHaveLength(maze.rows)
    patterns.forEach((row, y) => {
      expect(row).toHaveLength(maze.cols)
      row.forEach((pattern, x) => {
        expect(pattern).toBe(patternForCell(maze.cells[y][x]))
      })
    })
  })
})

describe('条件プログラムの自動走行（#429）', () => {
  it('既定の条件プログラム（右が開いていたら右へ、ぶつかったら左へ）でゴールに着いて止まる', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, DEFAULT_MAZE_PROGRAM)
    expect(result.reachedGoal).toBe(true)
    expect(result.reason).toBe('goal')
    expect(result.bumps).toBeGreaterThan(0)
    expect(result.seconds).toBeGreaterThan(0)
    const last = result.frames[result.frames.length - 1]
    expect(last).toMatchObject({ x: maze.goal.x, y: maze.goal.y, event: 'goal' })
  })

  it('種を変えても、既定の条件プログラムでゴールに着く', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      expect(simulateMaze(generateMaze(seed), DEFAULT_MAZE_PROGRAM).reachedGoal).toBe(true)
    }
  })

  it('壁のセルへは入らない', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, DEFAULT_MAZE_PROGRAM)
    for (const frame of result.frames) {
      expect(maze.cells[frame.y][frame.x]).not.toBe('wall')
    }
  })

  it('ぶつかったら止まるプログラムでは、最初の壁で止まる', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, { onBump: 'stop', onRightOpen: 'straight', onGoal: 'stop' })
    expect(result.reachedGoal).toBe(false)
    expect(result.reason).toBe('stopped')
    expect(result.bumps).toBe(1)
  })

  it('ぶつかってもまっすぐ進むプログラムでは、壁に阻まれて終わる', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, { onBump: 'straight', onRightOpen: 'straight', onGoal: 'stop' })
    expect(result.reachedGoal).toBe(false)
    expect(result.reason).toBe('blocked')
  })

  it('「もしぶつかったら右へ90度回転」も組める（壁に当たるたび右へ向く）', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, { onBump: 'turn-right', onRightOpen: 'straight', onGoal: 'stop' }, 20)
    expect(result.bumps).toBeGreaterThan(0)
    expect(result.frames.some((f) => f.event === 'bump')).toBe(true)
  })

  it('手数の上限を超えたら打ち切る', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, { onBump: 'turn-left', onRightOpen: 'straight', onGoal: 'stop' }, 3)
    expect(result.reason).toBe('max-steps')
    expect(result.steps).toBe(3)
  })
})

describe('半分ブロックで統一（#457）', () => {
  it('壁は半分ブロック1つ分、通路は半分ブロック2つ分で、全ブロックが同じ大きさ', () => {
    const maze = generateMaze(42)
    const size = mazeBlockSize(maze)
    // 13列は壁7列×1＋通路6列×2、9行は壁5行×1＋通路4行×2
    expect(size).toEqual({ width: 19, height: 13 })
    const blocks = mazeBlockPatterns(maze)
    expect(blocks).toHaveLength(13)
    blocks.forEach((row) => expect(row).toHaveLength(19))
    // 外周の壁は半分ブロック1つ分の厚さ
    expect(blocks[0].every((pattern) => pattern === 'stop')).toBe(true)
    expect(blocks[1][0]).toBe('stop')
    // スタートは半分ブロック2つ分×2つ分
    expect(blocks.flat().filter((pattern) => pattern === 'start')).toHaveLength(4)
    expect(blocks.flat().filter((pattern) => pattern === 'goal')).toHaveLength(4)
  })
})

describe('滑らかな自動走行（#457）', () => {
  it('位置と向きが連続的に変わり、ブロック単位で飛ばない', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, DEFAULT_MAZE_PROGRAM)
    const trajectory = buildMazeTrajectory(result.frames)
    expect(trajectory.durationSeconds).toBeGreaterThan(0)
    expect(mazePoseAt(trajectory, 0)).toEqual({
      ...mazeCellCenter(maze.start.x, maze.start.y),
      angleDeg: 0,
    })
    const end = mazePoseAt(trajectory, trajectory.durationSeconds)
    expect(end.x).toBeCloseTo(mazeCellCenter(maze.goal.x, maze.goal.y).x)
    expect(end.y).toBeCloseTo(mazeCellCenter(maze.goal.x, maze.goal.y).y)

    // 細かい時間刻みで見ても、位置と向きは少しずつしか変わらない
    let prev = mazePoseAt(trajectory, 0)
    for (let t = 0.05; t <= trajectory.durationSeconds; t += 0.05) {
      const pose = mazePoseAt(trajectory, t)
      expect(Math.hypot(pose.x - prev.x, pose.y - prev.y)).toBeLessThan(0.6)
      const turn = Math.abs(((pose.angleDeg - prev.angleDeg + 540) % 360) - 180)
      expect(turn).toBeLessThan(30)
      prev = pose
    }
  })

  it('途中の位置はブロックの中心に限らず、角は丸く曲がる', () => {
    const maze = generateMaze(42)
    const result = simulateMaze(maze, DEFAULT_MAZE_PROGRAM)
    const trajectory = buildMazeTrajectory(result.frames)
    const centers = new Set(result.frames.map((f) => {
      const center = mazeCellCenter(f.x, f.y)
      return `${center.x},${center.y}`
    }))
    let offCenter = 0
    let diagonal = 0
    for (let t = 0.1; t < trajectory.durationSeconds; t += 0.1) {
      const pose = mazePoseAt(trajectory, t)
      if (!centers.has(`${pose.x},${pose.y}`)) offCenter += 1
      const angle = ((pose.angleDeg % 90) + 90) % 90
      if (angle > 5 && angle < 85) diagonal += 1
    }
    expect(offCenter).toBeGreaterThan(0)
    // 曲がっている最中は、東西南北以外の向きになる
    expect(diagonal).toBeGreaterThan(0)
  })
})
