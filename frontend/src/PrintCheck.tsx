import { useEffect, useState } from 'react'
import { loadCatalog } from './lib/data'
import { compareToMark, startMark, POSITION_TOLERANCE_MM, ANGLE_TOLERANCE_DEG, type Comparison, type StartMark } from './lib/printCheck'
import { parseVersion } from './lib/query'
import { toioToPageMm, type Pose } from './lib/toio'
import type { Course } from './lib/types'

/** 期待する座標と、読み取った座標との差の表。 */
function ExpectList({ mark, cmp }: { mark: StartMark; cmp: Comparison | null }) {
  const mm = toioToPageMm(mark.x, mark.y)
  return (
    <dl className="run-params">
      <dt>期待する座標</dt>
      <dd id="toio-expect">x {mark.x}・y {mark.y}・向き {mark.angle}°</dd>
      <dt>A3マット上の位置</dt>
      <dd id="toio-expect-mm">横 {mm.x.toFixed(0)}mm・縦 {mm.y.toFixed(0)}mm</dd>
      {cmp && (
        <>
          <dt>位置の差</dt>
          <dd id="toio-diff" className={cmp.positionOk ? '' : 'changed'}>{cmp.distanceMm.toFixed(1)}mm</dd>
          <dt>向きの差</dt>
          <dd id="toio-angle-diff" className={cmp.angleOk ? '' : 'changed'}>{cmp.angleDiffDeg > 0 ? '+' : ''}{Math.round(cmp.angleDiffDeg)}°</dd>
        </>
      )}
    </dl>
  )
}

const TOLERANCE_NOTE = `（目安: 位置は${POSITION_TOLERANCE_MM}mm以内、向きは${ANGLE_TOLERANCE_DEG}°以内）`

/** 合っているか、ずれているか。位置を読めていないときは、案内を出す。 */
function Verdict({ cmp }: { cmp: Comparison | null }) {
  if (!cmp) return <div className="info" id="toio-check-hint">toioに接続して、位置を読み取ると、期待する座標との差が出ます。</div>
  const ok = cmp.positionOk && cmp.angleOk
  return (
    <div className="info" id="toio-verdict" role="status">
      {ok
        ? '合っています。印刷の位置と、座標が、つながっています。'
        : 'ずれています。置き方（スタートの線の中央・コースの向き）を確かめてください。それでもずれるときは、用紙の向きや、印刷の伸び縮みを疑ってください。'}
      {` ${TOLERANCE_NOTE}`}
    </div>
  )
}

/** 印刷物の確認（#173）。コースは、アドレスの版（?v=。情報の画面から引き継ぐ。#339）のもの。無ければ、現在の版。印刷したコースのスタート位置にtoioを置いて、座標が期待どおりかを見る。 */
export default function PrintCheck({ pose }: { pose: Pose | null }) {
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState('')
  useEffect(() => {
    let alive = true
    loadCatalog(parseVersion(new URLSearchParams(location.search).get('v'))).then((c) => alive && (setCourses(c.bench), setSelected(c.bench[0]?.id ?? ''))).catch(() => alive && setFailed(true))
    return () => { alive = false }
  }, [])

  const course = courses?.find((c) => c.id === selected)
  const mark = course ? startMark(course.centerline) : null
  const cmp = mark && pose ? compareToMark(mark, pose) : null
  return (
    <section id="toio-print-check">
      <h3>印刷物で確かめる</h3>
      <div className="info">
        印刷したコースの、スタートのチェッカーの線の中央に、toioを、コースの進む向きで置きます。読み取った座標が、期待する座標に近ければ、印刷の位置は合っています。
      </div>
      {failed && <div className="login-error" id="toio-check-error" role="alert">コースを読み込めませんでした。</div>}
      {courses && (
        <div className="ctl-row" id="toio-check-courses">
          {courses.map((c) => (
            <button type="button" key={c.id} data-id={c.id} aria-pressed={c.id === selected} className={c.id === selected ? 'on' : ''} onClick={() => setSelected(c.id)}>{c.label}</button>
          ))}
        </div>
      )}
      {mark && <ExpectList mark={mark} cmp={cmp} />}
      <Verdict cmp={cmp} />
    </section>
  )
}
