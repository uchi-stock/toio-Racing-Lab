import { describe, expect, it, vi } from 'vitest'
import {
  TOIO_BATTERY_CHARACTERISTIC_UUID, TOIO_ID_CHARACTERISTIC_UUID, TOIO_MOTOR_CHARACTERISTIC_UUID, TOIO_SERVICE_UUID,
  ToioLink, createWebBluetoothTransport, encodeMotorCommand, parseBatteryNotification, parseIdNotification,
  toioToPageMm, toioToSim, webBluetoothSupported, type BleTransport,
} from './toio'

const bytes = (...b: number[]) => new DataView(new Uint8Array(b).buffer)
// 技術仕様の例: 0x01, X=0x02c5(709), Y=0x017f(383), 角度=0x0132(306), センサーX=0x02bc(700), Y=0x0182(386), 角度=0x0132(306)
const POSITION = bytes(0x01, 0xc5, 0x02, 0x7f, 0x01, 0x32, 0x01, 0xbc, 0x02, 0x82, 0x01, 0x32, 0x01)

describe('parseIdNotification（読み取りセンサーの通知。リトルエンディアン）', () => {
  it('Position ID: キューブの位置・角度と、センサーの位置・角度（技術仕様の例）', () => {
    expect(parseIdNotification(POSITION)).toEqual({ kind: 'position', x: 709, y: 383, angle: 306, sensorX: 700, sensorY: 386, sensorAngle: 306 })
  })

  it('Standard ID: 値と角度（技術仕様の例: 0x00380000 = 3670016、角度21度）', () => {
    expect(parseIdNotification(bytes(0x02, 0x00, 0x00, 0x38, 0x00, 0x15, 0x00))).toEqual({ kind: 'standard', id: 0x00380000, angle: 21 })
  })

  it('取り除かれた（Position ID・Standard ID）', () => {
    expect(parseIdNotification(bytes(0x03))).toEqual({ kind: 'positionMissed' })
    expect(parseIdNotification(bytes(0x04))).toEqual({ kind: 'standardMissed' })
  })

  it('形式が合わないものは、例外にせず、null（空・短い・未知の種類）。Uint8Array でも読める', () => {
    expect(parseIdNotification(bytes())).toBeNull()
    expect(parseIdNotification(bytes(0x01, 0x00, 0x01))).toBeNull()
    expect(parseIdNotification(bytes(0x02, 0x00))).toBeNull()
    expect(parseIdNotification(bytes(0x09, 0x00))).toBeNull()
    expect(parseIdNotification(new Uint8Array([0x03]))).toEqual({ kind: 'positionMissed' })
  })
})

describe('座標の変換（toio_racer/mat.py と同じ）', () => {
  it('マットの中心は、シミュレーターでも同じ。y は、中心を通る水平線で反転、角度は符号が逆', () => {
    expect(toioToSim(250, 250, 0)).toEqual({ x: 250, y: 250, theta: -0 })
    const s = toioToSim(98, 142, 90)
    expect(s.x).toBe(98)
    expect(s.y).toBe(358) // 左上の角 → シミュレーターでは、y が大きいほうの角
    expect(s.theta).toBeCloseTo(-Math.PI / 2, 9)
    expect(toioToSim(300, 200, 270).theta).toBeCloseTo(Math.PI / 2, 9) // 範囲は -π〜π
  })

  it('A3横のマット上の位置（mm）: 左上の角が原点、右下の角が 420×297mm（縮尺 1.38mm/ユニット）', () => {
    expect(toioToPageMm(98, 142)).toEqual({ x: 0, y: 0 })
    const end = toioToPageMm(402, 358)
    expect(end.x).toBeCloseTo(419.52, 2)
    expect(end.y).toBeCloseTo(298.08, 2)
  })
})

