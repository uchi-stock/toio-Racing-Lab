import { useEffect, useState, type ReactNode } from 'react'
import { getJson, loadCatalog, resolveSelection, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { CONTROLLER_LABELS } from './lib/runs'
import { COLLECTION_VERSION, DEFAULT_VERSION, MM_PER_UNIT, isA3Only, isRealScale, parseVersion, printDir, sourceVersion, type Version } from './lib/query'
import type { Benchmark, Course, Run, Validation } from './lib/types'
import Shell from './Shell'

const REACTION: Record<string, string> = {
  none: '制限なし',
  fast: '速い（判断0.1秒・遅れ0.1秒）',
  human: '人間並み（判断0.25秒・遅れ0.3秒）',
}
const ACTION_DETAIL: Record<string, string> = {
  discrete: '選択式（実機相当の13種類）',
  lookahead: 'AIが先読み距離を決める（左右のモーターは、Pure Pursuitが計算する）',
  lookahead_speed: 'AIが先読み距離と目標速度を決める（左右のモーターは、Pure Pursuitが計算する）',
  lookahead_speed_residual: 'AIが、規則（Pure Pursuit）が決めた先読み距離と目標速度を、直す（0＝規則どおり。左右のモーターは、Pure Pursuitが計算する）',
}
const DEFAULT_REWARD: Record<string, number> = { progress: 1.0, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1 }

/**
 * 情報画面のコースと結果の一覧を読む（#510・#527）。
 * 現在の版（v9）には、コース集（k2）のコース（鈴鹿南コース・筑波サーキット）も足し、印刷用PDFのカードに出す（#538）。
 * 既存コース（オーバル・富士スピードウェイ・鈴鹿サーキット）は残す。
 */
async function loadInfoCatalog(version: Version): Promise<Catalog> {
  const catalog = await loadCatalog(version)
  if (version !== DEFAULT_VERSION) return catalog
  const collection = await getJson<Benchmark>(`results/benchmark_${COLLECTION_VERSION}.json`)
  const added = collection.courses.filter((c) => !catalog.bench.some((x) => x.id === c.id))
  return { ...catalog, bench: [...catalog.bench, ...added] }
}

/** 「コースとモデルの情報」の画面。プレビューで選んでいたコース・モデルを、アドレスで引き継ぐ。 */
export default function InfoScreen() {
  const [params] = useState(() => new URLSearchParams(location.search))
  const version = parseVersion(params.get('v'))
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    loadInfoCatalog(version)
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

  let body: ReactNode = '読み込み中…'
  if (error) body = '読み込めませんでした。'
  else if (course && run) body = <Details course={course} run={run} version={version} courses={catalog?.bench} />

  return (
    <Shell>
      <h2>コースとモデルの情報</h2>
      <div className="info" id="info">
        {body}
      </div>
      <a id="toio-link-info" className="btn-link" href={course ? `toio.html?v=${sourceVersion(version, course.id)}&course=${encodeURIComponent(course.id)}` : 'toio.html'}>実機のtoioとの接続を確かめる（検証用）</a>
    </Shell>
  )
}

/** 検証の成績の文字（完走率と、完走したコースの平均タイム）。 */
export function validationText(v: Validation): string {
  const time = v.mean_lap_time == null ? '' : `・平均 ${v.mean_lap_time.toFixed(2)}秒`
  return `完走 ${Math.round(v.completion_rate * 100)}%${time}`
}

/** アダプティブPure Pursuitの設定の1行（ラベルと値）。広い道・細い道ごと */
function controllerRow(r: Run, k: 'wide' | 'narrow'): [string, string] {
  const where = k === 'wide' ? '広い道' : `幅 ${r.controller?.narrow_below_width} より細い道`
  const params = Object.entries(r.controller?.[k] ?? {}).map(([n, v]) => `${CONTROLLER_LABELS[n] ?? n} ${v}`).join(' / ')
  return [`設定（${where}）`, params]
}

/** 項目名と値の1行（定義リストの中で使う） */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  )
}

/** 見出しのついた区切り（コース・印刷・モデル） */
function Section({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section className="info-section" id={id}>
      <h3>{title}</h3>
      {children}
    </section>
  )
}

