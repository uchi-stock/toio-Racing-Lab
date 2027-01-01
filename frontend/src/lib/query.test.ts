import { describe, expect, it } from 'vitest'
import { ARCHIVED_COURSES, ARCHIVE_VERSION, COLLECTION_VERSION, DEFAULT_VERSION, VERSIONS, ARCHIVE_VERSIONS, VERSION_INFO, buildQuery, collectionSwitch, courseInfo, isA3Only, isArchiveVersion, isRealScale, parseVersion, printDir, sourceVersion, isPlayable, MAIN_EXCLUDED_COURSES, legacyCourseRedirect, redirectLegacyCourse } from './query'

describe('parseVersion', () => {
  it('知っている版は、そのまま使う', () => {
    for (const v of VERSIONS) expect(parseVersion(v)).toBe(v)
  })
  it('無い・知らない版は、現在の版（v9）にする', () => {
    expect(parseVersion(null)).toBe(DEFAULT_VERSION)
    expect(parseVersion('v10')).toBe('v9')
    expect(DEFAULT_VERSION).toBe('v9')
  })
})

describe('版ごとの扱い', () => {
  it('実寸の版は v3〜v9。v1・v2 は違う', () => {
    expect(['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9'].map((v) => isRealScale(parseVersion(v)))).toEqual([false, false, true, true, true, true, true, true, true])
    expect(VERSIONS.filter(isA3Only)).toEqual(['v6', 'v7', 'v8', 'v9', 'k1', 'k2']) // 用紙がA3だけの版（#256）。コース集（k1・k2）も、A3だけ
    expect(isRealScale('k2')).toBe(true)
  })
  it('コース集（k2。#63・#563）: 印刷PDFは、print/collection/。アーカイブはv8〜旧v1だけ（#431）', () => {
    expect(printDir('k2')).toBe('print/collection/')
    expect(ARCHIVE_VERSIONS).toEqual(['v8', 'v7', 'v6', 'v5', 'v4', 'v3', 'v2', 'v1'])
    expect(isArchiveVersion('v9')).toBe(false)
    expect(isArchiveVersion('v8')).toBe(true)
    expect(isArchiveVersion('k2')).toBe(false)
    expect(sourceVersion('v9', 'mobility-resort-motegi'), 'もてぎはコース集の走行データと印刷PDFを使う（#603）').toBe('k2')
    expect(sourceVersion('v9', 'oval')).toBe('v9')
    expect(sourceVersion('v5', 'suzuka-south')).toBe('v5')
  })
  it('固定コースとアーカイブ（コース集の画面。#333）の、行き来のリンクを作る', () => {
    expect(collectionSwitch('v9')).toEqual({ href: '?v=k2', label: 'アーカイブを見る →' })
    expect(collectionSwitch(COLLECTION_VERSION).href).toBe('?v=v9')
    expect(collectionSwitch(ARCHIVE_VERSION).href, 'v7からも、固定コースに戻る').toBe('?v=v9')
    expect(collectionSwitch('v5').href).toBe('?v=k2')
  })
  it('アーカイブの画面（k2・v7）のオーバル・教習所は、v7のデータを読み、v7のコースだと説明する（#333・#452・#688）', () => {
    expect(ARCHIVED_COURSES).toEqual(['oval', 'driving-school'])
    expect(sourceVersion('k2', 'oval')).toBe('v7')
    expect(sourceVersion('k2', 'driving-school')).toBe('v7')
    expect(sourceVersion('v9', 'suzuka-south'), 'メインの鈴鹿南コースは、コース集の走行データを読む').toBe('k2')
    expect(sourceVersion('v5', 'driving-school'), 'ほかの版の教習所は、その版のまま').toBe('v5')
    expect(courseInfo('k2', 'oval')).toContain('オーバルは、以前の標準のコース（v7）')
    expect(courseInfo('k2', 'driving-school')).toContain('教習所は、以前の標準のコース（v7）')
    expect(courseInfo('v7', 'oval')).toContain('オーバルは、以前の標準のコース（v7）')
    expect(courseInfo('k2', ''), 'コースが決まる前は、アーカイブの説明').toBe(VERSION_INFO.k2)
    for (const v of ['k2', 'v7'] as const) expect(VERSION_INFO[v]).toContain('オーバルと教習所')
    expect(courseInfo('v5', 'driving-school')).toBe(VERSION_INFO.v5)
  })
  it('印刷PDFの置き場所は、v5・v6が版ごとのフォルダ。v7は、同じコースのv6のPDFを使う（#184）', () => {
    expect(printDir('v5')).toBe('print/v5/')
    expect(printDir('v6')).toBe('print/v6/')
    expect(printDir('v7')).toBe('print/v6/')
    expect(printDir('v8')).toBe('print/v8/') // オーバル・富士・鈴鹿（#339）
    expect(printDir('v9')).toBe('print/v8/') // v9は、同じコースのv8のPDFを使う（#563）
    expect(printDir('v4')).toBe('print/')
  })
  it('現在の版には、案内文が無い。旧版には、ある', () => {
    expect(VERSION_INFO.v9).toBe('')
    expect(VERSION_INFO.v8).toContain('走行制約')
    expect(VERSION_INFO.v7).toContain('教習所')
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

describe('isPlayable（#626）', () => {
  it('現在の版（v9）のオーバルだけ、プレビューで再生できない。ほかの版×コースは、再生できる', () => {
    expect(MAIN_EXCLUDED_COURSES).toEqual(['oval'])
    expect(isPlayable('v9', 'oval')).toBe(false)
    expect(isPlayable('v9', 'fuji')).toBe(true)
    expect(isPlayable('v9', 'tsukuba-circuit')).toBe(true)
    for (const v of ['v8', 'v7', 'v6', 'v5', 'v4', 'v3', 'v2', 'v1', 'k2'] as const) expect(isPlayable(v, 'oval')).toBe(true)
    // アーカイブの画面（v7・k2）は、オーバルと教習所だけ（#688）
    for (const v of ['v7', 'k2'] as const) {
      expect(isPlayable(v, 'driving-school')).toBe(true)
      expect(isPlayable(v, 'fuji')).toBe(false)
    }
    expect(isPlayable('v8', 'fuji')).toBe(true)
  })
})

describe('古いアドレスの移し替え（#631）', () => {
  it('アーカイブの画面（k2・v7）で、オーバル・教習所以外のコースを指すアドレスは、トップ（v9）の同じコース・同じモデルへ移る', () => {
    for (const course of ['suzuka-south', 'suzuka-circuit', 'tsukuba-circuit', 'mobility-resort-motegi', 'fuji']) {
      expect(legacyCourseRedirect(`?v=k2&course=${course}&model=ppo-a`), `k2 ${course}`).toBe(`?v=v9&course=${course}&model=ppo-a`)
    }
    expect(legacyCourseRedirect('?v=v7&course=fuji&model=pure-pursuit')).toBe('?v=v9&course=fuji&model=pure-pursuit')
  })

  it('ほかのパラメーター・並びは、そのまま残る', () => {
    expect(legacyCourseRedirect('?model=ppo-a&course=suzuka-south&v=k2&x=1')).toBe('?model=ppo-a&course=suzuka-south&v=v9&x=1')
  })

  it('移さないもの: アーカイブのコース（オーバル・教習所）・トップ・旧版・コースの指定が無いアドレス', () => {
    expect(legacyCourseRedirect('?v=k2&course=oval')).toBeNull()
    expect(legacyCourseRedirect('?v=v7&course=driving-school&model=ppo-a')).toBeNull()
    expect(legacyCourseRedirect('?v=v9&course=suzuka-south')).toBeNull()
    expect(legacyCourseRedirect('?v=v8&course=fuji')).toBeNull()
    expect(legacyCourseRedirect('?v=k2')).toBeNull()
    expect(legacyCourseRedirect('')).toBeNull()
    expect(legacyCourseRedirect('?course=suzuka-south'), 'vが無いときは、トップの扱い').toBeNull()
  })

  it('redirectLegacyCourse: 移すときは、パス・ハッシュを残して置き換え（履歴に残さない）、true を返す', () => {
    const calls: string[] = []
    const loc = { search: '?v=k2&course=suzuka-south&model=m', pathname: '/index.html', hash: '#a', replace: (u: string | URL) => { calls.push(String(u)) } }
    expect(redirectLegacyCourse(loc)).toBe(true)
    expect(calls).toEqual(['/index.html?v=v9&course=suzuka-south&model=m#a'])
  })

  it('redirectLegacyCourse: 移す必要が無いときは、何もせず false', () => {
    const calls: string[] = []
    const loc = { search: '?v=k2&course=oval', pathname: '/', hash: '', replace: (u: string | URL) => { calls.push(String(u)) } }
    expect(redirectLegacyCourse(loc)).toBe(false)
    expect(calls).toEqual([])
  })
})
