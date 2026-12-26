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

  it('盤面は上部に固定し、スクロールしても大きさを変えない。再生ボタンだけ重ねる（#528）', () => {
    expect(styles).toMatch(/\.preview-sticky \{\n {2}position: sticky;/)
    // 張り付いたら縮小する形は、コースの絵が拡大縮小して見え、下の内容も跳ねるため置かない
    expect(styles).not.toContain('is-stuck')
    expect(styles).not.toContain('.preview-stage canvas { transition: width')
    expect(styles).toMatch(/#play\.play-overlay \{\n {2}position: absolute;/)
  })

  it('切替中・失敗時は骨組みの盤面に状態を重ねる', () => {
    expect(styles).toMatch(/\.preview-overlay \{\n {2}position: absolute; inset: 0;/)
    expect(styles).toContain('.preview-loading::before {')
    expect(styles).toContain('.preview-error {')
  })
})
