// toio コア キューブとの BLE 接続と、位置情報（Position ID）の取得（#174）。
// 仕様の出典: toio コア キューブ 技術仕様（読み取りセンサー）。docs/toio-ble.md にまとめている。
// 取得だけ。モーターは動かさない（走行の制御は #7）。位置情報は、この端末の外へ送らない。
//
// BLE は、差し替えられる形（BleTransport）にしている。画面・状態の管理は、偽物で試せる。本物は、Web Bluetooth。
// iOS Safari には Web Bluetooth が無い。非対応のときは、例外にせず、'unsupported' の状態にする（#174）。

export const TOIO_SERVICE_UUID = '10b20100-5b3b-4571-9508-cf3efcd7bbae'
export const TOIO_ID_CHARACTERISTIC_UUID = '10b20101-5b3b-4571-9508-cf3efcd7bbae' // 読み取りセンサー（Read / Notify）

// --- 通知のデータ（バイトオーダーは、リトルエンディアン） ---

export type IdEvent =
  | { kind: 'position'; x: number; y: number; angle: number; sensorX: number; sensorY: number; sensorAngle: number }
  | { kind: 'standard'; id: number; angle: number }
  | { kind: 'positionMissed' }
  | { kind: 'standardMissed' }

const TYPE_POSITION = 0x01
const TYPE_STANDARD = 0x02
const TYPE_POSITION_MISSED = 0x03
const TYPE_STANDARD_MISSED = 0x04

/**
 * 読み取りセンサーの通知を読む。形式が合わない（短い・未知の種類）ときは null（例外にしない）。
 * - 0x01 Position ID: キューブの中心の X・Y・角度（度）と、読み取りセンサーの X・Y・角度（13バイト）
 * - 0x02 Standard ID: 値と、キューブの角度（7バイト）
 * - 0x03 / 0x04: Position ID / Standard ID の上から取り除かれた（1バイト）
 */
export function parseIdNotification(data: DataView | Uint8Array): IdEvent | null {
  const v = data instanceof DataView ? data : new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (v.byteLength < 1) return null
  switch (v.getUint8(0)) {
    case TYPE_POSITION:
      if (v.byteLength < 13) return null
      return {
        kind: 'position',
        x: v.getUint16(1, true), y: v.getUint16(3, true), angle: v.getUint16(5, true),
        sensorX: v.getUint16(7, true), sensorY: v.getUint16(9, true), sensorAngle: v.getUint16(11, true),
      }
    case TYPE_STANDARD:
      if (v.byteLength < 7) return null
      return { kind: 'standard', id: v.getUint32(1, true), angle: v.getUint16(5, true) }
    case TYPE_POSITION_MISSED:
      return { kind: 'positionMissed' }
    case TYPE_STANDARD_MISSED:
      return { kind: 'standardMissed' }
    default:
      return null
  }
}

// --- 座標の変換（toio_racer/mat.py と同じ。公式プレイマット A3横） ---
// toio座標は、ミリメートルではない。縮尺 1.38mm/ユニットは、導出値（実機で確かめる: #40）。

export const MAT_X: readonly [number, number] = [98, 402]
export const MAT_Y: readonly [number, number] = [142, 358]
export const MM_PER_UNIT = 1.38
const FLIP = MAT_Y[0] + MAT_Y[1]

export interface SimPose { x: number; y: number; theta: number }

/** シミュレーターの位置 → toio座標（toioToSim の逆。y を反転する）。 */
export function simToToio(x: number, y: number): { x: number; y: number } {
  return { x, y: FLIP - y }
}

/** toioの位置と角度（度）→ シミュレーターの位置と角度（ラジアン、-π〜π）。y は反転、角度は符号が逆。 */
export function toioToSim(x: number, y: number, degrees: number): SimPose {
  const th = -(degrees * Math.PI) / 180
  return { x, y: FLIP - y, theta: Math.atan2(Math.sin(th), Math.cos(th)) }
}

/** toio座標 → A3横のマット上の位置 [mm]（左上が原点、下向きが正）。 */
export function toioToPageMm(x: number, y: number): { x: number; y: number } {
  return { x: (x - MAT_X[0]) * MM_PER_UNIT, y: (y - MAT_Y[0]) * MM_PER_UNIT }
}

// --- 接続と位置の状態 ---

/** BLEの接続の状態（toioとの通信ができているか）。 */
export type LinkState = 'unsupported' | 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error'
/** 読み取りセンサーの状態（Position IDを読めているか）。BLEの接続とは、別に持つ。 */
export type IdState = 'unknown' | 'position' | 'standard' | 'none'

export interface Pose {
  x: number
  y: number
  angle: number // 度（0〜360。toio座標の向き）
  sensorX: number
  sensorY: number
  sensorAngle: number
}

export interface ToioSnapshot {
  link: LinkState
  id: IdState
  pose: Pose | null // 最後に読めた位置
  lastAt: number | null // 最後に通知を受けた時刻 [ms]
  rateHz: number | null // 通知の頻度（直近）
  error: string | null // 利用者に見せてよい、短い案内（内部の情報は入れない）
}