/** 偽の接続。通知は、手で流す。 */
function fakeTransport(opts: { failWith?: Error; motorFail?: boolean } = {}) {
  let notify: (d: DataView) => void = () => {}
  let battery: (d: DataView) => void = () => {}
  let gone: () => void = () => {}
  const t = {
    connect: vi.fn(async () => { if (opts.failWith) throw opts.failWith }),
    disconnect: vi.fn(),
    onNotify: (cb: (d: DataView) => void) => { notify = cb },
    onBattery: (cb: (d: DataView) => void) => { battery = cb },
    onDisconnect: (cb: () => void) => { gone = cb },
    writeMotor: vi.fn(async () => { if (opts.motorFail) throw new Error('write failed') }),
    deviceName: () => 'toio-ABC',
  } satisfies BleTransport
  return { t, emit: (d: DataView) => notify(d), emitBattery: (d: DataView) => battery(d), drop: () => gone() }
}

describe('モーター指令と電池（#40。技術仕様）', () => {
  it('時間指定つき制御（0x02）: 左ID1・右ID2、前進1・後退2、指令値は最大115、持続は10ms単位', () => {
    expect([...encodeMotorCommand({ left: 1, right: -0.5 }, 500)]).toEqual([0x02, 0x01, 0x01, 115, 0x02, 0x02, 58, 50])
    expect([...encodeMotorCommand({ left: 0, right: 0 })]).toEqual([0x02, 0x01, 0x01, 0, 0x02, 0x01, 0, 50])
  })

  it('範囲外・小さい出力・無制限の持続は、安全側に丸める（-1〜1、指令値8未満は0、持続10〜2550ms）', () => {
    expect([...encodeMotorCommand({ left: 9, right: 0.01 }, 0)]).toEqual([0x02, 0x01, 0x01, 115, 0x02, 0x01, 0, 1])
    expect(encodeMotorCommand({ left: Number.NaN, right: 0 }, 99999)[7]).toBe(255)
  })

  it('電池は0〜100%の1バイト。形式が合わなければ null', () => {
    expect(parseBatteryNotification(bytes(80))).toBe(80)
    expect(parseBatteryNotification(bytes())).toBeNull()
    expect(parseBatteryNotification(bytes(101))).toBeNull()
  })
})

