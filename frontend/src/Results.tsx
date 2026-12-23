import { useEffect, useMemo, useState } from 'react'
import { RunCard } from './RunCard'
import { loadCatalog, type Catalog } from './lib/data'
import { VERSIONS, buildQuery, parseVersion, type Version } from './lib/query'
import { RESULTS_VERSION_INFO, bestTimes, formatTime, shortCourseLabel } from './lib/results'
import {
  KIND_FILTER_LABELS, SORT_LABELS, baselineFor, compareWithBaseline, filterByKind, formatComparison, kindLabel, sortRuns,
  type KindFilter, type SortKey,
} from './lib/runs'
import Shell from './Shell'

const VERSION_LABELS: Record<Version, string> = {
  v5: 'A4の3コース（v5）',
  v4: 'A4の3コース（v4）',
  v3: 'A4ランダム5本（v3）',
  v2: '旧コース（v2）',
  v1: '旧コース（v1）',
}

/**
 * 走行結果の画面（#175）。旧「タイム表」と旧「学習結果」を、1つにまとめた。
 * 上: 固定コースのタイム表（種類・コースで絞り、並べ替え、基準との差を出す）。下: 結果ごとの詳細カード（成績・検証・学習のパラメータ）。
 * 版を切り替えると、アドレスも変わる。数字を押すと、そのコース・モデルのプレビューを開く。
 */
/** 基準との差の色分け。基準より速い（差が0以下）なら faster、遅いなら slower。基準が無ければ、付けない */
const cmpClass = (cmp: { diff: number } | null | undefined) => {
  if (!cmp) return ''
  return cmp.diff <= 0 ? ' faster' : ' slower'
}

export default function Results() {
  const [version, setVersion] = useState<Version>(() => parseVersion(new URLSearchParams(location.search).get('v')))
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  // 読み込みに失敗した版。いまの版と同じときだけ、エラーを出す（版を切り替えたら、effectで戻さなくても、消える）
  const [failedVersion, setFailedVersion] = useState<Version | null>(null)
  const error = failedVersion === version
  const [kind, setKind] = useState<KindFilter>('all')
  const [course, setCourse] = useState<string>('all')
  const [sort, setSort] = useState<SortKey>('total')

  useEffect(() => {
    let alive = true
    loadCatalog(version)
      .then((c) => {
        if (!alive) return
        setCatalog(c)
        setCourse('all')
        history.replaceState(null, '', `?v=${version}`) // 読み込めたあとに、アドレスを変える（以前の画面と同じ）
      })
      .catch((e) => {
        console.error(e)
        if (alive) setFailedVersion(version)
      })
    return () => {
      alive = false
    }
  }, [version])

  const best = useMemo(() => (catalog ? bestTimes(catalog.bench.map((c) => c.id), catalog.runs) : {}), [catalog])
  const shown = useMemo(() => (catalog ? sortRuns(filterByKind(catalog.runs, kind), sort) : []), [catalog, kind, sort])
  const courses = catalog ? catalog.bench.filter((c) => course === 'all' || c.id === course) : []
  const kinds = useMemo(() => new Set(catalog?.runs.map((r) => r.kind)), [catalog])

  return (
    <Shell active="results">
      <h2>走行結果（固定コース・秒）</h2>
      <div className="ctl-row" id="ver">
        {VERSIONS.slice().reverse().map((v) => (
          <button key={v} type="button" data-ver={v} className={v === version ? 'on' : ''} onClick={() => setVersion(v)}>
            {VERSION_LABELS[v]}
          </button>
        ))}
      </div>
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{RESULTS_VERSION_INFO[version]}</div>
      <details className="howto" id="howto">
        <summary>見かた</summary>
        <div className="info">
          易=易しい 標=標準 難=難しい。数字をタップすると、そのコースとモデルのプレビューを開きます。タイムは、同じ版のコースの中だけで比べます。
          名前の下の「基準との差」は、同じ操作方式の基準（Pure Pursuit）と比べた差です。未完走のときや、条件が違うときは、比べません（—）。
          名前をタップすると、下の詳細（成績・検証・学習のパラメータ）へ移ります。
        </div>
      </details>

      {catalog && (
        <ResultFilters
          catalog={catalog} kinds={kinds} kind={kind} setKind={setKind} course={course} setCourse={setCourse} sort={sort} setSort={setSort}
        />
      )}

      {catalog && <ResultsTable catalog={catalog} courses={courses} shown={shown} best={best} course={course} version={version} />}
      {catalog && shown.length === 0 && <div className="info">この条件に合う結果は、ありません。</div>}
      {error && <div id="msg">データを読み込めませんでした。</div>}

      {catalog && shown.length > 0 && (
        <>
          <h2>詳細（成績・検証・学習のパラメータ）</h2>
          <div id="runs">
            {shown.map((r) => <RunCard key={r.id} run={r} runs={catalog.runs} catalog={catalog} version={version} />)}
          </div>
        </>
      )}
    </Shell>
  )
}

