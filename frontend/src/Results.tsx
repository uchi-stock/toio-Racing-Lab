import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Modal from './Modal'
import { ResultsHelp } from './ResultsHelp'
import { RunCard } from './RunCard'
import { loadCatalog, loadMergedCatalog, type Catalog } from './lib/data'
import { ARCHIVE_VERSIONS, DEFAULT_VERSION, buildQuery, isArchiveVersion, isPlayable, parseVersion, type Version } from './lib/query'
import { formatJstShort } from './lib/format'
import { UNMEASURED, bestTimes, courseHeaderLines, lapTimeText } from './lib/results'
import {
  DEFAULT_SORT, KIND_FILTER_LABELS, filterByKind, isSortCol, kindLabel, nextSort,
  parseSort, sortQuery, sortTable, type KindFilter, type TableSort,
} from './lib/runs'
import Shell from './Shell'
import { useCloudRuns } from './useCloudRuns'

const VERSION_LABELS: Partial<Record<Version, string>> = {
  v9: '現在のコース（v9）',
  v8: 'v8（走行制約なし）',
  v7: 'A3の3コース（v7）',
  v6: 'A3の3コース（v6）',
  v5: 'A4の3コース（v5）',
  v4: 'A4の3コース（v4）',
  v3: 'A4ランダム5本（v3）',
  v2: '旧コース（v2）',
  v1: '旧コース（v1）',
}

/** 表に最初に出す件数（#341）。並べ替えは全量から行い、「もっと見る」でこの件数ずつ追加する（#490） */
export const DISPLAY_LIMIT = 10

/**
 * 走行履歴の画面（#175・#439）。旧「タイム表」と旧「学習結果」を、1つにまとめた。過去コースも同じ履歴として、最下部の版のボタンで切り替える（#439）。
 * 上: 固定コースのタイム表（種類・コースで絞り、並べ替え、基準との差を出す）。名前をタップすると、詳細（モーダル）（成績・検証・学習のパラメータ）。
 * 版を切り替えると、アドレスも変わる。数字を押すと、そのコース・モデルのプレビューを開く。
 */

/** 走行履歴のアドレス（版・並べ替え・開いている詳細） */
function resultsQuery(version: Version, sort: TableSort, run: string | null): string {
  const runPart = run ? '&run=' + encodeURIComponent(run) : ''
  return `?v=${version}${sortQuery(sort)}${runPart}`
}

/**
 * 開いている詳細（?run=）。アドレスに入るので、共有できる。開くと履歴を1つ足し、ブラウザの「戻る」で閉じる（#227）。
 * 共有されたアドレスで開いたとき（履歴を足していない）は、閉じるときに、アドレスだけを直す。
 */