describe('ToioLink（接続の状態と、位置の読み取りの状態は、別）', () => {
  it('接続のない環境（Web Bluetoothが無い）は、unsupported。接続しようとしても、何も起きない（例外にならない）', async () => {
    const link = new ToioLink(null)
    expect(link.getSnapshot().link).toBe('unsupported')
    await link.connect()
    link.disconnect()
    expect(link.getSnapshot().link).toBe('unsupported')
  })

  it('接続すると connecting → connected。位置を読むまでは、読み取りの状態は unknown（接続とは別）', async () => {
    const { t } = fakeTransport()
    const link = new ToioLink(t)
    const seen: string[] = []
    link.subscribe(() => seen.push(link.getSnapshot().link))
    expect(link.getSnapshot()).toMatchObject({ link: 'idle', id: 'unknown', pose: null })
    await link.connect()
    expect(seen).toEqual(['connecting', 'connected'])
    expect(link.getSnapshot()).toMatchObject({ link: 'connected', id: 'unknown', pose: null })
    expect(t.connect).toHaveBeenCalledTimes(1)
  })

  it('位置の通知で、最後に読めた位置と、頻度（Hz）を持つ。センサーの位置も、残る', async () => {
    const { t, emit } = fakeTransport()
    let now = 1000
    const link = new ToioLink(t, () => now)
    await link.connect()
    emit(POSITION)
    expect(link.getSnapshot()).toMatchObject({ id: 'position', lastAt: 1000, rateHz: null, pose: { x: 709, y: 383, angle: 306, sensorX: 700, sensorY: 386 } })
    for (let i = 0; i < 10; i++) {
      now += 100
      emit(POSITION) // 100ミリ秒ごと
    }
    expect(link.getSnapshot().rateHz).toBeCloseTo(10, 5)
    expect(link.getSnapshot().lastAt).toBe(2000)
  })

  it('取り除かれると id=none（BLEは、接続のまま）。最後の位置は、残す。Standard ID は、別の状態', async () => {
    const { t, emit } = fakeTransport()
    const link = new ToioLink(t, () => 5)
    await link.connect()
    emit(POSITION)
    emit(bytes(0x03))
    expect(link.getSnapshot()).toMatchObject({ link: 'connected', id: 'none', pose: { x: 709 } })
    emit(bytes(0x02, 0x00, 0x00, 0x38, 0x00, 0x15, 0x00))
    expect(link.getSnapshot()).toMatchObject({ link: 'connected', id: 'standard' })
    emit(bytes(0x04))
    expect(link.getSnapshot().id).toBe('none')
  })

  it('形式の合わない通知は、無視する（状態を変えない）', async () => {
    const { t, emit } = fakeTransport()
    const link = new ToioLink(t)
    await link.connect()
    const before = link.getSnapshot()
    emit(bytes(0x01, 0x00))
    emit(bytes(0x7f))
    expect(link.getSnapshot()).toBe(before)
  })

  it('切断を検出する（機器側の切断）。読み取りの状態と頻度も、分からない状態に戻る。もう一度、接続できる', async () => {
    const { t, emit, drop } = fakeTransport()
    const link = new ToioLink(t, () => 1)
    await link.connect()
    emit(POSITION)
    drop()
    expect(link.getSnapshot()).toMatchObject({ link: 'disconnected', id: 'unknown', rateHz: null })
    await link.connect()
    expect(link.getSnapshot()).toMatchObject({ link: 'connected', pose: null }) // 前の位置は、持ち越さない
    expect(t.connect).toHaveBeenCalledTimes(2)
  })

  it('利用者の切断: disconnect を呼び、disconnected になる', async () => {
    const { t } = fakeTransport()
    const link = new ToioLink(t)
    await link.connect()
    link.disconnect()
    expect(t.disconnect).toHaveBeenCalledTimes(1)
    expect(link.getSnapshot().link).toBe('disconnected')
  })

  it('接続していないときの切断は、何もしない（状態を変えない）', () => {
    const { t } = fakeTransport()
    const link = new ToioLink(t)
    link.disconnect()
    expect(t.disconnect).not.toHaveBeenCalled()
    expect(link.getSnapshot().link).toBe('idle')
  })

  it('接続中・接続済みに、続けて接続しても、二重に接続しない', async () => {
    const { t } = fakeTransport()
    const link = new ToioLink(t)
    await Promise.all([link.connect(), link.connect()])
    await link.connect()
    expect(t.connect).toHaveBeenCalledTimes(1)
  })

  it('接続に失敗したら error。短い案内だけを出し、内部の情報（例外の文面）は出さない', async () => {
    const { t } = fakeTransport({ failWith: new Error('GATT Error: secret internal detail 0xdeadbeef') })
    const link = new ToioLink(t)
    await link.connect()
    const s = link.getSnapshot()
    expect(s.link).toBe('error')
    expect(s.error).toContain('toioに接続できませんでした')
    expect(JSON.stringify(s)).not.toContain('deadbeef')
  })

  it('機器の選択を閉じた（NotFoundError）ときは、エラーにせず、待ち状態に戻る', async () => {
    const e = new Error('User cancelled the requestDevice() chooser.')
    e.name = 'NotFoundError'
    const { t } = fakeTransport({ failWith: e })
    const link = new ToioLink(t)
    await link.connect()
    expect(link.getSnapshot()).toMatchObject({ link: 'idle', error: null })
  })
})

