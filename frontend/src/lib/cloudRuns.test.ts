import { describe, expect, it } from 'vitest'
import { CLOUD_PREFIX, cloudRunsFor, isCloudId, jobToRun, jobVersion } from './cloudRuns'
import type { Job } from './training'

const job = (over: Partial<Job> = {}): Job => ({
  training_id: 't1', status: 'COMPLETED', progress: 1, created_at: '2026-12-22T01:35:50Z', started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'fast', seed: 3 }, reward_config: { speed: 0.3 },
  track_set: { fit_a4: true, min_radius_ratio: 0.4, difficulty: 'standard' }, parent_model_id: null,
  estimated_cost: 0.0004, actual_cost_estimate: 0.0004, budget: 0.1, error: null,
  evaluation_result: {
    fixed: { completed: 2, courses: 2, total_time: 9, lap_times: { oval: 4, fuji: 5 }, respawns: { oval: 0, fuji: 1 } },
    validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9.5 } }, version: 'v5', has_laps: true, train_seconds: 49,
  },
  ...over,
})

describe('jobToRun（自分のクラウド学習を、表の行にする。#250）', () => {
  it('完了した学習を、結果の行にする。名前は日本時間。コースの条件は、キーの順序によらず、「コースの選び方」と照合する', () => {
    const run = jobToRun(job(), 'v5')
    expect(run).toMatchObject({
      id: 'cloud-t1', name: '自分の学習 12-22 10:35', kind: 'ppo', cloud: true, action_mode: 'discrete', reaction: 'fast',
      timesteps: 50000, seed: 3, train_seconds: 49, reward_config: { speed: 0.3 }, course_choice: 'a4-tight', course_conditions: 'A4に収まる細い道',
      summary: { completed: 2, courses: 2, total_time: 9, lap_times: { oval: 4, fuji: 5 }, respawns: { oval: 0, fuji: 1 } },
      validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9.5 } },
    })
    expect(run?.resume_from).toBeUndefined()
    expect(run?.hyperparameters).toBeUndefined() // 画面からの学習は、学習率などを指定しない
  })

  it('学習率などを指定した学習は、その値を持つ。計測した版は、記録が無ければ、v8より前（v7）とみなす（#335）', () => {
    const cfg = { ...job().training_config, learning_rate: 0.001 }
    expect(jobToRun(job({ training_config: cfg }), 'v5')?.hyperparameters).toEqual({ learning_rate: 0.001 })
    expect(jobVersion(job())).toBe('v5')
    expect(jobVersion(job({ evaluation_result: null }))).toBe('v7')
  })

  it('続きの学習は、元の学習のidを、保存先の形で持つ（続きの元を、名前の末尾で探せる）', () => {
    expect(jobToRun(job({ parent_model_id: 'tp' }), 'v5')?.resume_from).toBe('cloud/tp/model.zip')
  })

  it('完了していない・評価が無い・版が違う学習は、行にしない。版を問わない（null）なら、版が違っても行にする', () => {
    for (const status of ['QUEUED', 'RUNNING', 'EVALUATING', 'FAILED', 'CANCELLED', 'BUDGET_EXCEEDED'] as const) {
      expect(jobToRun(job({ status }), 'v5')).toBeNull()
    }
    expect(jobToRun(job({ evaluation_result: null }), 'v5')).toBeNull()
    expect(jobToRun(job({ evaluation_result: { version: 'v5' } }), 'v5')).toBeNull() // 固定コースの評価が無い
    const v4 = job({ evaluation_result: { ...job().evaluation_result, version: 'v4' } })
    expect(jobToRun(v4, 'v5')).toBeNull()
    expect(jobToRun(v4, null)?.id).toBe('cloud-t1')
  })

  it('今の選択肢（ふつう）の学習は、そのidと名前を持つ（#338）', () => {
    expect(jobToRun(job({ track_set: { difficulty: 'normal' } }), 'v5')).toMatchObject({ course_choice: 'normal', course_conditions: 'ふつう' })
  })

  it('画面に無いコースの条件は、選び方のidを持たない', () => {
    const run = jobToRun(job({ track_set: { difficulty: 'unknown' } }), 'v5')
    expect(run?.course_choice).toBeUndefined()
    expect(run?.course_conditions).toBeUndefined()
  })

  it('cloudRunsFor: その版のものだけを、行にする。isCloudId は、印で見分ける', () => {
    const other = job({ training_id: 't2', evaluation_result: { ...job().evaluation_result, version: 'v4' } })
    expect(cloudRunsFor([job(), other, job({ training_id: 't3', status: 'RUNNING' })], 'v5').map((r) => r.id)).toEqual(['cloud-t1'])
    expect(isCloudId(`${CLOUD_PREFIX}t1`)).toBe(true)
    expect(isCloudId('20261222-ppo-200k')).toBe(false)
  })
})
