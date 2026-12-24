import { useEffect, useMemo, useState } from 'react'
import Modal from './Modal'
import { ResultsHelp } from './ResultsHelp'
import { RunCard } from './RunCard'
import { loadCatalog, type Catalog } from './lib/data'
import { VERSION_BUTTON_ORDER, buildQuery, parseVersion, type Version } from './lib/query'
import { formatJstShort } from './lib/format'
import { UNMEASURED, bestTimes, lapTimeText, shortCourseLabel } from './lib/results'
import {
  DEFAULT_SORT, KIND_FILTER_LABELS, filterByKind, isSortCol, kindLabel, nextSort,
  parseSort, sortQuery, sortTable, type KindFilter, type TableSort,
} from './lib/runs'
import Shell from './Shell'
import { useCloudRuns } from './useCloudRuns'

const VERSION_LABELS: Record<Version, string> = {
  v8: 'A3の3コース（v8）',
  k1: 'コース',
  v7: 'A3の3コース（v7）',
  v6: 'A3の3コース（v6）',
  v5: 'A4の3コース（v5）',
  v4: 'A4の3コース（v4）',
  v3: 'A4ランダム5本（v3）',
  v2: '旧コース（v2）',
  v1: '旧コース（v1）',
}

/** 表に出す件数（#341）。並べ替えは全量から行い、上位だけを出す */
export const DISPLAY_LIMIT = 10

/**
 * 走行結果の画面（#175）。旧「タイム表」と旧「学習結果」を、1つにまとめた。
 * 上: 固定コースのタイム表（種類・コースで絞り、並べ替え、基準との差を出す）。名前をタップすると、詳細（モーダル）（成績・検証・学習のパラメータ）。
 * 版を切り替えると、アドレスも変わる。数字を押すと、そのコース・モデルのプレビューを開く。
 */

/** 走行結果のアドレス（版・並べ替え・開いている詳細） */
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

export default function Results() {
  const [version, setVersion] = useState<Version>(() => parseVersion(new URLSearchParams(location.search).get('v')))
  const [loaded, setLoaded] = useState<Catalog | null>(null)
  // 読み込みに失敗した版。いまの版と同じときだけ、エラーを出す（版を切り替えたら、effectで戻さなくても、消える）
  const [failedVersion, setFailedVersion] = useState<Version | null>(null)
  const error = failedVersion === version
  const [kind, setKind] = useState<KindFilter>('all')
  const [sort, setSort] = useState<TableSort>(() => parseSort(new URLSearchParams(location.search)))

  useEffect(() => {
    let alive = true
    loadCatalog(version)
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
  }, [version])

  // 自分のクラウド学習の結果（ログイン中だけ）を、同じ版の表に並べる（#250）
  const cloud = useCloudRuns(version)
  const catalog = useMemo(() => (loaded ? { ...loaded, runs: [...loaded.runs, ...cloud.runs] } : null), [loaded, cloud.runs])
  const best = useMemo(() => (catalog ? bestTimes(catalog.bench.map((c) => c.id), catalog.runs) : {}), [catalog])
  // その版にないコースの列を指定されていたら、既定に戻す（アドレスに古い値が残っていても、壊れない）
  const activeSort = catalog && !isSortCol(sort.col, catalog.bench.map((c) => c.id)) ? DEFAULT_SORT : sort
  // 並べ替えは、非表示分も含めた全量から行い、上位10件だけを出す（#341）
  const sorted = useMemo(() => (catalog ? sortTable(filterByKind(catalog.runs, kind), activeSort) : []), [catalog, kind, activeSort])
  const shown = useMemo(() => sorted.slice(0, DISPLAY_LIMIT), [sorted])
  const courses = catalog ? catalog.bench : []
  const { openId, runHref, openRun, closeRun, stepRun } = useOpenRun(version, activeSort)
  const onSort = (col: string) => {
    const next = nextSort(activeSort, col)
    setSort(next)
    history.replaceState(history.state, '', resultsQuery(version, next, openId))
  }
  const opened = catalog?.runs.find((r) => r.id === openId) ?? null
  const at = shown.findIndex((r) => r.id === openId)
  const kinds = useMemo(() => new Set<string>([...(catalog?.runs.map((r) => r.kind) ?? []), ...(cloud.runs.length > 0 ? ['mine'] : [])]), [catalog, cloud.runs])

  return (
    <Shell active="results">
      <h2>走行結果（固定コース・秒）</h2>
      <div className="ver-row">
        <div className="ctl-row" id="ver">
          {VERSION_BUTTON_ORDER.map((v) => (
            <button key={v} type="button" data-ver={v} className={v === version ? 'on' : ''} onClick={() => setVersion(v)}>
              {VERSION_LABELS[v]}
            </button>
          ))}
        </div>
        <ResultsHelp version={version} />
      </div>

      {catalog && (
        <ResultFilters
          kinds={kinds} kind={kind} setKind={setKind}
        />
      )}

      <ShownCount total={sorted.length} shown={shown.length} />
      {catalog && <ResultsTable catalog={catalog} courses={courses} shown={shown} best={best} version={version} sort={activeSort} onSort={onSort} runHref={runHref} onOpen={openRun} />}
      {catalog && shown.length === 0 && <div className="info">この条件に合う結果は、ありません。</div>}
      {error && <div id="msg">データを読み込めませんでした。</div>}
      {cloud.error && <div className="info" id="cloud-error">自分の学習の結果を読み込めませんでした。固定コースの結果だけを出しています。</div>}

      {catalog && opened && (
        <Modal title={opened.name} onClose={closeRun}>
          <RunCard run={opened} runs={catalog.runs} catalog={catalog} version={version} inModal />
          <div className="sheet-nav">
            <button type="button" id="run-prev" disabled={at <= 0} onClick={() => stepRun(shown[at - 1].id)}>← 前へ</button>
            <button type="button" id="run-next" disabled={at < 0 || at >= shown.length - 1} onClick={() => stepRun(shown[at + 1].id)}>次へ →</button>
          </div>
        </Modal>
      )}
    </Shell>
  )
}

