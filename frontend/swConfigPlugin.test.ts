import { describe, expect, it } from 'vitest'
import { buildSwConfig } from './swConfigPlugin'

function evalConfig(source: string): Record<string, unknown> {
  const self: { SW_CONFIG?: Record<string, unknown> } = {}
  // 生成した sw-config.js の中身を、実際に評価して確かめるテスト。評価するのは、このリポジトリが生成した文字列だけ
  // eslint-disable-next-line sonarjs/code-eval
  new Function('self', source)(self)
  return self.SW_CONFIG as Record<string, unknown>
}

describe('buildSwConfig', () => {
  it('Service Worker が読める形で、バージョンとビルドの値から、保存の名前を作る', () => {
    const cfg = evalConfig(buildSwConfig({ version: '1.2.0', buildId: 'abc' }))
    expect(cfg.cacheVersion).toBe('1.2.0-abc')
  })

  it('公開のたびに、保存の名前が変わる（古い保存・古い結果が残らない）', () => {
    const a = evalConfig(buildSwConfig({ version: '1.2.0', buildId: 'a' }))
    const b = evalConfig(buildSwConfig({ version: '1.2.0', buildId: 'b' }))
    expect(a.cacheVersion).not.toBe(b.cacheVersion)
  })

  it('3つの画面を先読みし、印刷PDFと結果データは保存せず、画面は常に最新を取る（#471）', () => {
    const cfg = evalConfig(buildSwConfig({ version: '1.0.0', buildId: 'x' }))
    expect(cfg.precacheUrls).toEqual(expect.arrayContaining(['./', 'results.html', 'runs.html', 'play.html', 'train.html', 'info.html']))
    expect(cfg.noCacheSameOriginPrefixes).toContain('/print/')
    // 結果データを保存すると、配信直後に古い「未計測」や再生できない走行が残る
    expect(cfg.noCacheSameOriginPrefixes).toContain('/results/')
    expect(cfg.navigationStrategy).toBe('network-first')
    expect(cfg.apiHostnames).toEqual([])
  })
})
