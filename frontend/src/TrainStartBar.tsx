import { useCallback, useEffect, useRef, useState } from 'react'
import { formatCost, formatSeconds, type Estimate, type Job } from './lib/training'

/** 始められない理由（固定バーの直上に出す。#478）。始められるとき・送信中は、空 */
export function startReasonText(starting: boolean, remaining: number, estimate: Estimate | null): string {
  if (starting) return ''
  if (remaining <= 0) return '今日の学習回数の残りがありません'
  if (estimate && !estimate.allowed) return estimate.reason ?? 'この設定では学習を始められません'
  return ''
}

/**
 * この画面で始めた学習（#478）。カードを強調し、開始直後にそのカードへ移り、
 * 完了したら固定バーで知らせる（強調は、そのまま残る）
 */
export function useStartedJob(jobs: Job[], setMessage: (m: string) => void) {
  const [startedId, setStartedId] = useState<string | null>(null)
  const scrollToJob = useCallback((id: string) => {
    document.getElementById(`job-${id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [])
  useEffect(() => {
    if (startedId) scrollToJob(startedId)
  }, [startedId, scrollToJob])
  const prevStatus = useRef(new Map<string, Job['status']>())
  useEffect(() => {
    const prev = prevStatus.current
    const started = startedId ? jobs.find((j) => j.training_id === startedId) : undefined
    if (started?.status === 'COMPLETED' && prev.has(started.training_id) && prev.get(started.training_id) !== 'COMPLETED') {
      setMessage('学習が完了しました。結果を見てみましょう')
    }
    prevStatus.current = new Map(jobs.map((j) => [j.training_id, j.status]))
  }, [jobs, startedId, setMessage])
  return { startedId, setStartedId, scrollToJob }
}

interface StartBarProps {
  estimate: Estimate | null
  remaining: number
  canStart: boolean
  starting: boolean
  reason: string
  message: string
  startedId: string | null
  onStart: () => void
  onShowResult: (id: string) => void
  onDismissMessage: () => void
}

/** 画面下部の固定バー（#478）。設定を調整している間も、概算・今日の残り・開始ボタンが見える */
export function TrainStartBar({ estimate, remaining, canStart, starting, reason, message, startedId, onStart, onShowResult, onDismissMessage }: StartBarProps) {
  return (
    <div className="bottom-bar train-start-bar" id="train-start-bar">
      {reason && <div className="login-error bottom-bar-reason" id="start-reason">{reason}</div>}
      {message && (
        <div className="info bottom-bar-message" id="train-message" role="status">
          <span>{message}</span>
          {startedId && (
            <button type="button" className="bottom-bar-link" onClick={() => onShowResult(startedId)}>結果を見る</button>
          )}
          <button type="button" className="bottom-bar-close" aria-label="通知を閉じる" onClick={onDismissMessage}>×</button>
        </div>
      )}
      <div className="bottom-bar-row">
        <div className="estimate" id="estimate">
          {estimate
            ? <>概算 {formatCost(estimate.estimated_cost)}・{formatSeconds(estimate.seconds)}<small>上限 {formatCost(estimate.budget)}</small></>
            : '概算を計算中…'}
        </div>
        <button type="button" id="start" className="start-button" disabled={!canStart} onClick={onStart}>
          {starting ? '送信中…' : `学習を始める（今日の残り ${remaining}回）`}
        </button>
      </div>
    </div>
  )
}