export interface BleTransport {
  /** 機器を選んで接続し、読み取りセンサーの通知を始める。失敗したら、例外。 */
  connect(): Promise<void>
  disconnect(): void
  onNotify(cb: (data: DataView) => void): void
  onDisconnect(cb: () => void): void
}

const RATE_WINDOW = 20 // 頻度は、直近これだけの通知で測る

export class ToioLink {
  private snap: ToioSnapshot
  private listeners = new Set<() => void>()
  private times: number[] = []
  private readonly transport: BleTransport | null
  private readonly now: () => number

  constructor(transport: BleTransport | null, now: () => number = () => Date.now()) {
    this.transport = transport
    this.now = now
    this.snap = { link: transport ? 'idle' : 'unsupported', id: 'unknown', pose: null, lastAt: null, rateHz: null, error: null }
    transport?.onNotify((d) => this.handle(d))
    transport?.onDisconnect(() => this.set({ link: 'disconnected', id: 'unknown', rateHz: null }))
  }

  getSnapshot = (): ToioSnapshot => this.snap

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  async connect(): Promise<void> {
    if (!this.transport || this.snap.link === 'connecting' || this.snap.link === 'connected') return
    this.times = []
    this.set({ link: 'connecting', id: 'unknown', pose: null, lastAt: null, rateHz: null, error: null })
    try {
      await this.transport.connect()
      this.set({ link: 'connected' })
    } catch (e) {
      // 機器の選択を閉じた（キャンセル）は、エラーではない。それ以外は、短い案内だけを出す（内部の情報は、出さない）
      const cancelled = e instanceof Error && e.name === 'NotFoundError'
      this.set({ link: cancelled ? 'idle' : 'error', error: cancelled ? null : 'toioに接続できませんでした。toioの電源と、近さを確かめて、もう一度お試しください。' })
    }
  }

  disconnect(): void {
    if (!this.transport || (this.snap.link !== 'connected' && this.snap.link !== 'connecting')) return // 接続していないときは、何もしない
    this.transport.disconnect()
    this.set({ link: 'disconnected', id: 'unknown', rateHz: null })
  }

  private handle(data: DataView): void {
    const ev = parseIdNotification(data)
    if (!ev) return
    const t = this.now()
    if (ev.kind === 'position') {
      this.times.push(t)
      if (this.times.length > RATE_WINDOW) this.times.shift()
      const span = this.times[this.times.length - 1] - this.times[0]
      const rateHz = this.times.length >= 2 && span > 0 ? ((this.times.length - 1) * 1000) / span : null
      const { x, y, angle, sensorX, sensorY, sensorAngle } = ev
      this.set({ id: 'position', pose: { x, y, angle, sensorX, sensorY, sensorAngle }, lastAt: t, rateHz })
    } else if (ev.kind === 'standard') {
      this.set({ id: 'standard', lastAt: t })
    } else if (ev.kind === 'positionMissed') {
      this.set({ id: 'none', lastAt: t })
    } else {
      this.set({ id: 'none', lastAt: t }) // Standard ID から外れた
    }
  }

  private set(patch: Partial<ToioSnapshot>): void {
    this.snap = { ...this.snap, ...patch }
    this.listeners.forEach((cb) => cb())
  }
}

// --- Web Bluetooth（本物の接続） ---

interface BtCharacteristic extends EventTarget {
  value?: DataView
  startNotifications(): Promise<BtCharacteristic>
}
interface BtServer {
  connected: boolean
  connect(): Promise<BtServer>
  disconnect(): void
  getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<BtCharacteristic> }>
}
interface BtDevice extends EventTarget {
  gatt?: BtServer
}
interface BtApi {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<BtDevice>
}

const bluetoothOf = (nav: unknown): BtApi | undefined => (nav as { bluetooth?: BtApi } | undefined)?.bluetooth

/** このブラウザで、Web Bluetooth が使えるか（フィーチャー検出。iOS Safari は、使えない）。 */
export function webBluetoothSupported(nav: unknown = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  return typeof bluetoothOf(nav)?.requestDevice === 'function'
}

/** Web Bluetooth の接続。使えないときは null（呼び出し側は、'unsupported' の状態にする）。 */
export function createWebBluetoothTransport(nav: unknown = typeof navigator === 'undefined' ? undefined : navigator): BleTransport | null {
  const bt = bluetoothOf(nav)
  if (!bt || typeof bt.requestDevice !== 'function') return null
  let device: BtDevice | null = null
  let notify: (d: DataView) => void = () => {}
  let gone: () => void = () => {}
  return {
    async connect() {
      device = await bt.requestDevice({ filters: [{ services: [TOIO_SERVICE_UUID] }] })
      device.addEventListener('gattserverdisconnected', () => gone())
      const server = await device.gatt!.connect()
      const service = await server.getPrimaryService(TOIO_SERVICE_UUID)
      const ch = await service.getCharacteristic(TOIO_ID_CHARACTERISTIC_UUID)
      ch.addEventListener('characteristicvaluechanged', (e) => {
        const v = (e.target as BtCharacteristic).value
        if (v) notify(v)
      })
      await ch.startNotifications()
    },
    disconnect() {
      if (device?.gatt?.connected) device.gatt.disconnect()
    },
    onNotify(cb) {
      notify = cb
    },
    onDisconnect(cb) {
      gone = cb
    },
  }
}
