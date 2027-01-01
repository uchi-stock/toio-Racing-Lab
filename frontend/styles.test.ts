import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const styles = readFileSync('src/styles.css', 'utf-8')

// CSSはdev-standardsの共通テーマ（bootstrap-theme.css・common-theme.css）を踏襲する（#499）。
// 共通CIと配信workflowはsubmoduleを取得しないため直接importせず、ここに写している。
describe('共通テーマの踏襲', () => {
  it('共通テーマのCSS変数を定義している', () => {
    expect(styles).toContain('--app-bg:')
    expect(styles).toContain('--app-fg:')
    expect(styles).toContain("--bs-body-font-family: 'M PLUS Rounded 1c', sans-serif;")
    expect(styles).toContain('background: var(--app-bg)')
    expect(styles).toContain('color: var(--app-fg)')
  })

  it('共通のボタン押下フィードバックとフェードユーティリティがある', () => {
    expect(styles).toContain('button:hover:not(:disabled) { transform: scale(1.05); }')
    expect(styles).toContain('button:active:not(:disabled) { transform: translateY(2px); }')
    expect(styles).toContain('.fade-in {')
    expect(styles).toContain('.fade-out {')
  })

  it('画面下部の固定バーは、セーフエリアを避けて固定される（#478・#482）', () => {
    expect(styles).toContain('.bottom-bar {')
    expect(styles).toContain('position: fixed')
    expect(styles).toContain('bottom: calc(env(safe-area-inset-bottom) + 56px)')
    expect(styles).toContain('.bottom-bar-spacer {')
    expect(styles).toContain('.run-card.highlighted {')
  })

  it('出典（共通テーマ）をコメントに明記している', () => {
    expect(styles).toContain('shared/ui/bootstrap-theme.css')
    expect(styles).toContain('shared/ui/common-theme.css')
  })
})