/** 種別ごとの、結果の詳しい説明（定義リストの行） */
function KindRows({ r, rw }: { r: Run; rw: Record<string, number> }) {
  if (r.kind === 'ppo') {
    return (
      <>
        <Row label="学習">{`${(r.timesteps ?? 0).toLocaleString()} ステップ、${r.train_seconds} 秒、シード ${r.seed}`}</Row>
        <Row label="報酬の重み">{Object.keys(DEFAULT_REWARD).map((k) => `${k} ${rw[k] ?? DEFAULT_REWARD[k]}`).join(' / ')}</Row>
        {r.model && <Row label="モデルファイル"><a className="btn-link" href={r.model} target="_blank" rel="noopener noreferrer">ダウンロード（zip・新規タブ）</a></Row>}
      </>
    )
  }
  if (r.kind === 'adaptive_pure_pursuit') {
    return (
      <>
        <Row label="種類">学習なしの従来制御（機械学習は使いません）。Pure Pursuitの先読み距離を、速さと前方のカーブに応じて、自動で変えます。連続値の操作だけに対応しています。</Row>
        {r.controller && (['wide', 'narrow'] as const).map((k) => {
          const [label, value] = controllerRow(r, k)
          return <Row key={k} label={label}>{value}</Row>
        })}
      </>
    )
  }
  return <Row label="種類">学習なしの従来制御。AIの比較基準です。</Row>
}

/** 印刷用PDFのボタン（1コース分）。版ごとに、出せるPDFが違う。新規タブで開く（#510） */
function PrintButtons({ c, version }: { c: Course; version: Version }) {
  // 鈴鹿南コース（v9画面）はコース集のPDFを使うため、コースごとの置き場所を引く
  const src = sourceVersion(version, c.id)
  const dir = printDir(src)
  if (isA3Only(version)) {
    return (
      <>
        <a className="btn-link" href={`${dir}${c.id}-a3.pdf`} target="_blank" rel="noopener noreferrer">A3用PDF（入稿用）</a>
        {/* 開発用マット用は、現在の版（v9。PDFはv8と同じコース形なのでprint/v8/）とコース集（k2）だけ配布する（#509）。旧版・アーカイブの画面には出さない */}
        {(src === DEFAULT_VERSION || src === COLLECTION_VERSION) && (
          <a className="btn-link" href={`${dir}${c.id}-a3-devmat.pdf`} target="_blank" rel="noopener noreferrer">開発用マット用PDF</a>
        )}
      </>
    )
  }
  return (
    <>
      <a className="btn-link" href={`${dir}${c.id}-a4.pdf`} target="_blank" rel="noopener noreferrer">A4 紙用</a>
      <a className="btn-link" href={`${dir}${c.id}-a4-film.pdf`} target="_blank" rel="noopener noreferrer">A4 透明フィルム用</a>
      <a className="btn-link" href={`${dir}${c.id}-a3-mat.pdf`} target="_blank" rel="noopener noreferrer">A3 マット用PDF</a>
    </>
  )
}

