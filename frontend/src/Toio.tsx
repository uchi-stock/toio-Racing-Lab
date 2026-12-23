import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import PrintCheck from './PrintCheck'
import Shell from './Shell'
import {
  ToioLink, createWebBluetoothTransport, toioToPageMm, toioToSim, type BleTransport, type IdState, type LinkState, type Pose,
} from './lib/toio'

// toioとの接続の確認用の画面（#174）。接続・位置の読み取りの状態と、座標を見る。
// ログイン不要。位置情報は、この端末の中だけで使い、外へは送らない。

const LINK_LABELS: Record<LinkState, string> = {
  unsupported: '使えません（このブラウザは、Web Bluetoothに非対応です）',
  idle: '未接続',
  connecting: '接続中…',
  connected: '接続しています',
  disconnected: '切断されました',
  error: '接続できませんでした',
}
const ID_LABELS: Record<IdState, string> = {
  unknown: 'まだ読めていません',
  position: '位置を読めています',
  standard: 'カード（Standard ID）の上にいます',
  none: '読めていません（マットの外か、浮いています）',
}
const STALE_MS = 1500 // 位置を読めている状態で、これより長く通知が来なければ、止まっているとみなす

/** 一定の間隔で、いまの時刻を返す（active のときだけ）。最後の受信からの時間の表示に使う。 */
function useNow(intervalMs: number, active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs, active])
  return now
}

function PoseRows({ pose }: { pose: Pose }) {
  const sim = toioToSim(pose.x, pose.y, pose.angle)
  const mm = toioToPageMm(pose.x, pose.y)
  return (
    <>
      <dt>座標（toio）</dt>
      <dd id="toio-pose">x {pose.x}・y {pose.y}・角度 {pose.angle}°</dd>
      <dt>読み取りセンサー</dt>
      <dd id="toio-sensor">x {pose.sensorX}・y {pose.sensorY}・角度 {pose.sensorAngle}°</dd>
      <dt>シミュレーターの座標</dt>
      <dd id="toio-sim">x {sim.x}・y {sim.y}・角度 {Math.round((sim.theta * 180) / Math.PI)}°</dd>
      <dt>A3マット上の位置</dt>
      <dd id="toio-mm">横 {mm.x.toFixed(0)}mm・縦 {mm.y.toFixed(0)}mm（左上が原点）</dd>
    </>
  )
}

/**
 * ``transport`` を渡すと、その接続を使う（試験用の偽物）。渡さないと、ブラウザの Web Bluetooth を使う。
 * Web Bluetooth が無いブラウザ（iOS Safari）では、接続できない旨を出す（例外にしない）。
 */
export default function Toio({ transport }: { transport?: BleTransport | null }) {
  const link = useMemo(() => new ToioLink(transport === undefined ? createWebBluetoothTransport() : transport), [transport])
  const snap = useSyncExternalStore(link.subscribe, link.getSnapshot)
  const now = useNow(500, snap.link === 'connected')
  useEffect(() => () => link.disconnect(), [link]) // 画面を離れたら、切る

  const age = snap.lastAt == null ? null : Math.max(0, now - snap.lastAt)
  const stale = snap.link === 'connected' && snap.id === 'position' && age != null && age > STALE_MS
  const busy = snap.link === 'connecting' || snap.link === 'connected'
  return (
    <Shell>
      <h2>toioとの接続（確認用）</h2>
      <div className="info" id="toio-privacy">位置の情報は、この端末の中だけで使います。外へは送りません。ログインも、要りません。</div>
      {snap.link === 'unsupported' && (
        <div className="info" id="toio-unsupported" role="status">
          このブラウザでは、toioに接続できません（Web Bluetoothが使えません）。iPhoneでは、Web Bluetoothに対応したブラウザアプリ（例: Bluefy）で、このページを開いてください。
        </div>
      )}
      <div className="ctl-row">
        <button type="button" id="toio-connect" disabled={snap.link === 'unsupported' || busy} onClick={() => link.connect()}>toioに接続する</button>
        <button type="button" id="toio-disconnect" disabled={!busy} onClick={() => link.disconnect()}>切断する</button>
      </div>
      {snap.error && <div className="login-error" id="toio-error" role="alert">{snap.error}</div>}
      <dl className="run-params" id="toio-status">
        <dt>接続の状態</dt>
        <dd id="toio-link">{LINK_LABELS[snap.link]}</dd>
        <dt>位置の読み取り</dt>
        <dd id="toio-id">{ID_LABELS[snap.id]}</dd>
        {snap.pose && <PoseRows pose={snap.pose} />}
        <dt>通知の頻度</dt>
        <dd id="toio-rate">{snap.rateHz == null ? '—' : `${snap.rateHz.toFixed(1)} 回／秒`}</dd>
        <dt>最後の受信</dt>
        <dd id="toio-age">{age == null ? '—' : `${(age / 1000).toFixed(1)} 秒前`}</dd>
      </dl>
      {stale && <div className="info" id="toio-stale" role="status">位置の通知が止まっています。toioが、マットの上にいるか、確かめてください。</div>}
      <PrintCheck pose={snap.pose} />
      <div className="run-note">座標の単位は、ミリメートルではありません（toio独自。縮尺は、1ユニット≒1.38mmの導出値で、実機で確かめる途中です）。</div>
    </Shell>
  )
}