describe('プレビューの盤面とタブ（#477・#487）', () => {
  it('タブは下部固定ナビで、本文の下余白で隠れない', () => {
    expect(styles).toMatch(/\.tabs \{\n {2}position: fixed;/)
    expect(styles).toContain('bottom: 0; z-index: 40;')
    expect(styles).toContain('calc(env(safe-area-inset-bottom) + 88px)')
  })

  it('タブは左右スクロール可能で、初期表示は先頭4件のみ（#558）', () => {
    // 横スクロールでき、スクロールバーは出さない
    expect(styles).toContain('overflow-x: auto; overflow-y: hidden; scrollbar-width: none;')
    expect(styles).toContain('.tabs::-webkit-scrollbar { display: none; }')
    // 各タブは表示幅の4分の1（右の余白分まで広げる）なので、5件目（公道）以降は初期表示の外
    expect(styles).toContain('flex: 0 0 calc((100% - 4px) / 4);')
    // スナップで左の余白分ずれて5件目が見えないよう、スナップ位置も余白に合わせる
    expect(styles).toContain('scroll-padding-left: 12px;')
  })

  it('盤面は上部に固定し、スクロールしても大きさを変えない。再生ボタンはコースに重ねない（#526・#528）', () => {
    expect(styles).toMatch(/\.preview-sticky \{\n {2}position: sticky;/)
    // 張り付いたら縮小する形は、コースの絵が拡大縮小して見え、下の内容も跳ねるため置かない
    expect(styles).not.toContain('is-stuck')
    expect(styles).not.toContain('.preview-stage canvas { transition: width')
    expect(styles).not.toContain('#play.play-overlay')
  })

  it('切替中・失敗時は骨組みの盤面に状態を重ねる', () => {
    expect(styles).toMatch(/\.preview-overlay \{\n {2}position: absolute; inset: 0;/)
    expect(styles).toContain('.preview-loading::before {')
    expect(styles).toContain('.preview-error {')
  })
})

describe('スマホで指で正確に操作できる寸法（#486・#494）', () => {
  it('シークバーのタップ領域は44px以上で、つまみが大きい', () => {
    expect(styles).toContain('#seek, #urban-seek, #cross-seek { display: block; height: 44px;')
    expect(styles).toContain('#seek::-webkit-slider-thumb')
    expect(styles).toMatch(/#seek::-webkit-slider-thumb[^{]*\{[^}]*width: 28px; height: 28px;/)
    expect(styles).toContain('#seek::-moz-range-thumb')
  })

  it('公道・十字路の再生位置のバーも、プレビューと同じ作りにそろえる（#625）', () => {
    for (const id of ['#urban-seek', '#cross-seek']) {
      for (const pseudo of ['-webkit-slider-runnable-track', '-webkit-slider-thumb', '-moz-range-track', '-moz-range-thumb']) {
        expect(styles, `${id}::${pseudo}`).toContain(`${id}::${pseudo}`)
      }
    }
  })

  it('選択ボタンとℹ️は間隔を空け、ℹ️は44pxの丸い枠で見分けられる', () => {
    expect(styles).toContain('.choice { display: flex; flex: 1 1 110px; min-width: 0; gap: 12px; }')
    expect(styles).toContain('#action-modes .choice, #reactions .choice { flex-basis: 100%; }')
    expect(styles).toMatch(/\.choice \.help-btn[^{]*\{[^}]*width: 44px; min-height: 44px;[^}]*border-radius: 50%;/)
  })

  it('報酬の−／＋と数値・リセットは44px以上で、変更中はバッジでも分かる', () => {
    expect(styles).toContain('.step-btn { flex: none; width: 44px; min-height: 44px;')
    expect(styles).toContain('.changed-badge')
    expect(styles).toContain('.stage-flash')
  })
})

// アカウントのメニュー（ログアウト・ログイン）は、盤面の固定枠より前に出し、下部のタブ・固定バー・モーダルよりは後ろ（#680）
describe('重なり順（#680）', () => {
  const zIndex = (selector: string) => {
    const found = styles.match(new RegExp(`^\\${selector} \\{[^}]*?z-index: (\\d+);`, 'm'))
    if (!found) throw new Error(`${selector} の z-index が、見つからない`)
    return Number(found[1])
  }

  it('盤面 < アカウントのメニュー < タブ・固定バー < モーダル', () => {
    expect(zIndex('.account-menu')).toBeGreaterThan(zIndex('.preview-sticky'))
    expect(zIndex('.account-menu')).toBeLessThan(zIndex('.tabs'))
    expect(zIndex('.account-menu')).toBeLessThan(zIndex('.bottom-bar'))
    expect(zIndex('.sheet-backdrop')).toBeGreaterThan(zIndex('.tabs'))
  })
})

// タップ領域は44px以上、リンクは枠付きで区別する（#495）。
// 情報画面のアンカーチップと印刷カードの折りたたみ開閉部も44px（#496）。
describe('タップ領域44px（#495・#496）', () => {
  it('タブ・情報リンク・学習のパラメータの開閉部が44px以上', () => {
    expect(styles).toMatch(/\.tabs a \{[^}]*min-height: 44px/)
    expect(styles).toMatch(/\.info-link \{[^}]*min-height: 44px/)
    expect(styles).toMatch(/\.run-card summary \{ min-height: 44px/)
    expect(styles).not.toContain('min-height: 40px')
  })

  it('情報リンクは枠付きの副ボタン風で、走行カードの再生リンクは色と「再生 ›」で分かる', () => {
    expect(styles).toMatch(/\.info-link \{[^}]*border: 1px solid/)
    expect(styles).toContain('.run-courses td a { color: #8ab4f8; }')
    expect(styles).toContain('.run-courses .replay-cue {')
  })

  it('見出しの下の「はじめての方へ」のリンクは、44px以上（#682）', () => {
    expect(styles).toMatch(/\.app-guide \{[^}]*min-height: 44px/)
  })

  it('アンカーチップと印刷カード・入稿条件の開閉部が44px以上', () => {
    expect(styles).toMatch(/\.info-anchors a \{[^}]*min-height: 44px/)
    expect(styles).toContain('.print-card summary, .print-note summary { min-height: 44px;')
  })
})

describe('横向きの全画面（#664）', () => {
  it('向きと高さで切り替える。縦向きの規則は変えない（横向き・高さが低いときだけ効く）', () => {
    expect(styles).toContain('@media (orientation: landscape) and (max-height: 500px)')
    expect(styles).toMatch(/\.preview-screen > \.preview-sticky \{\s*position: fixed; inset: 0;/)
  })

  it('Fullscreen API は使わない（iPhone の Safari では、動画以外の要素に使えない）', () => {
    const files = ['src/PreviewStage.tsx', 'src/Preview.tsx', 'src/ReplayPlayer.tsx', 'src/StageFrame.tsx']
    for (const f of files) {
      expect(readFileSync(f, 'utf-8'), f).not.toMatch(/requestFullscreen|webkitRequestFullscreen|fullscreenElement/)
    }
    expect(styles).not.toMatch(/:fullscreen/)
  })

  it('最小の操作（再生・一時停止、コースの切り替え）は、押せる高さ（44px以上）で、残る', () => {
    expect(styles).toMatch(/#play \{ flex: none; min-width: 104px; min-height: 44px;/)
    expect(styles).toMatch(/\.preview-screen > #courses button \{ min-height: 44px;/)
  })
})

