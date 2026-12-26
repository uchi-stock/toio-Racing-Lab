import { useEffect, useMemo, useState } from 'react'
import { loadCatalog } from './lib/data'
import { formatJst } from './lib/format'
import { PREVIOUS_VERSION, DEFAULT_VERSION } from './lib/query'
import { UNMEASURED } from './lib/results'
import { cloudCandidates, findSimilarRuns, oldCourseLabel, publishedCandidates, type Candidate, type SimilarRun } from './lib/similarRuns'
import type { Form, Job, Options } from './lib/training'
import type { Run } from './lib/types'

/** 公開している結果を、1回だけ読む。失敗しても、自分の学習とは比べられるので、学習の操作は止めない */
function usePublished(): { published: Candidate[]; state: 'loading' | 'ready' | 'failed' } {
  const [published, setPublished] = useState<Candidate[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => {
    let alive = true
    Promise.all([loadCatalog(DEFAULT_VERSION), loadCatalog(PREVIOUS_VERSION)])
      .then(([current, archive]) => {
        if (!alive) return
        setPublished(publishedCandidates(current.runs, archive.runs))
        setState('ready')
      })
      .catch((e) => {
        console.error(e)
        if (alive) setState('failed')
      })
    return () => {
      alive = false
    }
  }, [])
  return { published, state }
}

const timeText = (run: Run): string => {
  if (run.unmeasured) return UNMEASURED
  return run.summary.total_time == null ? '未完走あり' : `合計 ${run.summary.total_time.toFixed(1)} 秒`
}

const completedText = ({ summary, unmeasured }: Run): string => {
  if (unmeasured) return ''
  const total = summary.courses == null ? 'コース' : `/${summary.courses}`
  return `（完走 ${summary.completed}${total}）`
}

/** タイムと完走。今のコース・今の選択肢と違う条件なら、その旨も添える（タイムを、そのまま比べられないため） */
function resultText({ run, version }: Candidate): string {
  const old = oldCourseLabel(run)
  const versionName = version ? `（${version}）` : ''
  const notes = [
    version !== DEFAULT_VERSION && `以前のコース${versionName}で計測`,
    old && `学習のコースは、以前の「${old}」`,
  ].filter(Boolean)
  return [timeText(run) + completedText(run), ...notes].join('・')
}

function SimilarItem({ item, onApply }: { item: SimilarRun; onApply?: (run: Run) => void }) {
  const { run, version, differences } = item
  const id = encodeURIComponent(run.id)
  return (
    <li data-similar={run.id}>
      <b>{run.name}</b>
      <div>{resultText(item)}</div>
      <small>{`${(run.timesteps ?? 0).toLocaleString('ja-JP')}ステップ・${formatJst(run.created, false)}`}</small>
      <small>{differences.length === 0 ? '全く同じ設定' : `違い: ${differences.join('・')}`}</small>
      <div className="similar-links">
        {version && <a href={`results.html?v=${version}&run=${id}`}>この結果を見る</a>}
        {/* ページ遷移せずフォームへ反映する（#485）。調整中の内容とスクロール位置を失わない */}
        <button type="button" data-use-similar={run.id} onClick={() => onApply?.(run)}>この設定を使う</button>
      </div>
    </li>
  )
}

/** 似た過去の結果と、全く同じ設定があるときの注意（#335）。案内だけで、学習を始めるボタンは止めない */
export function SimilarRuns({ form, options, jobs, onApply }: { form: Form; options: Options; jobs: Job[]; onApply?: (run: Run) => void }) {
  const [open, setOpen] = useState(false)
  const { published, state } = usePublished()
  const { similar, same, excluded } = useMemo(
    () => findSimilarRuns(form, options, [...cloudCandidates(jobs), ...published]),
    [form, options, jobs, published],
  )
  return (
    <section id="similar" aria-labelledby="similar-label">
      {/* 件数だけ出して折りたたむ（#485）。同じ設定の警告だけは、常時表示する */}
      <button type="button" className="similar-toggle" id="similar-toggle" aria-expanded={open} aria-controls="similar-list-wrap" onClick={() => setOpen((v) => !v)}>
        <span id="similar-label">似た過去の結果（{similar.length}件）</span>
        <span aria-hidden="true">{open ? '閉じる' : '開く'}</span>
      </button>
      <div aria-live="polite">
        {same && (
          <p className="same-setting" id="same-setting">
            同じ設定の学習が、すでにあります（{formatJst(same.run.created, false)}・{resultText(same)}）。もう一度回すと、時間と費用がかかります。
            <small>学習の乱数の種が違うと、同じ設定でも、結果は少し変わります。ただし、この画面からの学習は、いつも同じ種を使います。</small>
          </p>
        )}
      </div>
      {open && similar.length > 0 && (
        <div id="similar-list-wrap"><ul className="similar-list">{similar.map((s) => <SimilarItem key={s.run.id} item={s} onApply={onApply} />)}</ul></div>
      )}
      {similar.length === 0 && <div className="hint" id="similar-none">{state === 'loading' ? '探しています…' : '似た設定の結果は、ありません。'}</div>}
      {state === 'failed' && <div className="hint" id="similar-error">公開している結果を読み込めませんでした。自分の学習の結果だけから探しています。</div>}
      {excluded > 0 && <div className="hint" id="similar-excluded">{`設定の記録が足りない古い結果（${excluded}件）は、比べられないため、除いています。`}</div>}
    </section>
  )
}
