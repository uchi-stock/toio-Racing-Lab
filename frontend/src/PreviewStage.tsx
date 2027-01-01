import type { ReactNode } from 'react'
import { UNMEASURED } from './lib/results'
import type { Course, Lap } from './lib/types'
import ReplayPlayer from './ReplayPlayer'
import StageFrame from './StageFrame'

const shortLabel = (c: { label: string }) => c.label.replace('易しい', '易').replace('標準', '標').replace('難しい', '難')

/** コース選択のボタン（プレビューと学習結果のシミュレーターで共用。#607） */
export function CourseButtons({ bench, courseId, onSelect }: { bench: Course[]; courseId: string; onSelect: (id: string) => void }) {
  return (
    <>
      <div className="pick" id="courses-label">コース</div>
      <div className="ctl-row chips" id="courses" role="group" aria-labelledby="courses-label" style={{ marginTop: 0 }}>
        {bench.map((c) => (
          <button key={c.id} data-id={c.id} className={c.id === courseId ? 'on' : ''} onClick={() => onSelect(c.id)}>{shortLabel(c)}</button>
        ))}
      </div>
    </>
  )
}

/** そのコースだけ計測していないときの案内（コース集に後から足したコース。走行データが無い過去の学習も同じ） */
export function CourseUnmeasuredNotice() {
  return (
    <div className="info" id="unmeasured" role="status">
      このモデルは、このコースでは、まだ計測していません（{UNMEASURED}）。
    </div>
  )
}

/** 盤面の骨組み（読み込み中・失敗時）。旧走行は出さず、盤面上で状態が分かる表示にする（#477） */
function StagePlaceholder({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  return (
    <StageFrame>
      <div className="preview-stage" aria-busy={!error}>
        <canvas id="cv" aria-hidden="true" />
        {error
          ? (
            <div className="preview-overlay preview-error" role="alert">
              <p>データを読み込めませんでした。</p>
              <button id="retry" type="button" onClick={onRetry}>再試行</button>
            </div>
          )
          : <div className="preview-overlay preview-loading" role="status">読み込み中…</div>}
      </div>
    </StageFrame>
  )
}

export interface ReplayStageProps {
  course: Course | undefined
  lap: Lap | undefined
  dt: number
  body: number
  real: boolean
  loading: boolean
  error: boolean
  onRetry: () => void
  /** 走行データが無いときの案内。指定があれば、読み込み状態より先に出す */
  unmeasured?: ReactNode
  /** 最後まで再生したら、約1秒止めて、頭から繰り返す（プレビュー。#679）。既定は、最後で止まる */
  loop?: boolean
}

/** 走行の盤面（プレビューと学習結果のシミュレーターで共用。#607）。未計測・読み込み中・失敗も同じ見た目にする */
export function ReplayStage({ course, lap, dt, body, real, loading, error, onRetry, unmeasured, loop = false }: ReplayStageProps) {
  if (unmeasured) return <StageFrame>{unmeasured}</StageFrame>
  if (error || loading || !course || !lap) return <StagePlaceholder error={error} onRetry={onRetry} />
  return <ReplayPlayer course={course} lap={lap} dt={dt} body={body} real={real} overlayPlay loop={loop} />
}
