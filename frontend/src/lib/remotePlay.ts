// 実機toioのリモコン遊びのデータ（#290 段階A）。
// コースの形（中心線と道幅）と、toioへの指示のルールを、設定ファイル（JSON）にまとめる。
// 道路上かの判定は、シミュレーターの手動運転（play.ts の stepRun）と同じ:
// 中心線までの距離が道幅の半分を超えたら、コースアウト。
// 実機への送信（BLEでランプ・モーターを動かす）は段階B（#174が前提）。ここでは、データと判定だけを持つ。
import { SPIN, SPIN_SHARE, project, type Track } from './play'
import type { Course, Pt } from './types'

export const REMOTE_PLAY_FORMAT = 'toio-remote-play'
export const REMOTE_PLAY_VERSION = 1

/** ランプの色（公式仕様: R・G・Bを0〜255で指定して点灯・消灯できる） */
export interface LampColor {
  r: number
  g: number
  b: number
}

/** 道路の上にいる間、青く光る */
export interface OnRoadRule {
  when: 'on-road'
  action: 'lamp'
  color: LampColor
}

/**
 * コースアウトしたら、その場でスピンする。
 * 専用の命令は無く、左右のモーターを逆向きに回す（公式仕様: 左右別々に、向きと速さを指定できる）。
 * motor は -1〜1（play.ts の入力と同じ。実機の速さへの換算は、段階Bで決める）。
 * durationMs は、シミュレーターのスピン（SPIN×SPIN_SHARE秒で1回転）に合わせる。
 */
export interface OffRoadRule {
  when: 'off-road-enter'
  action: 'spin'
  turns: number
  durationMs: number
  motor: { left: number; right: number }
}

export type RemotePlayRule = OnRoadRule | OffRoadRule

/** リモコンの操作（スマホ画面のボタン。段階Bで実機へ送る） */
export interface RemotePlayControl {
  buttons: ('forward' | 'back' | 'left' | 'right')[]
  motorRange: [number, number] // 左右モーターの指示の範囲（-1〜1。play.ts の入力と同じ）
}

export interface RemotePlayData {
  format: typeof REMOTE_PLAY_FORMAT
  version: typeof REMOTE_PLAY_VERSION
  course: {
    id: string
    label: string
    width: number // 道幅（シミュレーターのユニット。1ユニット≒1.38mm）
    length: number
    centerline: Pt[] // 中心線（閉じたコース。最後の点から最初の点へつながる）
  }
  rules: RemotePlayRule[]
  control: RemotePlayControl
}

/** 既定のルール: 「道路上は青く光る」と「コースアウトでスピン」の2つ（#290の決定） */
export function defaultRemotePlayRules(): RemotePlayRule[] {
  return [
    { when: 'on-road', action: 'lamp', color: { r: 0, g: 0, b: 255 } },
    {
      when: 'off-road-enter',
      action: 'spin',
      turns: 1,
      durationMs: Math.round(SPIN * SPIN_SHARE * 1000),
      motor: { left: 1, right: -1 },
    },
  ]
}

/** 選んだコースのリモコン遊びのデータを作る。コースの形は、結果データ（Course）と同じ形で写す */
export function buildRemotePlayData(course: Course): RemotePlayData {
  return {
    format: REMOTE_PLAY_FORMAT,
    version: REMOTE_PLAY_VERSION,
    course: {
      id: course.id,
      label: course.label,
      width: course.width,
      length: course.length,
      centerline: course.centerline.map(([x, y]) => [x, y] as Pt),
    },
    rules: defaultRemotePlayRules(),
    control: { buttons: ['forward', 'back', 'left', 'right'], motorRange: [-1, 1] },
  }
}

/** ダウンロードするファイル名。コースidの、ファイル名に使えない文字は - に置き換える */
export function remotePlayFileName(course: Course): string {
  const id = course.id.replace(/[^A-Za-z0-9._-]+/g, '-')
  return `toio-remote-play-${id}.json`
}

/** 設定ファイルの中身（JSON。末尾に改行） */
export function serializeRemotePlayData(data: RemotePlayData): string {
  return `${JSON.stringify(data, null, 2)}\n`
}

/** 道路の上か。中心線までの距離が、道幅の半分以内なら道路上（play.ts のコースアウト判定と同じ） */
export function isOnRoad(track: Track, x: number, y: number): boolean {
  return project(track, x, y).d <= track.width / 2
}

export interface RemotePlayState {
  onRoad: boolean | null // 前回の位置が道路上だったか（最初は null）
}

export function createRemotePlayState(): RemotePlayState {
  return { onRoad: null }
}

export interface RemotePlayEffect {
  onRoad: boolean
  lamp: LampColor | null // 光らせる色。道路の外では null（消灯）
  spin: OffRoadRule | null // スピンの指示。道路上から外へ出た瞬間だけ出す（外にいる間、繰り返さない）
}

/**
 * 位置（シミュレーターの座標）から、ルールの指示を出す。
 * 道路上は青く光り、コースアウトした瞬間にスピンを1回指示する。
 * 道路へ戻れば、また青く光り、次のコースアウトで、またスピンする。
 */
export function stepRemotePlay(state: RemotePlayState, track: Track, x: number, y: number, rules: RemotePlayRule[] = defaultRemotePlayRules()): RemotePlayEffect {
  const onRoad = isOnRoad(track, x, y)
  const lampRule = rules.find((r): r is OnRoadRule => r.when === 'on-road')
  const spinRule = rules.find((r): r is OffRoadRule => r.when === 'off-road-enter')
  const spin = !onRoad && state.onRoad === true && spinRule ? spinRule : null
  state.onRoad = onRoad
  return { onRoad, lamp: onRoad && lampRule ? lampRule.color : null, spin }
}
