// toio コア キューブとの BLE 接続、位置情報（Position ID）の取得（#174）と、
// 左右モーターの操作・電池・安全停止（#40）。自動運転そのものは #7。
// 仕様の出典: toio コア キューブ 技術仕様（読み取りセンサー・モーター・電池）。docs/toio-ble.md にまとめている。
// 位置情報は、この端末の外へ送らない。
//
// BLE は、差し替えられる形（BleTransport）にしている。画面・状態の管理は、偽物で試せる。本物は、Web Bluetooth。
// iOS Safari には Web Bluetooth が無い。非対応のときは、例外にせず、'unsupported' の状態にする（#174）。

export const TOIO_SERVICE_UUID = '10b20100-5b3b-4571-9508-cf3efcd7bbae'
export const TOIO_ID_CHARACTERISTIC_UUID = '10b20101-5b3b-4571-9508-cf3efcd7bbae' // 読み取りセンサー（Read / Notify）
export const TOIO_MOTOR_CHARACTERISTIC_UUID = '10b20102-5b3b-4571-9508-cf3efcd7bbae' // モーター（Write）
export const TOIO_BATTERY_CHARACTERISTIC_UUID = '10b20108-5b3b-4571-9508-cf3efcd7bbae' // 電池（Read / Notify）

/** 位置の通知がこれより長く来なければ、古い位置として無効にする（#174・#40 の安全停止）。 */
export const POSITION_STALE_MS = 1500
/** モーター指令の既定の持続時間。次の指令が来なければ、toio側で止まる（無制限の指令は出さない）。 */
export const MOTOR_DEFAULT_DURATION_MS = 500
const MOTOR_MAX_COMMAND = 115 // 実際の車輪速度が変わるのは指令値 8〜115（技術仕様）
const MOTOR_MIN_COMMAND = 8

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

/** 電池の通知を読む。0〜100（%・10刻み）の1バイト。形式が合わなければ null。 */
export function parseBatteryNotification(data: DataView | Uint8Array): number | null {
  const v = data instanceof DataView ? data : new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (v.byteLength < 1) return null
  const level = v.getUint8(0)
  return level <= 100 ? level : null
}

/** シミュレーターと同じ形の左右モーター出力（-1〜1）。正が前進、負が後退、0が停止。 */
export interface MotorAction { left: number; right: number }

const clampUnit = (v: number): number => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0)

function motorPart(id: number, value: number): [number, number, number] {
  const command = Math.round(Math.abs(clampUnit(value)) * MOTOR_MAX_COMMAND)
  return [id, value < 0 ? 0x02 : 0x01, command < MOTOR_MIN_COMMAND ? 0 : command]
}

/**
 * 時間指定つきモーター制御（制御種別 0x02）の8バイトを作る（技術仕様）。
 * 持続時間は10ms単位で 10〜2550ms に丸める。0（無制限）は安全のため使わない。
 */
