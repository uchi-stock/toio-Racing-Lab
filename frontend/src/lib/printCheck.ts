// 印刷物の確認（#173）。印刷したコースのスタート位置にtoioを置いたとき、読み取った座標が、期待する座標に近いかを調べる。
// 期待する座標は、コースの中心線の始点（スタートのチェッカーの線の中央）と、その向き。入稿用のPDFは、公式プレイマットの座標どおりに描いてある。

import { MM_PER_UNIT, simToToio } from './toio'
import type { Pt } from './types'

/** 位置の許容（mm）。キューブを目で置くので、数mmのずれは、ふつうに出る。 */
export const POSITION_TOLERANCE_MM = 10
/** 向きの許容（度）。 */
export const ANGLE_TOLERANCE_DEG = 20

export interface StartMark { x: number; y: number; angle: number }

/** コースのスタート位置を、toio座標（と、toioの向き。度、0〜359）で返す。中心線の最初の2点から、向きを求める。 */
export function startMark(centerline: Pt[]): StartMark {
  const [a, b] = [centerline[0], centerline[1]]
  const heading = Math.atan2(b[1] - a[1], b[0] - a[0]) // シミュレーターの向き（ラジアン。y が上向き）
  const t = simToToio(a[0], a[1])
  const deg = ((((-heading * 180) / Math.PI) % 360) + 360) % 360 // toioの向きは、符号が逆
  return { x: Math.round(t.x * 10) / 10, y: Math.round(t.y * 10) / 10, angle: Math.round(deg) % 360 }
}

/** 向きの差（度）。-180〜180。 */
export function angleDiff(a: number, b: number): number {
  return ((((a - b) % 360) + 540) % 360) - 180
}

export interface Comparison { distanceMm: number; angleDiffDeg: number; positionOk: boolean; angleOk: boolean }

/** 期待する位置・向きと、読み取った位置・向きを比べる。 */
export function compareToMark(mark: StartMark, pose: { x: number; y: number; angle: number }): Comparison {
  const distanceMm = Math.hypot(pose.x - mark.x, pose.y - mark.y) * MM_PER_UNIT
  const angleDiffDeg = angleDiff(pose.angle, mark.angle)
  return {
    distanceMm,
    angleDiffDeg,
    positionOk: distanceMm <= POSITION_TOLERANCE_MM,
    angleOk: Math.abs(angleDiffDeg) <= ANGLE_TOLERANCE_DEG,
  }
}
