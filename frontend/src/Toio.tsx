import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import PrintCheck from './PrintCheck'
import Shell from './Shell'
import {
  POSITION_STALE_MS, ToioLink, createWebBluetoothTransport, toioToPageMm, toioToSim,
  type BleTransport, type IdState, type LinkState, type Pose, type ToioSnapshot,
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
const MOTOR_SPEED = 0.3 // 確認用の低速（左右モーター出力 -1〜1）。1回の押下で、短時間だけ動く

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

/** 画面上部の大きな状態表示（#481）。診断情報は、この下にまとめる。 */
function StatusHero({ link, id }: { link: LinkState; id: IdState }) {
  return (
    <div className="toio-status-hero" id="toio-status-hero" data-state={link} role="status">
      <span className="toio-status-label">接続の状態</span>
      <strong id="toio-link">{LINK_LABELS[link]}</strong>
      <span id="toio-id">{ID_LABELS[id]}</span>
    </div>
  )
}

/** 座標などの診断情報（#481）。状態表示の下にまとめる。 */
function Diagnostics({ snap, age }: { snap: ToioSnapshot; age: number | null }) {
  let valid = '無効（最後に読めた位置）'
  if (snap.position == null) valid = 'まだ読めていません'
  else if (snap.position.isValid && snap.id === 'position') valid = '有効（現在位置）'
  return (
    <>
      <h2>診断情報</h2>
      <dl className="run-params" id="toio-status">
        <dt>接続したtoio</dt>
        <dd id="toio-device">{snap.deviceName ?? '—'}</dd>
        <dt>電池の残り</dt>
        <dd id="toio-battery">{snap.battery == null ? '—' : `${snap.battery}%`}</dd>
        <dt>位置の有効性</dt>
        <dd id="toio-valid">{valid}</dd>
        {snap.pose && <PoseRows pose={snap.pose} />}
        <dt>通知の頻度</dt>
        <dd id="toio-rate">{snap.rateHz == null ? '—' : `${snap.rateHz.toFixed(1)} 回／秒`}</dd>
        <dt>最後の受信</dt>
        <dd id="toio-age">{age == null ? '—' : `${(age / 1000).toFixed(1)} 秒前`}</dd>
      </dl>
    </>
  )
}

/** 実機の操作の確認（#40）。低速で短時間だけ動かす。位置が読めていないときは、停止以外を押せない。 */
function MotorControls({ link, canDrive, connected }: { link: ToioLink; canDrive: boolean; connected: boolean }) {
  const drive = (left: number, right: number) => { void link.applyAction({ left, right }) }
  return (
    <>
      <h2>モーターの操作（確認用）</h2>
      <div className="info" id="toio-motor-note">低速で、短時間だけ動きます。位置が読めなくなると、自動で止まります。広い場所で確かめてください。</div>
      <div className="ctl-row">
        <button type="button" id="toio-motor-forward" disabled={!canDrive} onClick={() => drive(MOTOR_SPEED, MOTOR_SPEED)}>前進</button>
        <button type="button" id="toio-motor-back" disabled={!canDrive} onClick={() => drive(-MOTOR_SPEED, -MOTOR_SPEED)}>後退</button>
        <button type="button" id="toio-motor-left" disabled={!canDrive} onClick={() => drive(-MOTOR_SPEED, MOTOR_SPEED)}>左回転</button>
        <button type="button" id="toio-motor-right" disabled={!canDrive} onClick={() => drive(MOTOR_SPEED, -MOTOR_SPEED)}>右回転</button>
        <button type="button" id="toio-motor-stop" disabled={!connected} onClick={() => { void link.stop() }}>停止</button>
      </div>
    </>
  )
}

/** このページのURLをコピーする。Clipboard APIが使えないときは、一時的な入力欄で試す（#481）。 */
async function copyPageUrl(): Promise<boolean> {
  const url = location.href
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url)
      return true
    }
  } catch {
    // 下の方法で、もう一度試す
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = url
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

/** 非対応ブラウザから、Bluefyへ移る案内（#481）。URLコピーと、移行の手順をその場に出す。 */
function UnsupportedGuide() {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle')
  return (
    <div className="info toio-guide" id="toio-unsupported" role="status">
      <div>このブラウザでは、toioに接続できません（Web Bluetoothが使えません）。iPhoneでは、Web Bluetoothに対応したブラウザアプリ（例: Bluefy）で、このページを開いてください。</div>
      <ol className="toio-steps">
        <li>下のボタンで、このページのURLをコピーする</li>
        <li>Bluefyを開く（入っていないときは、App Storeで入れる）</li>
        <li>コピーしたURLを貼って開き、「toioに接続する」を押す</li>
      </ol>
      <button
        type="button" id="toio-copy-url"
        onClick={() => { void copyPageUrl().then((ok) => setCopied(ok ? 'done' : 'failed')) }}
      >
        このページのURLをコピー
      </button>
      {copied === 'done' && <div id="toio-copied" role="status">コピーしました。Bluefyを開いて、URLを貼ってください。</div>}
      {copied === 'failed' && <div id="toio-copied" role="status">コピーできませんでした。下のURLを長押ししてコピーしてください。</div>}
      <div className="toio-url" id="toio-url">{location.href}</div>
    </div>
  )
}

/** 接続エラー・切断のときの、確認の順序（#481）。再接続のボタンは、この直下に出る。 */
function Troubleshoot({ link }: { link: LinkState }) {
  return (
    <div className="info toio-guide" id="toio-troubleshoot">
      <div>{link === 'disconnected' ? '切断されました。次の順に確かめて、もう一度接続してください。' : '次の順に確かめて、もう一度接続してください。'}</div>
      <ol className="toio-steps">
        <li>toioの電源が入っているか</li>
        <li>この端末のBluetoothがオンか</li>
        <li>toioがこの端末の近くにあるか</li>
        <li>toioがマットの上に、平らに置かれているか</li>
      </ol>
    </div>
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
  const stale = snap.link === 'connected' && snap.id === 'position' && age != null && age > POSITION_STALE_MS
  const busy = snap.link === 'connecting' || snap.link === 'connected'
  const retry = snap.link === 'error' || snap.link === 'disconnected'
  return (
    <Shell>
      <h2>toioとの接続（確認用）</h2>
      <StatusHero link={snap.link} id={snap.id} />
      {stale && <div className="info" id="toio-stale" role="status">位置の通知が止まっています。toioが、マットの上にいるか、確かめてください。</div>}
      {snap.link === 'unsupported' && <UnsupportedGuide />}
      {snap.error && <div className="login-error" id="toio-error" role="alert">{snap.error}</div>}
      {retry && <Troubleshoot link={snap.link} />}
      <div className="ctl-row">
        <button type="button" id="toio-connect" disabled={snap.link === 'unsupported' || busy} onClick={() => link.connect()}>{retry ? 'もう一度接続する' : 'toioに接続する'}</button>
        <button type="button" id="toio-disconnect" disabled={!busy} onClick={() => link.disconnect()}>切断する</button>
      </div>
      <div className="info" id="toio-privacy">位置の情報は、この端末の中だけで使います。外へは送りません。ログインも、要りません。</div>
      <Diagnostics snap={snap} age={age} />
      <MotorControls link={link} canDrive={snap.link === 'connected' && snap.id === 'position' && !stale} connected={snap.link === 'connected'} />
      <PrintCheck pose={snap.pose} />
      <div className="run-note">座標の単位は、ミリメートルではありません（toio独自。縮尺は、1ユニット≒1.38mmの導出値で、実機で確かめる途中です）。</div>
    </Shell>
  )
}
