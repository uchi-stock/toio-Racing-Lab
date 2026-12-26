// スタートシグナル（#608）。手動運転のカウント（3・2・1・GO!）を、
// 赤いランプの点灯と音で伝える。音はWeb Audioで生成し、音声ファイルは持たない。

export interface StartSignal {
  /** 点灯するランプの数（1〜3） */
  lit: number
  /** GO!（緑）かどうか */
  go: boolean
  /** 読み上げ用の説明 */
  label: string
}

/** カウントの文字から、シグナルの状態を返す。カウント以外はnull。 */
export function startSignal(banner: string): StartSignal | null {
  if (banner === 'GO!') return { lit: 3, go: true, label: 'スタート' }
  const n = Number(banner)
  if (!Number.isInteger(n) || n < 1 || n > 3) return null
  return { lit: 4 - n, go: false, label: `スタートまで${n}秒` }
}

/** カウントの文字に対応する音（周波数Hzと長さ秒）。カウント以外はnull。 */
export function startTone(banner: string): { frequency: number; seconds: number } | null {
  if (banner === 'GO!') return { frequency: 880, seconds: 0.35 }
  return startSignal(banner) ? { frequency: 440, seconds: 0.12 } : null
}

let context: AudioContext | null = null

/**
 * カウントの音を鳴らす。スタートボタンの操作をきっかけに呼ばれるため、
 * ブラウザの自動再生制限にはかからない。音が出せない環境では黙って諦める。
 */
export function playStartTone(banner: string): void {
  const tone = startTone(banner)
  if (!tone) return
  try {
    context ??= new AudioContext()
    if (context.state === 'suspended') void context.resume()
    const osc = context.createOscillator()
    const gain = context.createGain()
    const t = context.currentTime
    osc.type = 'sine'
    osc.frequency.value = tone.frequency
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + tone.seconds)
    osc.connect(gain).connect(context.destination)
    osc.start(t)
    osc.stop(t + tone.seconds)
  } catch {
    // 音が出せなくても、シグナルの表示だけでスタートが分かる
  }
}