describe('ToioLink の操作と共通の位置データ（#40・#174）', () => {
  it('位置は共通の形（x・y・angle・timestamp・isValid）で持つ。読めなくなると無効になり、現在位置と取り違えない', async () => {
    const { t, emit } = fakeTransport()
    let now = 1000
    const link = new ToioLink(t, () => now)
    await link.connect()
    expect(link.getSnapshot().deviceName).toBe('toio-ABC')
    emit(POSITION)
    expect(link.getObservation()).toEqual({ x: 709, y: 383, angle: 306, timestamp: 1000, isValid: true })
    now += 2000 // 通知が止まって古くなった
    expect(link.getObservation()?.isValid).toBe(false)
    emit(bytes(0x03))
    expect(link.getSnapshot().position).toMatchObject({ x: 709, isValid: false })
  })

  it('電池の通知を持つ。形式の合わない電池通知は無視する', async () => {
    const { t, emitBattery } = fakeTransport()
    const link = new ToioLink(t)
    await link.connect()
    emitBattery(bytes(80))
    expect(link.getSnapshot().battery).toBe(80)
    emitBattery(bytes(200))
    expect(link.getSnapshot().battery).toBe(80)
  })

  it('位置が新しく読めているときだけ動かせる。マットから外れると自動で停止を送る', async () => {
    const { t, emit } = fakeTransport()
    const link = new ToioLink(t, () => 1000)
    await link.connect()
    expect(await link.applyAction({ left: 0.3, right: 0.3 })).toBe(false) // まだ位置が無い
    expect(t.writeMotor).not.toHaveBeenCalled()
    emit(POSITION)
    expect(await link.applyAction({ left: 0.3, right: 0.3 })).toBe(true)
    expect(t.writeMotor).toHaveBeenLastCalledWith(encodeMotorCommand({ left: 0.3, right: 0.3 }))
    expect(link.getSnapshot().motor).toEqual({ left: 0.3, right: 0.3 })
    emit(bytes(0x03)) // マットの外
    await vi.waitFor(() => expect(t.writeMotor).toHaveBeenLastCalledWith(encodeMotorCommand({ left: 0, right: 0 })))
    expect(link.getSnapshot().motor).toBeNull()
    expect(await link.applyAction({ left: 0.3, right: 0.3 })).toBe(false)
  })

  it('停止は接続中なら位置が無くても送れる。切断時は停止を送ってから切る', async () => {
    const { t, emit } = fakeTransport()
    const link = new ToioLink(t, () => 1000)
    expect(await link.stop()).toBe(false)
    await link.connect()
    expect(await link.stop()).toBe(true)
    emit(POSITION)
    await link.applyAction({ left: 0.3, right: -0.3 })
    link.disconnect()
    expect(t.writeMotor).toHaveBeenLastCalledWith(encodeMotorCommand({ left: 0, right: 0 }))
    expect(t.disconnect).toHaveBeenCalledTimes(1)
    expect(link.getSnapshot()).toMatchObject({ link: 'disconnected', motor: null })
    expect(link.getObservation()?.isValid).toBe(false)
  })

  it('モーターを書けない接続・書き込み失敗では、例外にせず false と短い案内を出す', async () => {
    const bare = fakeTransport()
    const noMotor: BleTransport = {
      connect: bare.t.connect, disconnect: bare.t.disconnect,
      onNotify: bare.t.onNotify, onDisconnect: bare.t.onDisconnect,
    }
    const a = new ToioLink(noMotor, () => 1000)
    await a.connect()
    bare.emit(POSITION)
    expect(await a.applyAction({ left: 0.3, right: 0.3 })).toBe(false)

    const failing = fakeTransport({ motorFail: true })
    const b = new ToioLink(failing.t, () => 1000)
    await b.connect()
    failing.emit(POSITION)
    expect(await b.applyAction({ left: 0.3, right: 0.3 })).toBe(false)
    expect(b.getSnapshot().error).toContain('操作できませんでした')
    expect(b.getSnapshot().motor).toBeNull()
  })
})

