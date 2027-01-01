// Pythonが書き出す結果のデータ（app/results/）の形。
export type Pt = [number, number]

export interface Course {
  id: string
  label: string
  width: number
  length: number
  min_radius_ratio: number
  centerline: Pt[]
  note?: string
}

export interface Run {
  id: string
  name: string
  kind: string
  created: string
  /** 現在の表で、タイムがコース集（k2）の計測だけにある、固定コースと共通のコース。走行は、コース集のデータを読む（#632） */
  collectionCourses?: string[]
  summary: { completed: number; courses?: number; total_time: number | null; lap_times?: Record<string, number | null>; respawns?: Record<string, number> }
  action_mode?: string
  reaction?: string
  offtrack?: string // 計測のコースアウトの扱い。respawn=スピンして再開。無い古い結果は、コースアウトで終了（#82）
  timesteps?: number
  train_seconds?: number
  seed?: number
  reward_config?: Record<string, number>
  hyperparameters?: Record<string, number> // 学習の設定（学習率・バッチの大きさなど）。一覧画面で見せる（#140）
  resume_from?: string // 続きから学習した元のモデルの場所
  model?: string
  note?: string
  // 先読み調整（adaptive_pure_pursuit）の設定。道幅が narrow_below_width より細いときは narrow、そうでなければ wide（#171）
  controller?: { wide: Record<string, number>; narrow: Record<string, number>; narrow_below_width: number }
  cloud?: boolean // 自分のクラウド学習の結果（ログイン中だけ、表に並ぶ。#250）
  course_choice?: string // クラウド学習の結果: 学習画面の「コースの選び方」のid。以前の選択肢のidのこともある（training.ts の courseChoiceOfRun で、今のidにそろえる。#338）
  unmeasured?: boolean // この版のコースで、まだ計測していない（モデルのファイルが無く、走らせ直せない。#339）。タイムは「未計測」と出す
  unmeasuredCourses?: string[] // 統合した表（#431）で、そのコースだけ計測していないもの。タイムは「未計測」と出す
  archived?: boolean // アーカイブ（過去のモデル）。プレビューの選択欄では、メインとは別に出す（#126）
  course_conditions?: string | { shape?: string; width?: number[]; size?: number[]; fit_a4?: boolean; min_radius_ratio?: number }
  // 学習に使っていないシードのコースでの検証（#123）。wide=広いランダムな道、same=学習と同じ条件（学習の条件が分かるときだけ）
  validation?: { episodes: number; wide: Validation; same?: Validation }
}

export interface Validation {
  completion_rate: number
  mean_lap_time: number | null
}

export interface Benchmark {
  courses: Course[]
  vehicle?: { body: number; wheel_base?: number; max_speed?: number }
}

export interface Lap {
  completed: boolean
  lap_time: number | null
  frames: [number, number, number][]
}

export interface Laps {
  dt: number
  laps: Record<string, Lap>
}
