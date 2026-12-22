import { useEffect, useMemo, useState } from 'react'
import { loadCatalog, type Catalog } from './lib/data'
import { VERSIONS, buildQuery, parseVersion, type Version } from './lib/query'
import { RESULTS_VERSION_INFO, bestTimes, formatTime, shortCourseLabel } from './lib/results'
import Shell from './Shell'

const VERSION_LABELS: Record<Version, string> = {
  v5: 'A4の3コース（v5）',
  v4: 'A4の3コース（v4）',
  v3: 'A4ランダム5本（v3）',
  v2: '旧コース（v2）',
  v1: '旧コース（v1）',
}

/** タイム表の画面。版を切り替えると、アドレスも変わる。数字を押すと、そのコース・モデルのプレビューを開く。 */
export default function Results() {
  const [version, setVersion] = useState<Version>(() => parseVersion(new URLSearchParams(location.search).get('v')))
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    setError(false)
    loadCatalog(version)
      .then((c) => {
        if (!alive) return
        setCatalog(c)
        history.replaceState(null, '', `?v=${version}`) // 読み込めたあとに、アドレスを変える（以前の画面と同じ）
      })
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [version])

  const best = useMemo(() => (catalog ? bestTimes(catalog.bench.map((c) => c.id), catalog.runs) : {}), [catalog])

  return (
    <Shell active="results">
      <h2>タイム表（固定コース・秒）</h2>
      <div className="ctl-row" id="ver">
        {VERSIONS.slice().reverse().map((v) => (
          <button key={v} type="button" data-ver={v} className={v === version ? 'on' : ''} onClick={() => setVersion(v)}>
            {VERSION_LABELS[v]}
          </button>
        ))}
      </div>
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{RESULTS_VERSION_INFO[version]}</div>
      <div className="info" style={{ marginTop: 8 }}>
        易=易しい 標=標準 難=難しい。数字をタップすると、そのコースとモデルのプレビューを開きます。タイムは、同じ版のコースの中だけで比べます。
      </div>
      <div className="tablewrap">
        <table id="table">
          <tbody>
            {catalog && (
              <>
                <tr>
                  <th>モデル</th>
                  {catalog.bench.map((c) => <th key={c.id}>{shortCourseLabel(c.label)}</th>)}
                  <th>合計</th>
                </tr>
                {catalog.runs.map((r) => {
                  const all = r.summary.completed === (r.summary.courses ?? catalog.bench.length)
                  return (
                    <tr key={r.id}>
                      <td>{r.name}{r.archived && <span className="archived-tag">アーカイブ</span>}</td>
                      {catalog.bench.map((c) => {
                        const t = r.summary.lap_times?.[c.id] ?? null
                        const cls = [t == null ? 'fail' : '', t != null && t === best[c.id] ? 'best' : ''].join(' ').trim()
                        return (
                          <td key={c.id} className={cls}>
                            <a href={`./?${buildQuery(version, c.id, r.id)}`}>{formatTime(t)}</a>
                          </td>
                        )
                      })}
                      <td className={`sum${all ? '' : ' fail'}`}>
                        {r.summary.total_time == null ? '-' : r.summary.total_time.toFixed(1)}
                        {!all && (<><br />{r.summary.completed}/{r.summary.courses ?? catalog.bench.length}完走</>)}
                      </td>
                    </tr>
                  )
                })}
              </>
            )}
          </tbody>
        </table>
      </div>
      {error && <div id="msg">データを読み込めませんでした。</div>}
    </Shell>
  )
}
