import { describe, expect, it } from 'vitest'
import { DEFAULT_VERSION, VERSIONS, VERSION_INFO, buildQuery, isA3Only, isRealScale, parseVersion, printDir } from './query'

describe('parseVersion', () => {
  it('知っている版は、そのまま使う', () => {
    for (const v of VERSIONS) expect(parseVersion(v)).toBe(v)
  })
  it('無い・知らない版は、現在の版（v7）にする', () => {
    expect(parseVersion(null)).toBe(DEFAULT_VERSION)
    expect(parseVersion('v9')).toBe('v7')
    expect(DEFAULT_VERSION).toBe('v7')
  })
})

describe('版ごとの扱い', () => {
  it('実寸の版は v3〜v7。v1・v2 は違う', () => {
    expect(['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7'].map((v) => isRealScale(parseVersion(v)))).toEqual([false, false, true, true, true, true, true])
    expect(VERSIONS.filter(isA3Only)).toEqual(['v6', 'v7']) // 用紙がA3だけの版（#256）
  })
  it('印刷PDFの置き場所は、v5・v6が版ごとのフォルダ。v7は、同じコースのv6のPDFを使う（#184）', () => {
    expect(printDir('v5')).toBe('print/v5/')
    expect(printDir('v6')).toBe('print/v6/')
    expect(printDir('v7')).toBe('print/v6/')
    expect(printDir('v4')).toBe('print/')
  })
  it('現在の版には、案内文が無い。旧版には、ある', () => {
    expect(VERSION_INFO.v7).toBe('')
    expect(VERSION_INFO.v6).toContain('旋回の限界が無い')
    expect(VERSION_INFO.v5).toContain('v5')
    expect(VERSION_INFO.v4).toContain('v4')
  })
})

describe('buildQuery', () => {
  it('アドレスの形（?v=&course=&model=）を作る', () => {
    expect(buildQuery('v5', 'fuji', 'pure-pursuit')).toBe('v=v5&course=fuji&model=pure-pursuit')
  })
})
