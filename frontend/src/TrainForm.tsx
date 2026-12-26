import { useEffect, useRef, useState, type ReactNode } from 'react'
import InfoButton from './InfoButton'
import { ACTION_LABEL, COURSE_CHOICES, MODE_LABEL, isLookaheadMode, REACTION_HINT, REACTION_LABEL, REWARD_FIELDS, formatWeight, weightsSummary, type Form, type FormSection, type Options, type RewardField } from './lib/training'
import { ACTION_HELP, MODE_HELP, REACTION_HELP, type HelpItem } from './lib/trainingHelp'
import { COURSE_SHAPES } from './lib/course-shapes'

/** 学習の設定を変える。変えたい項目だけを渡す（変えたあとの整合は、呼び出し側が取る） */
export type SetForm = (patch: Partial<Form>) => void
interface FormProps {
  form: Form
  options: Options
  set: SetForm
  /** 引き継ぎで変更されたセクション（#485）。見出しに印を出す */
  changedSections?: FormSection[]
}

/** 引き継ぎで変わったセクションの印（#485） */
export function ChangedMark({ section, changedSections }: { section: FormSection; changedSections?: FormSection[] }) {
  if (!changedSections?.includes(section)) return null
  return <span className="changed-mark" data-changed-mark={section}>引き継ぎで変更</span>
}

/**
 * 選択肢のボタンと、その横のℹ️（解説のモーダル。#334）。解説の無い選択肢（サーバーにだけ足されたもの）は、ℹ️を出さない。
 * スマホで誤タップしないよう、選択ボタンとℹ️の間隔を広く取り、ℹ️は丸い枠の見た目で分ける（#486。styles.css の .choice）。
 */
function Choice({ group, name, help, children }: { group: string; name: string; help?: HelpItem[]; children: ReactNode }) {
  return (
    <div className="choice">
      {children}
      {help && (
        <InfoButton label={`${group}「${name}」`} title={`${group}: ${name}`}>
          <dl className="help-items">
            {help.map((h) => <div key={h.heading}><dt>{h.heading}</dt><dd>{h.text}</dd></div>)}
          </dl>
        </InfoButton>
      )}
    </div>
  )
}

/** 学習の量と、操作のしかた（どちらも、選んで押す） */
export function ModePicker({ form, options, set, changedSections }: FormProps) {
  return (
    <>
    <div className="pick pick-with-help" id="modes-label">
      <span>学習の量</span><ChangedMark section="mode" changedSections={changedSections} />
      <InfoButton label="学習の量" title="学習の量">
        <dl className="help-items">
          {MODE_HELP.map((h) => <div key={h.heading}><dt>{h.heading}</dt><dd>{h.text}</dd></div>)}
        </dl>
      </InfoButton>
    </div>
    <div className="ctl-row chips" id="modes" role="group" aria-labelledby="modes-label" style={{ marginTop: 0 }}>
      {Object.entries(options.modes).map(([m, steps]) => (
        <button key={m} type="button" data-mode={m} className={m === form.mode ? 'on' : ''} onClick={() => set({ mode: m })}>
          {MODE_LABEL[m] ?? m}
          <small>{steps.toLocaleString('ja-JP')}</small>
        </button>
      ))}
    </div>
    <div className="pick" id="action-modes-label">操作のしかた<ChangedMark section="action" changedSections={changedSections} /></div>
    <div className="ctl-row chips" id="action-modes" role="group" aria-labelledby="action-modes-label" style={{ marginTop: 0 }}>
      {options.action_modes.map((a) => (
        <Choice key={a} group="操作のしかた" name={ACTION_LABEL[a] ?? a} help={ACTION_HELP[a]}>
          <button type="button" data-action={a} className={a === form.actionMode ? 'on' : ''} onClick={() => set({ actionMode: a })}>
            {ACTION_LABEL[a] ?? a}
          </button>
        </Choice>
      ))}
    </div>
    </>
  )
}

/** 学習に使うコース（絵のカードから選ぶ） */
export function CourseCards({ form, set, changedSections }: Pick<FormProps, 'form' | 'set' | 'changedSections'>) {
  return (
    <>
    <div className="pick" id="course-label">学習に使うコース<ChangedMark section="course" changedSections={changedSections} /></div>
    <div className="course-cards" id="course-cards" role="radiogroup" aria-labelledby="course-label">
      {COURSE_CHOICES.map((c) => (
        <button
          key={c.id} type="button" role="radio" aria-checked={c.id === form.course} data-course-choice={c.id}
          className={c.id === form.course ? 'on' : ''} onClick={() => set({ course: c.id })}
        >
          <CourseShapes id={c.id} />
          <b>{c.label}</b>
          <small>{c.hint}</small>
        </button>
      ))}
    </div>
    <p className="hint" id="course-shape-note">絵は見本の例です。学習のたびに、コースの形は変わります。</p>
    </>
  )
}

