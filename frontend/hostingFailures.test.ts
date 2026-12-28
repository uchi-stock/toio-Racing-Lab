import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 公開URLの動作確認（scripts/e2e-hosting.js）で、取得失敗に数えない通信の判定（#622）
const { isAbortedFont } = createRequire(import.meta.url)(join(process.cwd(), '..', 'scripts', 'hosting-failures.js')) as {
  isAbortedFont: (url: string, errorText: string | undefined) => boolean
}

const FONT = 'https://example.cloudfront.net/assets/m-plus-rounded-1c-108-400-normal-ClE0F6l6.woff2'

describe('動作確認の取得失敗の判定', () => {
  it('画面の移動で中断されたフォントの取得は、失敗に数えない', () => {
    expect(isAbortedFont(FONT, 'net::ERR_ABORTED')).toBe(true)
    expect(isAbortedFont(`${FONT}?v=1`, 'net::ERR_ABORTED')).toBe(true)
  })

  it('中断以外の理由で失敗したフォントの取得は、失敗に数える', () => {
    expect(isAbortedFont(FONT, 'net::ERR_CONNECTION_RESET')).toBe(false)
    expect(isAbortedFont(FONT, undefined)).toBe(false)
  })

  it('フォント以外の取得は、中断でも、失敗に数える', () => {
    expect(isAbortedFont('https://example.cloudfront.net/assets/index-abc.js', 'net::ERR_ABORTED')).toBe(false)
    expect(isAbortedFont('https://example.cloudfront.net/results/index_v9.json', 'net::ERR_ABORTED')).toBe(false)
    expect(isAbortedFont('https://example.cloudfront.net/other/font.woff2', 'net::ERR_ABORTED')).toBe(false)
  })

  it('URLとして読めないものは、失敗に数える', () => {
    expect(isAbortedFont('not a url', 'net::ERR_ABORTED')).toBe(false)
  })
})
