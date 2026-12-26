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

  it('出典（共通テーマ）をコメントに明記している', () => {
    expect(styles).toContain('shared/ui/bootstrap-theme.css')
    expect(styles).toContain('shared/ui/common-theme.css')
  })
})
