import { useState } from 'react'
import { ApiError, type Job, type trainingApi } from './lib/training'

// 学習結果のLLM解説（#168）。ボタンを押したときだけ作る（費用が出るため、自動では作らない）。
// 最初は文章だけ。「この設定で試す」の反映は、後から足す。

type Api = ReturnType<typeof trainingApi> | null

export function ExplanationButton({ job, api }: { job: Job; api: Api }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const open = async () => {
    if (text) { setText(''); return }
    if (!api || loading) return
    setLoading(true)
    setError('')
    try {
      const r = await api.explanation(job.training_id)
      setText(r.explanation.text)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '解説を作れませんでした。しばらくしてから、もう一度お試しください')
    } finally {
      setLoading(false)
    }
  }

  let label = '解説を見る'
  if (loading) label = '解説を作っています…'
  else if (text) label = '解説を閉じる'

  return (
    <div className="explanation">
      <button type="button" data-explanation={job.training_id} disabled={loading || !api} onClick={open}>
        {label}
      </button>
      {error && <div className="login-error">{error}</div>}
      {text && (
        <>
          <div className="explanation-text" data-explanation-text={job.training_id}>{text}</div>
          <div className="info">AIによる解説です。誤りがありえます。</div>
        </>
      )}
    </div>
  )
}