/** 上位だけを出しているときの件数（#341） */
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
function SortTh({ col, label, sort, onSort }: { col: string; label: string; sort: TableSort; onSort: (col: string) => void }) {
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
function TotalCell({ run, all, courses }: { run: Catalog['runs'][number]; all: boolean; courses: number }) {
  if (run.unmeasured) return UNMEASURED
  return (
    <>
      {run.summary.total_time == null ? '-' : run.summary.total_time.toFixed(1)}
      {!all && (<><br />{run.summary.completed}/{run.summary.courses ?? courses}完走</>)}
    </>
  )
}

/** モデルごとの、固定コースのタイム表 */
function ResultsTable({ catalog, courses, shown, best, version, sort, onSort, runHref, onOpen }: TableProps) {
  return (
    <div className="tablewrap">
      <table id="table">
        <tbody>
          {catalog && (
            <>
              <tr>
                <SortTh col="name" label="モデル" sort={sort} onSort={onSort} />
                {courses.map((c) => <SortTh key={c.id} col={c.id} label={shortCourseLabel(c.label)} sort={sort} onSort={onSort} />)}
                <SortTh col="total" label="合計" sort={sort} onSort={onSort} />
                <SortTh col="created" label="日時" sort={sort} onSort={onSort} />
              </tr>
              {shown.map((r) => {
                const all = r.summary.completed === (r.summary.courses ?? catalog.bench.length)
                return (
                  <tr key={r.id} data-run-row={r.id}>
                    <td>
                      <a
                        className="name-link" href={runHref(r.id)} data-open-run={r.id}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return // 別のタブで開く操作は、そのまま
                          e.preventDefault()
                          onOpen(r.id)
                        }}
                      >{r.name}</a>
                      {r.kind !== 'ppo' && <span className="tag">{kindLabel(r)}</span>}
                      {r.cloud && <span className="tag mine-tag">自分の学習</span>}
                      {r.archived && <span className="archived-tag">アーカイブ</span>}
                    </td>
                    {courses.map((c) => {
                      const t = r.summary.lap_times?.[c.id] ?? null
                      const cls = [t == null && !r.unmeasured ? 'fail' : '', t != null && t === best[c.id] ? 'best' : ''].join(' ').trim()
                      return (
                        <td key={c.id} className={cls}>
                          <a className="time" href={`./?${buildQuery(version, c.id, r.id)}`}>{lapTimeText(r, c.id)}</a>
                        </td>
                      )
                    })}
                    <td className={`sum${all || r.unmeasured ? '' : ' fail'}`}><TotalCell run={r} all={all} courses={catalog.bench.length} /></td>
                    <td className="created">{formatJstShort(r.created)}</td>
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