interface FilterProps {
  catalog: Catalog
  kinds: Set<string>
  kind: KindFilter
  setKind: (k: KindFilter) => void
  course: string
  setCourse: (c: string) => void
  sort: SortKey
  setSort: (k: SortKey) => void
}

/** 種類・コース・並べ替えの絞り込み */
function ResultFilters({ catalog, kinds, kind, setKind, course, setCourse, sort, setSort }: FilterProps) {
  const allCourses = course === 'all'
  return (
    <div className="filters" id="filters">
      <div className="ctl-row" id="kind-filter" role="group" aria-label="種類で絞る">
        {(Object.keys(KIND_FILTER_LABELS) as KindFilter[]).filter((k) => k === 'all' || kinds.has(k)).map((k) => (
          <button key={k} type="button" data-kind={k} className={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{KIND_FILTER_LABELS[k]}</button>
        ))}
      </div>
      <div className="ctl-row" id="course-filter" role="group" aria-label="コースで絞る">
        <button type="button" data-course-filter="all" className={allCourses ? 'on' : ''} onClick={() => setCourse('all')}>全コース</button>
        {catalog.bench.map((c) => (
          <button key={c.id} type="button" data-course-filter={c.id} className={course === c.id ? 'on' : ''} onClick={() => setCourse(c.id)}>
            {shortCourseLabel(c.label)}
          </button>
        ))}
      </div>
      <div className="ctl-row" id="sort" role="group" aria-label="並べ替え">
        {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
          <button key={k} type="button" data-sort={k} className={k === sort ? 'on' : ''} onClick={() => setSort(k)}>{SORT_LABELS[k]}</button>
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
  course: string
  version: Version
}

/** モデルごとの、固定コースのタイム表 */
function ResultsTable({ catalog, courses, shown, best, course, version }: TableProps) {
  const allCourses = course === 'all'
  return (
    <div className="tablewrap">
      <table id="table">
        <tbody>
          {catalog && (
            <>
              <tr>
                <th>モデル</th>
                {courses.map((c) => <th key={c.id}>{shortCourseLabel(c.label)}</th>)}
                {allCourses && <th>合計</th>}
              </tr>
              {shown.map((r) => {
                const all = r.summary.completed === (r.summary.courses ?? catalog.bench.length)
                const base = baselineFor(r, catalog.runs)
                const cmp = compareWithBaseline(r, base, allCourses ? undefined : course)
                return (
                  <tr key={r.id} data-run-row={r.id}>
                    <td>
                      <a className="name-link" href={`#run-${r.id}`}>{r.name}</a>
                      {r.kind !== 'ppo' && <span className="tag">{kindLabel(r)}</span>}
                      {r.archived && <span className="archived-tag">アーカイブ</span>}
                      {r.kind !== 'pure_pursuit' && ( // 基準そのものには、「基準」のタグが付くので、差は出さない
                        <div className={`cmp${cmpClass(cmp)}`}>基準との差 {formatComparison(cmp)}</div>
                      )}
                    </td>
                    {courses.map((c) => {
                      const t = r.summary.lap_times?.[c.id] ?? null
                      const cls = [t == null ? 'fail' : '', t != null && t === best[c.id] ? 'best' : ''].join(' ').trim()
                      return (
                        <td key={c.id} className={cls}>
                          <a className="time" href={`./?${buildQuery(version, c.id, r.id)}`}>{formatTime(t)}</a>
                        </td>
                      )
                    })}
                    {allCourses && (
                      <td className={`sum${all ? '' : ' fail'}`}>
                        {r.summary.total_time == null ? '-' : r.summary.total_time.toFixed(1)}
                        {!all && (<><br />{r.summary.completed}/{r.summary.courses ?? catalog.bench.length}完走</>)}
                      </td>
                    )}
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
