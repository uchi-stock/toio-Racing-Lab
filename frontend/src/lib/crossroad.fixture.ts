// 十字路の画面・描画のテスト用の、小さな再生データ
import type { CrossData, CrossRun } from './crossroad'

const run = (goal: string, last: [number, number, number], violations = 0): CrossRun => ({
  goal, route: ['W', 'C', goal], route_length: 300, completed: violations === 0, arrived: true, time: 7.4, wait: 2.1, violations, off_road: 0, dt: 0.04,
  frames: [[-130, 0, 0], [-60, 0, 0], [-60, 0, 0], [-20, 0, 0], last],
  signal: 'RRRGG', ns_signal: 'GGGRR', centerline: [[-150, 0], [0, 0], [last[0], last[1]]],
})

export const CROSS: CrossData = {
  version: 'x1', seed: 0,
  road: { arm: 150, width: 36, stop_line: -28, body: 23 },
  goals: { E: '直進（東）', N: '左（北）', S: '右（南）' },
  runs: { E: run('E', [140, 0, 0]), N: run('N', [0, 140, 1.57]), S: run('S', [0, -140, -1.57], 1) },
}
