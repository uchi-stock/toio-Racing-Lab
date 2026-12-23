import { ACTION_LABEL, COURSE_CHOICES, MODE_LABEL, isLookaheadMode, REACTION_HINT, REACTION_LABEL, REWARD_FIELDS, formatWeight, weightsSummary, type Form, type Options } from './lib/training'
import { COURSE_SHAPES } from './lib/course-shapes'

/** 学習の設定を変える。変えたい項目だけを渡す（変えたあとの整合は、呼び出し側が取る） */
export type SetForm = (patch: Partial<Form>) => void
interface FormProps {
  form: Form
  options: Options
  set: SetForm
}

/** 学習の量と、操作のしかた（どちらも、選んで押す） */
export function ModePicker({ form, options, set }: FormProps) {
  return (
    <>
    <div className="pick" id="modes-label">学習の量</div>
    <div className="ctl-row chips" id="modes" role="group" aria-labelledby="modes-label" style={{ marginTop: 0 }}>
      {Object.entries(options.modes).map(([m, steps]) => (
        <button key={m} type="button" data-mode={m} className={m === form.mode ? 'on' : ''} onClick={() => set({ mode: m })}>
          {MODE_LABEL[m] ?? m}
          <small>{steps.toLocaleString('ja-JP')}</small>
        </button>
      ))}
    </div>
    <div className="pick" id="action-modes-label">操作のしかた</div>
    <div className="ctl-row chips" id="action-modes" role="group" aria-labelledby="action-modes-label" style={{ marginTop: 0 }}>
      {options.action_modes.map((a) => (
        <button key={a} type="button" data-action={a} className={a === form.actionMode ? 'on' : ''} onClick={() => set({ actionMode: a })}>
          {ACTION_LABEL[a] ?? a}
        </button>
      ))}
    </div>
    </>
  )
}

/** 学習に使うコース（絵のカードから選ぶ） */
export function CourseCards({ form, set }: Pick<FormProps, 'form' | 'set'>) {
  return (
    <>
    <div className="pick" id="course-label">学習に使うコース</div>
    <div className="course-cards" id="course-cards" role="radiogroup" aria-labelledby="course-label">
      {COURSE_CHOICES.map((c) => (
        <button
          key={c.id} type="button" role="radio" aria-checked={c.id === form.course} data-course-choice={c.id}
          className={c.id === form.course ? 'on' : ''} onClick={() => set({ course: c.id })}
        >
          <CourseShape id={c.id} />
          <b>{c.label}</b>
          <small>{c.hint}</small>
        </button>
      ))}
    </div>
    <p className="hint" id="course-shape-note">絵は見本の1例です。学習のたびに、コースの形は変わります。</p>
    </>
  )
}

/** 報酬の重み（スライダー）。初期値からの変更が、見える */
export function WeightsPanel({ form, options, set }: FormProps) {
  return (
    <details id="weights-panel">
      <summary>走りの性格を調整する<span className="state" id="weights-state">{weightsSummary(form.weights, options.reward_defaults)}</span></summary>
      <div className="weights" id="weights">
        {REWARD_FIELDS.map((f) => {
          const def = options.reward_defaults[f.key]
          const raw = form.weights[f.key]
          const value = Number.isFinite(raw) ? raw : def
          const changed = value !== def
          const pos = (v: number) => Math.min(1, Math.max(0, (v - f.min) / (f.max - f.min)))
          return (
            <div key={f.key} className="weight">
              <div className="weight-head">
                <span>{f.label}</span>
                <span className={`value${changed ? ' changed' : ''}`} data-weight-value={f.key}>{formatWeight(value)}</span>
              </div>
              <small>{f.hint}</small>
              <div className="slider">
                <input
                  type="range" min={f.min} max={f.max} step={f.step} data-weight={f.key} aria-label={f.label}
                  className={changed ? 'changed' : ''} value={value}
                  onChange={(e) => set({ weights: { ...form.weights, [f.key]: Number(e.target.value) } })}
                />
                {Number.isFinite(def) && <i className="default-mark" aria-hidden="true" title="初期値" style={{ left: `calc(11px + (100% - 22px) * ${pos(def)})` }} />}
              </div>
            </div>
          )
        })}
        <button type="button" id="weights-reset" onClick={() => set({ weights: { ...options.reward_defaults } })}>初期値に戻す</button>
      </div>
    </details>
  )
}

/** 人間らしさ（反応の遅れ） */
export function ReactionPanel({ form, options, set }: FormProps) {
  const locked = isLookaheadMode(form.actionMode)
  return (
    <details id="reaction-panel">
      <summary>人間らしさ（反応の遅れ）<span className="state" id="reaction-state">{REACTION_LABEL[form.reaction] ?? form.reaction}</span></summary>
      <div className="ctl-row chips" id="reactions">
        {options.reactions.map((r) => (
          <button key={r} type="button" data-reaction={r} className={r === form.reaction ? 'on' : ''} disabled={locked && r !== 'none'} onClick={() => set({ reaction: r })}>
            {REACTION_LABEL[r] ?? r}
          </button>
        ))}
      </div>
      <div className="hint" id="reaction-hint">{locked ? 'AIが先読み距離を決める方式では、反応の遅れは、まだ指定できません。' : (REACTION_HINT[form.reaction] ?? '')}</div>
    </details>
  )
}

/** コースのカードの絵。上から見た道の形（実際のコース生成の形。scripts/gen_course_shapes.py）。 */
export function CourseShape({ id }: { id: string }) {
  const pts = COURSE_SHAPES[id]
  if (!pts) return <svg viewBox="0 0 100 70" className="course-shape" aria-hidden="true" />
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ') + ' Z'
  return (
    <svg viewBox="0 0 100 70" className="course-shape" aria-hidden="true">
      <path d={d} className="road" />
      <path d={d} className="line" />
    </svg>
  )
}
