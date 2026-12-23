import { useEffect, useState, type ReactNode } from 'react'
import { loadCatalog, resolveSelection, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { CONTROLLER_LABELS } from './lib/runs'
import { MM_PER_UNIT, buildQuery, isA3Only, isRealScale, parseVersion, printDir, type Version } from './lib/query'
import type { Course, Run, Validation } from './lib/types'
import Shell from './Shell'

const REACTION: Record<string, string> = {
  none: '制限なし',
  fast: '速い（判断0.1秒・遅れ0.1秒）',
  human: '人間並み（判断0.25秒・遅れ0.3秒）',
}
const DEFAULT_REWARD: Record<string, number> = { progress: 1.0, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1 }

/** 「コースとモデルの情報」の画面。プレビューで選んでいたコース・モデルを、アドレスで引き継ぐ。 */
export default function InfoScreen() {
  const [params] = useState(() => new URLSearchParams(location.search))
  const version = parseVersion(params.get('v'))
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    loadCatalog(version)
      .then((c) => alive && setCatalog(c))
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [version])

  const sel = catalog ? resolveSelection(params, catalog) : null
  const course = catalog?.bench.find((c) => c.id === sel?.courseId)
  const run = catalog?.runs.find((r) => r.id === sel?.runId)
  const back = sel ? `./?${buildQuery(version, sel.courseId, sel.runId)}` : './'

  let body: ReactNode = '読み込み中…'
  if (error) body = '読み込めませんでした。'
  else if (course && run) body = <Details course={course} run={run} version={version} />

  return (
    <Shell>
      <div className="sub">
        <a id="back" href={back}>← プレビューへ戻る</a>
      </div>
      <h2 style={{ marginTop: 6 }}>コースとモデルの情報</h2>
      <div className="info" id="info">
        {body}
      </div>
      <a id="toio-link-info" className="info-link" href="toio.html">実機のtoioとの接続を確かめる（検証用）</a>
    </Shell>
  )
}

/** 検証の成績の文字（完走率と、完走したコースの平均タイム）。 */
export function validationText(v: Validation): string {
  const time = v.mean_lap_time == null ? '' : `・平均 ${v.mean_lap_time.toFixed(2)}秒`
  return `完走 ${Math.round(v.completion_rate * 100)}%${time}`
}

/** アダプティブPure Pursuitの設定の1行。広い道・細い道ごと */
function controllerLine(r: Run, k: 'wide' | 'narrow') {
  const where = k === 'wide' ? '広い道' : `幅 ${r.controller?.narrow_below_width} より細い道`
  const params = Object.entries(r.controller?.[k] ?? {}).map(([n, v]) => `${CONTROLLER_LABELS[n] ?? n} ${v}`).join(' / ')
  return `設定（${where}）: ${params}`
}

/** 種別ごとの、結果の詳しい説明 */
function KindDetails({ r, rw }: { r: Run; rw: Record<string, number> }) {
  if (r.kind === 'ppo') {
    return (
        <>
          <div>学習: {(r.timesteps ?? 0).toLocaleString()} ステップ、{r.train_seconds} 秒、シード {r.seed}</div>
          <div>報酬の重み: {Object.keys(DEFAULT_REWARD).map((k) => `${k} ${rw[k] ?? DEFAULT_REWARD[k]}`).join(' / ')}</div>
          {r.model && <div><a href={r.model}>モデルファイル（zip）</a></div>}
        </>
    )
  }
  if (r.kind === 'adaptive_pure_pursuit') {
    return (
        <>
          <div>学習なしの従来制御（機械学習は使いません）。Pure Pursuitの先読み距離を、速さと前方のカーブに応じて、自動で変えます。連続値の操作だけです。</div>
          {r.controller && (
            <>
              {(['wide', 'narrow'] as const).map((k) => (
                <div key={k}>
                  {controllerLine(r, k)}
                </div>
              ))}
            </>
          )}
        </>
    )
  }
  return (
        <div>学習なしの従来制御。AIの比較基準です。</div>
  )
}

export function Details({ course: c, run: r, version }: { course: Course; run: Run; version: Version }) {
  const dir = printDir(version)
  const rw = r.reward_config ?? {}
  const mm = (u: number) => (isRealScale(version) ? `（約${Math.round(u * MM_PER_UNIT)}mm）` : '')
  return (
    <>
      <div>{`コース: ${c.label}（幅 ${c.width}${mm(c.width)}、全長 ${c.length}${mm(c.length)}、難しさの指標 ${c.min_radius_ratio}）`}</div>
      {c.note && <div>{c.note}</div>}
      {isA3Only(version) && (
        <>
          <div>
            印刷サービスへの入稿用（A3横1枚・実寸・公式プレイマットの座標どおり。塗り足し3mm込みの426×303mm）: <a href={`${dir}${c.id}-a3.pdf`}>A3用PDF</a>
          </div>
          <div>
            位置情報（Position ID）のパターンは、PDFに入っていません。印刷サービス（グラフィック社の「toio用プレイマット」）が、印刷するときに付けます。
            入稿の条件は、<a id="print-template" href="https://www.graphic.jp/download/templates/224" target="_blank" rel="noopener noreferrer">入稿テンプレート（グラフィック社）</a>を見てください。
          </div>
          <div>印刷物が届いたら、<a href="toio.html">toioとの接続の確認</a>で、座標が取れることを確かめられます。</div>
        </>
      )}
      {isRealScale(version) && !isA3Only(version) && (
        <>
          <div>
            自宅のプリンター（A4横1枚・実寸。100%で印刷）: <a href={`${dir}${c.id}-a4.pdf`}>紙用</a> / <a href={`${dir}${c.id}-a4-film.pdf`}>透明フィルム用</a>
          </div>
          <div>
            印刷サービスへの入稿用（A3横1枚・公式プレイマットの座標どおり）: <a href={`${dir}${c.id}-a3-mat.pdf`}>A3マット用PDF</a>
          </div>
          <div>どちらも、位置情報のパターンは入っていません（A3マット用は、印刷サービスが付けます）。</div>
        </>
      )}
      <div>反応の速さ: {REACTION[r.reaction ?? 'none']}</div>
      <div>コースアウト: {r.offtrack === 'respawn' ? 'その場でスピンし、道路中央へ移動して再開（回数の上限なし。制限時間は長め）' : 'その時点で終了'}</div>
      <div>操作: {r.action_mode === 'discrete' ? '選択式（実機相当の13種類）' : '連続値'}</div>
      {r.note && <div>{r.note}</div>}
      <div>登録日時: {formatJst(r.created)}</div>
      {r.validation && (
        <>
          <div>{`検証（学習に使っていない、広いランダムな道 ${r.validation.episodes}本）: ${validationText(r.validation.wide)}`}</div>
          {r.validation.same && <div>{`検証（学習と同じ条件の、別のコース ${r.validation.episodes}本）: ${validationText(r.validation.same)}`}</div>}
        </>
      )}
      <KindDetails r={r} rw={rw} />
    </>
  )
}