function useOpenRun(version: Version, sort: TableSort) {
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(location.search).get('run'))
  useEffect(() => {
    const onPop = () => setOpenId(new URLSearchParams(location.search).get('run')) // 「戻る」「進む」で、詳細の開閉が変わる
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const runHref = (id: string) => resultsQuery(version, sort, id)
  const openRun = (id: string) => {
    history.pushState({ modal: true }, '', runHref(id)) // 「戻る」で閉じられるように、履歴を1つ足す
    setOpenId(id)
  }
  const closeRun = () => {
    if (history.state?.modal) {
      history.back() // 足した履歴を戻す（popstate で閉じる）
    } else {
      history.replaceState(history.state, '', resultsQuery(version, sort, null))
      setOpenId(null)
    }
  }
  const stepRun = (id: string) => {
    history.replaceState(history.state, '', runHref(id)) // 前へ・次へは、履歴を足さない
    setOpenId(id)
  }
  return { openId, runHref, openRun, closeRun, stepRun }
}

/** 最初の版。現在はv9とコース集（k2）の統合表で、旧アドレスの ?v=k1 も現在として開く（#431） */
function initialVersion(): Version {
  const v = parseVersion(new URLSearchParams(location.search).get('v'))
  return isArchiveVersion(v) ? v : DEFAULT_VERSION
}

/** 表に出す分（#490）。共有アドレスで11件目以降の詳細を開いている間は、その分まで広げて前へ・次へを使えるようにする */
function shownRuns(sorted: Catalog['runs'], displayLimit: number, openId: string | null): Catalog['runs'] {
  const idx = openId ? sorted.findIndex((r) => r.id === openId) : -1
  const limit = idx >= displayLimit ? Math.ceil((idx + 1) / DISPLAY_LIMIT) * DISPLAY_LIMIT : displayLimit
  return sorted.slice(0, limit)
}

export default function Results() {
  // 現在はv8とコース集（k1）の統合表。旧アドレスの ?v=k1 も、現在として開く（#431）
  const [version, setVersion] = useState<Version>(initialVersion)
  const archive = isArchiveVersion(version)
  const [loaded, setLoaded] = useState<Catalog | null>(null)
  // 読み込みに失敗した版。いまの版と同じときだけ、エラーを出す（版を切り替えたら、effectで戻さなくても、消える）
  const [failedVersion, setFailedVersion] = useState<Version | null>(null)
  const error = failedVersion === version
  const [kind, setKind] = useState<KindFilter>('all')
  const [displayLimit, setDisplayLimit] = useState(DISPLAY_LIMIT) // 「もっと見る」で増える表示件数（#490）
  const [sort, setSort] = useState<TableSort>(() => parseSort(new URLSearchParams(location.search)))

  useEffect(() => {
    let alive = true
    const loading = archive ? loadCatalog(version) : loadMergedCatalog()
    loading
      .then((c) => {
        if (!alive) return
        setLoaded(c)
        const params = new URLSearchParams(location.search) // 並べ替え（?sort=&dir=）と開いている詳細（?run=）は、残す
        history.replaceState(history.state, '', resultsQuery(version, parseSort(params), params.get('run'))) // 読み込めたあとに、アドレスを変える（以前の画面と同じ）
      })
      .catch((e) => {
        console.error(e)
        if (alive) setFailedVersion(version)
      })
    return () => {
      alive = false
    }
  }, [version, archive])

  // 自分のクラウド学習の結果（ログイン中だけ）を、同じ版の表に並べる（#250）
  const cloud = useCloudRuns(version)
  const catalog = useMemo(() => withCloudRuns(loaded, cloud.runs, archive), [loaded, cloud.runs, archive])
  const best = useMemo(() => (catalog ? bestTimes(catalog.bench.map((c) => c.id), catalog.runs) : {}), [catalog])
  // その版にないコースの列を指定されていたら、既定に戻す（アドレスに古い値が残っていても、壊れない）
  const activeSort = catalog && !isSortCol(sort.col, catalog.bench.map((c) => c.id)) ? DEFAULT_SORT : sort
  // 並べ替えは、非表示分も含めた全量から行い、上位から表示件数分だけを出す（#341・#490）
  const sorted = useMemo(() => (catalog ? sortTable(filterByKind(catalog.runs, kind), activeSort) : []), [catalog, kind, activeSort])
  const courses = catalog ? catalog.bench : []
  const { openId, runHref, openRun, closeRun, stepRun } = useOpenRun(version, activeSort)
  const shown = useMemo(() => shownRuns(sorted, displayLimit, openId), [sorted, displayLimit, openId])
  const onSort = (col: string) => {
    const next = nextSort(activeSort, col)
    setSort(next)
    setDisplayLimit(DISPLAY_LIMIT) // 並べ替えたら、表示は上位10件に戻す（#490）
    history.replaceState(history.state, '', resultsQuery(version, next, openId))
  }
  const opened = catalog?.runs.find((r) => r.id === openId) ?? null
  const at = shown.findIndex((r) => r.id === openId)
  const kinds = useMemo(() => new Set<string>([...(catalog?.runs.map((r) => r.kind) ?? []), ...(cloud.runs.length > 0 ? ['mine'] : [])]), [catalog, cloud.runs])

  return (
    <Shell active="results">
      <div className="results-title">
        <h2>走行履歴（固定コース・秒）</h2>
        <ResultsHelp version={version} />
      </div>

      {catalog && (
        <ResultFilters
          kinds={kinds} kind={kind} setKind={(k) => { setKind(k); setDisplayLimit(DISPLAY_LIMIT) }}
        />
      )}

      <ShownCount total={sorted.length} shown={shown.length} />
      {catalog && <ResultsTable catalog={catalog} courses={courses} shown={shown} best={best} version={version} sort={activeSort} onSort={onSort} runHref={runHref} onOpen={openRun} />}
      {catalog && <ShowMore shown={shown.length} total={sorted.length} onMore={() => setDisplayLimit((n) => n + DISPLAY_LIMIT)} />}
      {catalog && shown.length === 0 && <div className="info">この条件に合う結果は、ありません。</div>}
      {error && <div id="msg">データを読み込めませんでした。</div>}
      {cloud.error && <div className="info" id="cloud-error">自分の学習の結果を読み込めませんでした。固定コースの結果だけを出しています。</div>}
      <VersionButtons version={version} setVersion={(v) => { setVersion(v); setDisplayLimit(DISPLAY_LIMIT) }} />

      {catalog && opened && <RunModal catalog={catalog} opened={opened} version={version} shown={shown} at={at} onClose={closeRun} onStep={stepRun} />}
    </Shell>
  )
}

/** 詳細のモーダル（前へ・次へ付き） */
function RunModal({ catalog, opened, version, shown, at, onClose, onStep }: {
  catalog: Catalog; opened: Catalog['runs'][number]; version: Version; shown: Catalog['runs']; at: number
  onClose: () => void; onStep: (id: string) => void
}) {
  return (
    <Modal title={opened.name} onClose={onClose}>
      <RunCard run={opened} runs={catalog.runs} catalog={catalog} version={version} inModal />
      <div className="sheet-nav">
        <button type="button" id="run-prev" disabled={at <= 0} onClick={() => onStep(shown[at - 1].id)}>← 前へ</button>
        <button type="button" id="run-next" disabled={at < 0 || at >= shown.length - 1} onClick={() => onStep(shown[at + 1].id)}>次へ →</button>
      </div>
    </Modal>
  )
}

/** 自分のクラウド学習を表に並べる。現在の版では、計測していないコースを「未計測」にする（#431） */
function withCloudRuns(loaded: Catalog | null, cloudRuns: Catalog['runs'], archive: boolean): Catalog | null {
  if (!loaded) return null
  const mine = archive ? cloudRuns : cloudRuns.map((r) => ({
    ...r,
    unmeasuredCourses: loaded.bench.filter((c) => !(c.id in (r.summary.lap_times ?? {}))).map((c) => c.id),
    summary: { ...r.summary, courses: loaded.bench.length },
  }))
  return { ...loaded, runs: [...loaded.runs, ...mine] }
}

/** 版の切り替え。アーカイブリンクがあった最下部の位置に置く（#439）。現在のv9と、v8〜旧v1の過去コース */
function VersionButtons({ version, setVersion }: { version: Version; setVersion: (v: Version) => void }) {
  return (
    <div className="ctl-row" id="ver">
      {[DEFAULT_VERSION, ...ARCHIVE_VERSIONS].map((v) => (
        <button key={v} type="button" data-ver={v} className={v === version ? 'on' : ''} onClick={() => setVersion(v)}>
          {VERSION_LABELS[v]}
        </button>
      ))}
    </div>
  )
}

/** 「もっと見る」（#490）。全件出ていたら出さない */
function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (shown >= total) return null
  return <button type="button" id="show-more" className="show-more" onClick={onMore}>もっと見る（残り{total - shown}件）</button>
}