describe('Web Bluetooth（本物の接続）。フィーチャー検出と、通知の受け渡し', () => {
  it('navigator.bluetooth が無い環境（iOS Safari・jsdom）は、非対応。例外にならず、null', () => {
    expect(webBluetoothSupported({})).toBe(false)
    expect(webBluetoothSupported(undefined)).toBe(false)
    expect(webBluetoothSupported({ bluetooth: {} })).toBe(false)
    expect(createWebBluetoothTransport({})).toBeNull()
    expect(createWebBluetoothTransport(undefined)).toBeNull()
    expect(webBluetoothSupported({ bluetooth: { requestDevice: () => {} } })).toBe(true)
  })

  it('toioのサービスで機器を探し、読み取りセンサーの通知を、受け渡す。切断も伝える', async () => {
    const chListeners: Record<string, (e: { target: unknown }) => void> = {}
    const devListeners: Record<string, () => void> = {}
    const makeCharacteristic = (value: DataView) => {
      const ch = {
        value,
        addEventListener: (n: string, cb: (e: { target: unknown }) => void) => { chListeners[`${value.byteLength}:${n}`] = cb },
        startNotifications: vi.fn(async () => ch),
        readValue: vi.fn(async () => bytes(80)),
        writeValueWithoutResponse: vi.fn(async () => {}),
      }
      return ch
    }
    const characteristic = makeCharacteristic(POSITION)
    const byUuid: Record<string, ReturnType<typeof makeCharacteristic>> = {
      [TOIO_ID_CHARACTERISTIC_UUID]: characteristic,
      [TOIO_MOTOR_CHARACTERISTIC_UUID]: makeCharacteristic(bytes()),
      [TOIO_BATTERY_CHARACTERISTIC_UUID]: makeCharacteristic(bytes(80)),
    }
    const getCharacteristic = vi.fn(async (uuid: string) => byUuid[uuid])
    const server = { connected: true, connect: vi.fn(async () => server), disconnect: vi.fn(), getPrimaryService: vi.fn(async () => ({ getCharacteristic })) }
    const device = { name: 'toio-ABC', gatt: server, addEventListener: (n: string, cb: () => void) => { devListeners[n] = cb } }
    const requestDevice = vi.fn(async () => device)
    const transport = createWebBluetoothTransport({ bluetooth: { requestDevice } })!
    const got: DataView[] = []
    const batteries: DataView[] = []
    const gone = vi.fn()
    transport.onNotify((d) => got.push(d))
    transport.onBattery?.((d) => batteries.push(d))
    transport.onDisconnect(gone)
    await transport.connect()
    expect(requestDevice).toHaveBeenCalledWith({ filters: [{ services: [TOIO_SERVICE_UUID] }] })
    expect(server.getPrimaryService).toHaveBeenCalledWith(TOIO_SERVICE_UUID)
    expect(getCharacteristic).toHaveBeenCalledWith(TOIO_ID_CHARACTERISTIC_UUID)
    expect(getCharacteristic).toHaveBeenCalledWith(TOIO_MOTOR_CHARACTERISTIC_UUID)
    expect(getCharacteristic).toHaveBeenCalledWith(TOIO_BATTERY_CHARACTERISTIC_UUID)
    expect(characteristic.startNotifications).toHaveBeenCalledTimes(1)
    expect(byUuid[TOIO_BATTERY_CHARACTERISTIC_UUID].startNotifications).toHaveBeenCalledTimes(1)
    expect(batteries.map((d) => parseBatteryNotification(d))).toEqual([80]) // 接続時に1回読む
    expect(transport.deviceName?.()).toBe('toio-ABC')
    const command = encodeMotorCommand({ left: 0.3, right: 0.3 })
    await transport.writeMotor?.(command)
    expect(byUuid[TOIO_MOTOR_CHARACTERISTIC_UUID].writeValueWithoutResponse).toHaveBeenCalledWith(command)
    chListeners['13:characteristicvaluechanged']({ target: characteristic })
    expect(got).toEqual([POSITION])
    devListeners.gattserverdisconnected()
    expect(gone).toHaveBeenCalledTimes(1)
    transport.disconnect()
    expect(server.disconnect).toHaveBeenCalledTimes(1)
  })

  it('UUID は、公式の仕様どおり（サービス・読み取りセンサー・モーター・電池）', () => {
    expect(TOIO_SERVICE_UUID).toBe('10b20100-5b3b-4571-9508-cf3efcd7bbae')
    expect(TOIO_ID_CHARACTERISTIC_UUID).toBe('10b20101-5b3b-4571-9508-cf3efcd7bbae')
    expect(TOIO_MOTOR_CHARACTERISTIC_UUID).toBe('10b20102-5b3b-4571-9508-cf3efcd7bbae')
    expect(TOIO_BATTERY_CHARACTERISTIC_UUID).toBe('10b20108-5b3b-4571-9508-cf3efcd7bbae')
  })
})
