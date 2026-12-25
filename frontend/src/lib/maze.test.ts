import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAZE_PROGRAM, generateMaze, patternForCell, printPatterns, simulateMaze,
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