/** 上位だけを出しているときの件数（#341・#490） */
function ShownCount({ total, shown }: { total: number; shown: number }) {
  if (total <= shown) return null
  return <div className="info" id="shown-count">全{total}件中、上位{shown}件を表示</div>
}

interface FilterProps {
  kinds: Set<string>
  kind: KindFilter
  setKind: (k: KindFilter) => void
}

/** 種類の絞り込み。コースは、常に全て出す。並べ替えは、表の見出し（#236） */
function ResultFilters({ kinds, kind, setKind }: FilterProps) {
  return (
    <div className="filters" id="filters">
      <div className="ctl-row" id="kind-filter" role="group" aria-label="種類で絞る">
        {(Object.keys(KIND_FILTER_LABELS) as KindFilter[]).filter((k) => k === 'all' || kinds.has(k)).map((k) => (
          <button key={k} type="button" data-kind={k} className={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{KIND_FILTER_LABELS[k]}</button>
        ))}
      </div>
    </div>
  )
}

interface TableProps {
  catalog: Catalog
  courses: Catalog['bench']
  shown: Catalog['runs']
  best: Record<string, number | null>
  version: Version
  sort: TableSort
  onSort: (col: string) => void
  runHref: (id: string) => string
  onOpen: (id: string) => void
}

/** 並べ替えできる見出し。今の列に、向きの矢印が付く（aria-sort も付ける） */
function SortTh({ col, label, sort, onSort }: { col: string; label: ReactNode; sort: TableSort; onSort: (col: string) => void }) {
  const on = sort.col === col
  const ascending = sort.dir === 'asc'
  let ariaSort: 'none' | 'ascending' | 'descending' = 'none'
  if (on) ariaSort = ascending ? 'ascending' : 'descending'
  const arrow = ascending ? ' ▲' : ' ▼'
  return (
    <th aria-sort={ariaSort}>
      <button type="button" className="sort-btn" data-sort-col={col} onClick={() => onSort(col)}>
        {label}{on ? arrow : ''}
      </button>
    </th>
  )
}

/** 合計の欄。全コースを完走していなければ、完走数も出す。その版で計測していない結果は「未計測」（#339） */
function TotalCell({ run, all, courses, digits }: { run: Catalog['runs'][number]; all: boolean; courses: number; digits: number }) {
  if (run.unmeasured) return UNMEASURED
  return (
    <>
      {run.summary.total_time == null ? '-' : run.summary.total_time.toFixed(digits)}
      {run.unmeasuredCourses?.length
        ? <><br />未計測あり</>
        : !all && (<><br />{run.summary.completed}/{run.summary.courses ?? courses}完走</>)}
    </>
  )
}

/**
 * 列幅（%）。スマホ幅でも合計列まで見切れず、モデル名が1文字ずつ折り返されないよう、
 * 列幅を固定配分する（#483）。モデル列に幅を確保し、残りをコース列で分け合う。
 */
export function tableColumnWidths(courseCount: number): { model: number; course: number; total: number; created: number } {
  const model = courseCount >= 5 ? 26 : 30
  const total = 11
  const created = 12
  const course = courseCount > 0 ? (100 - model - total - created) / courseCount : 0
  return { model, course, total, created }
}

/** 押せないセルの理由。アーカイブ（v7）は、オーバル・教習所のほかが、プレビューに無い（#626・#688） */
const UNPLAYABLE_TITLE = 'このコースの走行は、プレビューで再生できません（アーカイブは、オーバルと教習所だけです）'

/** モデルごとの、固定コースのタイム表 */
function ResultsTable({ catalog, courses, shown, best, version, sort, onSort, runHref, onOpen }: TableProps) {
  const widths = tableColumnWidths(courses.length)
  // 現在の表の合計は、コースの数字を足した値と一致するよう、同じ小数2桁で出す（#632）。旧版の表は、そのまま
  const totalDigits = version === DEFAULT_VERSION ? 2 : 1
  return (
    <div className="tablewrap">
      <table id="table">
        <colgroup>
          <col data-col="model" style={{ width: `${widths.model}%` }} />
          {courses.map((c) => <col key={c.id} data-col={c.id} style={{ width: `${widths.course}%` }} />)}
          <col data-col="total" style={{ width: `${widths.total}%` }} />
          <col data-col="created" style={{ width: `${widths.created}%` }} />
        </colgroup>
        <tbody>
          {catalog && (
            <>
              <tr>
                <SortTh col="name" label="モデル" sort={sort} onSort={onSort} />
                {courses.map((c) => (
                  <SortTh key={c.id} col={c.id} sort={sort} onSort={onSort}
                    label={courseHeaderLines(c.label).map((line, i) => <span key={line} className="course-head-line">{i > 0 && <br />}{line}</span>)} />
                ))}
                <SortTh col="total" label="合計" sort={sort} onSort={onSort} />
                <SortTh col="created" label="日時" sort={sort} onSort={onSort} />
              </tr>
              {shown.map((r, i) => {
                const all = r.summary.completed === (r.summary.courses ?? catalog.bench.length)
                return (
                  <tr key={r.id} data-run-row={r.id}>
                    <td>
                      <span className="rank">{i + 1}位</span>
                      <a
                        className="name-link" href={runHref(r.id)} data-open-run={r.id} title={r.name}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return // 別のタブで開く操作は、そのまま
                          e.preventDefault()
                          onOpen(r.id)
                        }}
                      >{r.name}</a>
                      {r.kind !== 'ppo' && <span className="tag">{kindLabel(r)}</span>}
                      {r.cloud && <span className="tag mine-tag">自分の学習</span>}
                    </td>
                    {courses.map((c) => {
                      const t = r.summary.lap_times?.[c.id] ?? null
                      const cls = [t == null && !r.unmeasured && !r.unmeasuredCourses?.includes(c.id) ? 'fail' : '', t != null && t === best[c.id] ? 'best' : ''].join(' ').trim()
                      return (
                        <td key={c.id} className={cls}>
                          {isPlayable(version, c.id)
                            ? <a className="time" href={`./?${buildQuery(version, c.id, r.id)}`}>{lapTimeText(r, c.id)}</a>
                            : <span className="time" title={UNPLAYABLE_TITLE}>{lapTimeText(r, c.id)}</span>}
                        </td>
                      )
                    })}
                    <td className={`sum${all || r.unmeasured || r.unmeasuredCourses?.length ? '' : ' fail'}`}><TotalCell run={r} all={all} courses={catalog.bench.length} digits={totalDigits} /></td>
                    <td className="created">{formatJstShort(r.created).split(' ').map((part) => <span key={part} className="created-line">{part}</span>)}</td>
                  </tr>
                )
              })}
            </>
          )}
        </tbody>
      </table>
    </div>
  )
}