/** 印刷の案内。コースごとのカードに、PDFのボタンを並べる。選んだコースが先頭 */
function PrintSection({ selected, courses, version }: { selected: Course; courses: Course[]; version: Version }) {
  const mm = (u: number) => `約${Math.round(u * MM_PER_UNIT)}mm`
  const ordered = [selected, ...courses.filter((x) => x.id !== selected.id)]
  return (
    <Section title="印刷用PDF" id="info-print">
      <details className="print-note">
        <summary>購入・入稿・印刷の条件</summary>
      {isA3Only(version) ? (
        <>
        <p>
          印刷サービスへの入稿用です（A3横1枚・実寸・公式プレイマットの座標どおり。塗り足し3mm込みの426×303mm）。
          位置情報（Position ID）のパターンは、PDFに入っていません。印刷サービス（グラフィック社の「toio用プレイマット」）が、印刷するときに付けます。
          入稿の条件は、下の入稿テンプレートを見てください。
        </p>
        <a id="print-template" className="info-link" href="https://www.graphic.jp/download/templates/224" target="_blank" rel="noopener noreferrer">入稿テンプレート（グラフィック社） →</a>
        <p>
          「開発用マット用PDF」は、パターンが印刷済みのtoio開発用プレイマットへ、家庭用プリンターでコースだけを追加印刷する用です（現在の版とコース集のコースだけ）。
          A3横・実寸420×297mmで、色はCMYのみです。100%で印刷し、黒インクを使わない設定にしてください。まず普通紙で試し印刷し、位置と大きさを確かめてください。
        </p>
        </>
      ) : (
        <p>自宅のプリンター用（A4横1枚・実寸。100%で印刷）と、印刷サービスへの入稿用（A3横1枚）です。位置情報のパターンは入っていません（A3マット用は、印刷サービスが付けます）。</p>
      )}
        <p>
          用紙を買って自分で印刷する場合は、位置情報のパターンが印刷済みのtoio開発用A3プレイマットが購入先です。
          データを送って印刷してもらう場合は、toio用プレイマット・カード印刷から注文できます。
        </p>
        <a id="print-paper-shop" className="info-link" href="https://www.switch-science.com/products/6650" target="_blank" rel="noopener noreferrer">購入先: toio開発用A3プレイマット（スイッチサイエンス） →</a>
        <a id="print-service" className="info-link" href="https://www.graphic.jp/lineup/toio_playmat" target="_blank" rel="noopener noreferrer">注文先: toio用プレイマット・カード印刷（グラフィック社） →</a>
      </details>
      <div className="print-cards">
        {ordered.map((c) => {
          const buttons = (
            <div className="print-buttons">
              <PrintButtons c={c} version={version} />
            </div>
          )
          const size = <small>{`幅 ${c.width}（${mm(c.width)}）・全長 ${c.length}（${mm(c.length)}）`}</small>
          // 選択中コースのカードだけ展開し、他コースは折りたたむ。モデル・検証へ短いスクロールで届く（#496）
          return c.id === selected.id ? (
            <div key={c.id} className="print-card selected" data-course={c.id}>
              <strong>{c.label}（選択中）</strong>
              {size}
              {buttons}
            </div>
          ) : (
            <details key={c.id} className="print-card" data-course={c.id}>
              <summary><strong>{c.label}</strong></summary>
              {size}
              {buttons}
            </details>
          )
        })}
      </div>
      <p>印刷物が届いたら、toioとの接続の確認で、選んでいるコース（{selected.label}）の座標が取れることを確かめられます。</p>
      <a className="info-link" href={`toio.html?v=${sourceVersion(version, selected.id)}&course=${encodeURIComponent(selected.id)}`}>toioとの接続の確認を開く →</a>
    </Section>
  )
}

export function Details({ course: c, run: r, version, courses }: { course: Course; run: Run; version: Version; courses?: Course[] }) {
  const rw = r.reward_config ?? {}
  const mm = (u: number) => (isRealScale(version) ? `（約${Math.round(u * MM_PER_UNIT)}mm）` : '')
  const anchors: [string, string][] = [
    ['#info-course', 'コース'],
    ...(isRealScale(version) ? [['#info-print', '印刷'] as [string, string]] : []),
    ['#info-model', 'モデル'],
    ...(r.validation ? [['#info-validation', '検証'] as [string, string]] : []),
  ]
  return (
    <>
      <nav className="info-anchors" aria-label="情報画面の目次">
        {anchors.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
      </nav>
      <Section title="コース" id="info-course">
        <dl>
          <Row label="コース">{c.label}</Row>
          <Row label="幅">{`${c.width}${mm(c.width)}`}</Row>
          <Row label="全長">{`${c.length}${mm(c.length)}`}</Row>
          <Row label="難しさの指標">{String(c.min_radius_ratio)}</Row>
        </dl>
        {c.note && <p>{c.note}</p>}
      </Section>
      {isRealScale(version) && <PrintSection selected={c} courses={courses ?? [c]} version={version} />}
      <Section title="モデル" id="info-model">
        <dl>
          <Row label="名前">{r.name}</Row>
          <Row label="反応の速さ">{REACTION[r.reaction ?? 'none']}</Row>
          <Row label="コースアウト">{r.offtrack === 'respawn' ? 'その場でスピンし、道路中央へ移動して再開（回数の上限なし。制限時間は長め）' : 'その時点で終了'}</Row>
          <Row label="操作">{ACTION_DETAIL[r.action_mode ?? ''] ?? '連続値'}</Row>
          <Row label="登録日時">{formatJst(r.created)}</Row>
          <KindRows r={r} rw={rw} />
        </dl>
        {r.note && <p>{r.note}</p>}
      </Section>
      {r.validation && (
        <Section title="検証の成績" id="info-validation">
          <dl>
            <Row label={`広いランダムな道（${r.validation.episodes}本）`}>{validationText(r.validation.wide)}</Row>
            {r.validation.same && <Row label={`学習と同じ条件の別のコース（${r.validation.episodes}本）`}>{validationText(r.validation.same)}</Row>}
          </dl>
        </Section>
      )}
    </>
  )
}