/** 報酬の重み1項目（#486）。スライダーに加え、−／＋・数値の直接入力・その項目だけ初期値へ戻す操作を持つ */
function WeightRow({ field, value, def, onChange }: { field: RewardField; value: number; def: number; onChange: (v: number) => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const editingNow = editing !== null
  useEffect(() => {
    if (editingNow) { inputRef.current?.focus(); inputRef.current?.select() }
  }, [editingNow])
  const changed = value !== def
  const clamp = (v: number) => Math.min(field.max, Math.max(field.min, Math.round(v * 100) / 100))
  // スライダーだけ、初期値の近く（1ステップ分）で初期値に吸着する。−／＋と直接入力は吸着せず、細かい値も入れられる
  const slide = (v: number) => onChange(Number.isFinite(def) && Math.abs(v - def) <= field.step * 1.5 ? def : v)
  const commit = () => {
    if (editing === null) return
    const v = Number(editing)
    if (editing.trim() !== '' && Number.isFinite(v)) onChange(clamp(v))
    setEditing(null)
  }
  const pos = (v: number) => Math.min(1, Math.max(0, (v - field.min) / (field.max - field.min)))
  return (
    <div className="weight">
      <div className="weight-head">
        <span>
          {field.label}
          {changed && <span className="changed-badge">● 変更中</span>}
        </span>
        <span className="weight-actions">
          {changed && (
            <button type="button" className="weight-reset" data-weight-reset={field.key} aria-label={`${field.label}を初期値に戻す`} onClick={() => onChange(def)}>
              ↩ 初期値
            </button>
          )}
          {editingNow ? (
            <input
              ref={inputRef} type="number" inputMode="decimal" className="weight-input" data-weight-input={field.key}
              min={field.min} max={field.max} step={field.step} aria-label={`${field.label}の値を直接入力`} value={editing}
              onChange={(e) => setEditing(e.target.value)} onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); commit() }
                if (e.key === 'Escape') setEditing(null)
              }}
            />
          ) : (
            <button
              type="button" className={`value${changed ? ' changed' : ''}`} data-weight-value={field.key}
              aria-label={`${field.label}の値 ${formatWeight(value)}。タップして直接入力`}
              onClick={() => setEditing(formatWeight(value))}
            >
              {formatWeight(value)}
            </button>
          )}
        </span>
      </div>
      <small>{field.hint}</small>
      <div className="slider-row">
        <button
          type="button" className="step-btn" aria-label={`${field.label}を減らす`} disabled={value <= field.min}
          onClick={() => onChange(clamp(value - field.step))}
        >−</button>
        <div className="slider">
          <input
            type="range" min={field.min} max={field.max} step={field.step} data-weight={field.key} aria-label={field.label}
            className={changed ? 'changed' : ''} value={value}
            onChange={(e) => slide(Number(e.target.value))}
          />
          {Number.isFinite(def) && <i className="default-mark" aria-hidden="true" title="初期値" style={{ left: `calc(14px + (100% - 28px) * ${pos(def)})` }} />}
        </div>
        <button
          type="button" className="step-btn" aria-label={`${field.label}を増やす`} disabled={value >= field.max}
          onClick={() => onChange(clamp(value + field.step))}
        >＋</button>
      </div>
    </div>
  )
}

/** 報酬の重み（スライダー）。初期値からの変更が、色以外（「● 変更中」）でも分かる */
export function WeightsPanel({ form, options, set, changedSections }: FormProps) {
  return (
    <details id="weights-panel">
      <summary>走りの性格を調整する<ChangedMark section="weights" changedSections={changedSections} /><span className="state" id="weights-state">{weightsSummary(form.weights, options.reward_defaults)}</span></summary>
      <div className="weights" id="weights">
        {REWARD_FIELDS.map((f) => {
          const def = options.reward_defaults[f.key]
          const raw = form.weights[f.key]
          const value = Number.isFinite(raw) ? raw : def
          return (
            <WeightRow
              key={f.key} field={f} value={value} def={def}
              onChange={(v) => set({ weights: { ...form.weights, [f.key]: v } })}
            />
          )
        })}
        <button type="button" id="weights-reset" onClick={() => set({ weights: { ...options.reward_defaults } })}>初期値に戻す</button>
      </div>
    </details>
  )
}

/** 人間らしさ（反応の遅れ） */
export function ReactionPanel({ form, options, set, changedSections }: FormProps) {
  const locked = isLookaheadMode(form.actionMode)
  return (
    <details id="reaction-panel">
      {/* 先読み方式では指定できないことを、折りたたみを開かなくても見出しで分かるようにする（#486） */}
      <summary>人間らしさ（反応の遅れ）<ChangedMark section="reaction" changedSections={changedSections} /><span className={`state${locked ? ' locked' : ''}`} id="reaction-state">{locked ? '先読み方式のため指定不可' : (REACTION_LABEL[form.reaction] ?? form.reaction)}</span></summary>
      <div className="ctl-row chips" id="reactions">
        {options.reactions.map((r) => (
          <Choice key={r} group="人間らしさ" name={REACTION_LABEL[r] ?? r} help={REACTION_HELP[r]}>
            <button type="button" data-reaction={r} className={r === form.reaction ? 'on' : ''} disabled={locked && r !== 'none'} onClick={() => set({ reaction: r })}>
              {REACTION_LABEL[r] ?? r}
            </button>
          </Choice>
        ))}
      </div>
      <div className="hint" id="reaction-hint">{locked ? 'AIが先読み距離を決める方式では、反応の遅れは、まだ指定できません。' : (REACTION_HINT[form.reaction] ?? '')}</div>
    </details>
  )
}

/** コースのカードの絵。「ふつう」は、幅のある4つを、小さく並べる（#338）。ほかは1つ */
function CourseShapes({ id }: { id: string }) {
  return (
    <span className="course-shapes">
      {COURSE_SHAPES[id].map((pts) => <CourseShape key={pts.join(' ')} pts={pts} />)}
    </span>
  )
}

/** 上から見た道の形（実際のコース生成の形。scripts/gen_course_shapes.py）。 */
function CourseShape({ pts }: { pts: [number, number][] }) {
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ') + ' Z'
  return (
    <svg viewBox="0 0 100 70" className="course-shape" aria-hidden="true">
      <path d={d} className="road" />
      <path d={d} className="line" />
    </svg>
  )
}