export function encodeMotorCommand(action: MotorAction, durationMs: number = MOTOR_DEFAULT_DURATION_MS): Uint8Array<ArrayBuffer> {
  const duration = Math.max(1, Math.min(255, Math.round((Number.isFinite(durationMs) ? durationMs : MOTOR_DEFAULT_DURATION_MS) / 10)))
  return new Uint8Array([0x02, ...motorPart(0x01, action.left), ...motorPart(0x02, action.right), duration])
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

/** 共通の位置データ（#174）。読めなくなったら、最後の座標を残したまま isValid=false にする。 */
export interface PositionSample {
  x: number
  y: number
  angle: number // 度（0〜360。toio座標の向き）
  timestamp: number // この位置を読めた時刻 [ms]
  isValid: boolean // 現在位置として使ってよいか（切断・読み取り不能・古い位置は false）
}

export interface ToioSnapshot {
  link: LinkState
  id: IdState
  pose: Pose | null // 最後に読めた位置
  position: PositionSample | null // 共通の形の位置（isValid で、現在位置かどうかを分ける）
  lastAt: number | null // 最後に通知を受けた時刻 [ms]
  rateHz: number | null // 通知の頻度（直近）
  battery: number | null // 電池の残り [%]。まだ取れていなければ null
  deviceName: string | null // 接続したtoioの名前（見分けるため）。分からなければ null
  motor: MotorAction | null // 最後に送った左右モーター出力。停止中・未送信は null
  error: string | null // 利用者に見せてよい、短い案内（内部の情報は入れない）
}

export interface BleTransport {
  /** 機器を選んで接続し、読み取りセンサーの通知を始める。失敗したら、例外。 */
  connect(): Promise<void>
  disconnect(): void
  onNotify(cb: (data: DataView) => void): void
  onDisconnect(cb: () => void): void
  /** モーター指令を書く（#40）。無い接続（取得だけの偽物など）では、操作できない。 */
  writeMotor?(data: Uint8Array<ArrayBuffer>): Promise<void>
  /** 電池の通知を受ける（#40）。 */
  onBattery?(cb: (data: DataView) => void): void
  /** 接続した機器の名前。接続前・不明は null。 */
  deviceName?(): string | null
}

/** シミュレーターと共通の形（#40・設計書の RobotInterface）。 */
export interface RobotInterface {
  getObservation(): PositionSample | null
  applyAction(action: MotorAction, durationMs?: number): Promise<boolean>
  stop(): Promise<boolean>
}

const RATE_WINDOW = 20 // 頻度は、直近これだけの通知で測る

export class ToioLink implements RobotInterface {
  private snap: ToioSnapshot
  private listeners = new Set<() => void>()
  private times: number[] = []
  private readonly transport: BleTransport | null
  private readonly now: () => number

  constructor(transport: BleTransport | null, now: () => number = () => Date.now()) {
    this.transport = transport
    this.now = now
    this.snap = {
      link: transport ? 'idle' : 'unsupported', id: 'unknown', pose: null, position: null, lastAt: null,
      rateHz: null, battery: null, deviceName: null, motor: null, error: null,
    }
    transport?.onNotify((d) => this.handle(d))
    transport?.onBattery?.((d) => {
      const battery = parseBatteryNotification(d)
      if (battery != null) this.set({ battery })
    })
    transport?.onDisconnect(() => this.set({
      link: 'disconnected', id: 'unknown', rateHz: null, motor: null,
      position: this.snap.position ? { ...this.snap.position, isValid: false } : null,
    }))
  }

  getSnapshot = (): ToioSnapshot => this.snap

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  async connect(): Promise<void> {
    if (!this.transport || this.snap.link === 'connecting' || this.snap.link === 'connected') return
    this.times = []
    this.set({
      link: 'connecting', id: 'unknown', pose: null, position: null, lastAt: null, rateHz: null,
      battery: null, deviceName: null, motor: null, error: null,
    })
    try {
      await this.transport.connect()
      this.set({ link: 'connected', deviceName: this.transport.deviceName?.() ?? null })
    } catch (e) {
      // 機器の選択を閉じた（キャンセル）は、エラーではない。それ以外は、短い案内だけを出す（内部の情報は、出さない）
      const cancelled = e instanceof Error && e.name === 'NotFoundError'
      this.set({ link: cancelled ? 'idle' : 'error', error: cancelled ? null : 'toioに接続できませんでした。toioの電源と、近さを確かめて、もう一度お試しください。' })
    }
  }

  disconnect(): void {
    if (!this.transport || (this.snap.link !== 'connected' && this.snap.link !== 'connecting')) return // 接続していないときは、何もしない
    if (this.snap.motor) void this.writeMotor({ left: 0, right: 0 }) // 切る前に、停止を送る（届かなくても、時間指定で止まる）
    this.transport.disconnect()
    this.set({
      link: 'disconnected', id: 'unknown', rateHz: null, motor: null,
      position: this.snap.position ? { ...this.snap.position, isValid: false } : null,
    })
  }

  /** 現在位置として使える位置だけを返す。古い・読めていない位置は isValid=false で返す（取り違え防止）。 */
  getObservation(): PositionSample | null {
    const p = this.snap.position
    if (!p) return null
    const fresh = this.snap.link === 'connected' && this.snap.id === 'position' && this.now() - p.timestamp <= POSITION_STALE_MS
    return { ...p, isValid: p.isValid && fresh }
  }

  /**
   * 左右モーターを動かす（#40）。接続していて、位置が新しく読めているときだけ送る。
   * 指令は時間指定つきなので、次の指令が来なければ toio側で止まる。送れたら true。
   */
  async applyAction(action: MotorAction, durationMs: number = MOTOR_DEFAULT_DURATION_MS): Promise<boolean> {
    if (!this.getObservation()?.isValid) return false
    return this.writeMotor({ left: clampUnit(action.left), right: clampUnit(action.right) }, durationMs)
  }

  /** 停止する。位置が読めていなくても、接続中なら送る。送れたら true。 */
  async stop(): Promise<boolean> {
    if (this.snap.link !== 'connected') return false
    return this.writeMotor({ left: 0, right: 0 })
  }

  private async writeMotor(action: MotorAction, durationMs: number = MOTOR_DEFAULT_DURATION_MS): Promise<boolean> {
    if (!this.transport?.writeMotor) return false
    try {
      await this.transport.writeMotor(encodeMotorCommand(action, durationMs))
    } catch {
      this.set({ motor: null, error: 'toioを操作できませんでした。接続を確かめて、もう一度お試しください。' })
      return false
    }
    this.set({ motor: action.left === 0 && action.right === 0 ? null : action, error: null })
    return true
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
      this.set({
        id: 'position', pose: { x, y, angle, sensorX, sensorY, sensorAngle },
        position: { x, y, angle, timestamp: t, isValid: true }, lastAt: t, rateHz,
      })
    } else {
      // カードの上・マットの外では、最後の座標を現在位置と取り違えないよう無効にし、動いていれば止める（#40）
      const wasMoving = this.snap.motor != null
      this.set({
        id: ev.kind === 'standard' ? 'standard' : 'none', lastAt: t,
        position: this.snap.position ? { ...this.snap.position, isValid: false } : null,
      })
      if (wasMoving) void this.stop()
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
  readValue?(): Promise<DataView>
  writeValueWithoutResponse?(data: BufferSource): Promise<void>
  writeValue?(data: BufferSource): Promise<void>
}
interface BtServer {
  connected: boolean
  connect(): Promise<BtServer>
  disconnect(): void
  getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<BtCharacteristic> }>
}
interface BtDevice extends EventTarget {
  name?: string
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
  let motor: BtCharacteristic | null = null
  let notify: (d: DataView) => void = () => {}
  let battery: (d: DataView) => void = () => {}
  let gone: () => void = () => {}
  const listen = (ch: BtCharacteristic, cb: (d: DataView) => void) => {
    ch.addEventListener('characteristicvaluechanged', (e) => {
      const v = (e.target as BtCharacteristic).value
      if (v) cb(v)
    })
  }
  return {
    async connect() {
      device = await bt.requestDevice({ filters: [{ services: [TOIO_SERVICE_UUID] }] })
      device.addEventListener('gattserverdisconnected', () => gone())
      const server = await device.gatt!.connect()
      const service = await server.getPrimaryService(TOIO_SERVICE_UUID)
      const ch = await service.getCharacteristic(TOIO_ID_CHARACTERISTIC_UUID)
      listen(ch, (v) => notify(v))
      await ch.startNotifications()
      // モーター・電池は、取れなくても位置の取得は続けられるよう、失敗しても接続を失敗にしない
      try {
        motor = await service.getCharacteristic(TOIO_MOTOR_CHARACTERISTIC_UUID)
      } catch { motor = null }
      try {
        const bat = await service.getCharacteristic(TOIO_BATTERY_CHARACTERISTIC_UUID)
        listen(bat, (v) => battery(v))
        await bat.startNotifications()
        if (bat.readValue) battery(await bat.readValue())
      } catch { /* 電池が取れないだけ。位置の取得は続ける */ }
    },
    disconnect() {
      if (device?.gatt?.connected) device.gatt.disconnect()
    },
    onNotify(cb) {
      notify = cb
    },
    onBattery(cb) {
      battery = cb
    },
    onDisconnect(cb) {
      gone = cb
    },
    async writeMotor(data) {
      if (!motor) throw new Error('motor characteristic unavailable')
      if (motor.writeValueWithoutResponse) await motor.writeValueWithoutResponse(data)
      else if (motor.writeValue) await motor.writeValue(data)
      else throw new Error('motor characteristic is not writable')
    },
    deviceName() {
      return device?.name ?? null
    },
  }
}
