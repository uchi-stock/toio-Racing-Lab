import { useEffect, useState } from 'react'
import { loadCatalog } from './lib/data'
import { compareToMark, startMark, POSITION_TOLERANCE_MM, ANGLE_TOLERANCE_DEG, type Comparison, type StartMark } from './lib/printCheck'
import { parseVersion } from './lib/query'
import { toioToPageMm, type Pose } from './lib/toio'
import type { Course } from './lib/types'

/** 期待する座標の表。読み取った座標との差は、上部の判定バナーに出す（#491）。 */
function ExpectList({ mark }: { mark: StartMark }) {
  const mm = toioToPageMm(mark.x, mark.y)
  return (
    <dl className="run-params">
      <dt>期待する座標</dt>
      <dd id="toio-expect">x {mark.x}・y {mark.y}・向き {mark.angle}°</dd>
      <dt>A3マット上の位置</dt>
      <dd id="toio-expect-mm">横 {mm.x.toFixed(0)}mm・縦 {mm.y.toFixed(0)}mm</dd>
    </dl>
  )
}

/**
 * 判定のバナー（#491）。画面上部に固定し、対象コース名と、合っているか・位置差・向き差を大きく出す。
 * 位置を読めていないときは、対象コースと案内を出す。
 */
function Verdict({ cmp, courseLabel }: { cmp: Comparison | null; courseLabel?: string }) {
  const target = courseLabel ? `対象: ${courseLabel}` : '対象コースを読み込み中'
  if (!cmp) {
    return (
      <div className="verdict-banner" id="toio-check-hint" role="status">
        <strong>{target}</strong>
        <span>toioに接続して、位置を読み取ると、期待する座標との差が出ます。</span>
      </div>
    )
  }
  const ok = cmp.positionOk && cmp.angleOk
  return (
    <div className={`verdict-banner ${ok ? 'ok' : 'ng'}`} id="toio-verdict" role="status">
      <strong>{ok ? '合っています' : 'ずれています'}</strong>
      <span className="verdict-target">{target}</span>
      <span>
        位置差 <span id="toio-diff">{cmp.distanceMm.toFixed(1)}mm</span>（目安 {POSITION_TOLERANCE_MM}mm以内）
        ・向き差 <span id="toio-angle-diff">{cmp.angleDiffDeg > 0 ? '+' : ''}{Math.round(cmp.angleDiffDeg)}°</span>（目安 {ANGLE_TOLERANCE_DEG}°以内）
      </span>
      <small>
        {ok
          ? '印刷の位置と、座標が、つながっています。'
          : '置き方（スタートの線の中央・コースの向き）を確かめてください。それでもずれるときは、用紙の向きや、印刷の伸び縮みを疑ってください。'}
      </small>
    </div>
  )
}

/**
 * 印刷物の確認（#173）。コースは、アドレスの版（?v=。情報の画面から引き継ぐ。#339）と
 * コースID（?course=。情報の画面で選んでいたコースを引き継ぐ。#491）のもの。
 * 指定が無い・その版に無いときは、先頭のコース。印刷したコースのスタート位置にtoioを置いて、座標が期待どおりかを見る。
 */
export default function PrintCheck({ pose }: { pose: Pose | null }) {
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState('')
  useEffect(() => {
    let alive = true
    const params = new URLSearchParams(location.search)
    loadCatalog(parseVersion(params.get('v')))
      .then((c) => {
        if (!alive) return
        const wanted = params.get('course')
        setCourses(c.bench)
        setSelected(c.bench.some((x) => x.id === wanted) ? (wanted as string) : (c.bench[0]?.id ?? ''))
      })
      .catch(() => alive && setFailed(true))
    return () => { alive = false }
  }, [])

  const select = (id: string) => {
    setSelected(id)
    const params = new URLSearchParams(location.search) // 選び直したら、アドレスにも残す（#491）
    params.set('course', id)
    history.replaceState(history.state, '', `${location.pathname}?${params.toString()}`)
  }
  const course = courses?.find((c) => c.id === selected)
  const mark = course ? startMark(course.centerline) : null
  const cmp = mark && pose ? compareToMark(mark, pose) : null
  return (
    <section id="toio-print-check">
      <h3>印刷物で確かめる</h3>
      <Verdict cmp={cmp} courseLabel={course?.label} />
      <div className="info">
        印刷したコースの、スタートのチェッカーの線の中央に、toioを、コースの進む向きで置きます。読み取った座標が、期待する座標に近ければ、印刷の位置は合っています。
      </div>
      {failed && <div className="login-error" id="toio-check-error" role="alert">コースを読み込めませんでした。</div>}
      {courses && (
        <div className="ctl-row" id="toio-check-courses">
          {courses.map((c) => (
            <button type="button" key={c.id} data-id={c.id} aria-pressed={c.id === selected} className={c.id === selected ? 'on' : ''} onClick={() => select(c.id)}>{c.label}</button>
          ))}
        </div>
      )}
      {mark && <ExpectList mark={mark} />}
    </section>
  )
}
