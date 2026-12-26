import { describe, expect, it } from 'vitest'
import { ARCHIVED_COURSES, ARCHIVE_VERSION, COLLECTION_VERSION, DEFAULT_VERSION, VERSIONS, ARCHIVE_VERSIONS, VERSION_INFO, buildQuery, collectionSwitch, courseInfo, courseVersion, isA3Only, isArchiveVersion, isRealScale, parseVersion, printDir, sourceVersion } from './query'

describe('parseVersion', () => {
  it('知っている版は、そのまま使う', () => {
    for (const v of VERSIONS) expect(parseVersion(v)).toBe(v)
  })
  it('無い・知らない版は、現在の版（v8）にする', () => {
    expect(parseVersion(null)).toBe(DEFAULT_VERSION)
    expect(parseVersion('v9')).toBe('v8')
    expect(DEFAULT_VERSION).toBe('v8')
  })
})

describe('版ごとの扱い', () => {
  it('実寸の版は v3〜v8。v1・v2 は違う', () => {
    expect(['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8'].map((v) => isRealScale(parseVersion(v)))).toEqual([false, false, true, true, true, true, true, true])
    expect(VERSIONS.filter(isA3Only)).toEqual(['v6', 'v7', 'v8', 'k1']) // 用紙がA3だけの版（#256）。コース集（k1）も、A3だけ
    expect(isRealScale('k1')).toBe(true)
  })
  it('コース集（k1。#63）: 印刷PDFは、print/collection/。アーカイブはv7〜旧v1だけ（#431）', () => {
    expect(printDir('k1')).toBe('print/collection/')
    expect(VERSION_INFO.k1).toContain('カートコース')
    expect(ARCHIVE_VERSIONS).toEqual(['v7', 'v6', 'v5', 'v4', 'v3', 'v2', 'v1'])
    expect(isArchiveVersion('v8')).toBe(false)
    expect(isArchiveVersion('k1')).toBe(false)
    expect(courseVersion('v8', 'suzuka-south')).toBe('k1') // 統合表から、コース集のコースを開く
    expect(courseVersion('v8', 'oval')).toBe('v8')
    expect(courseVersion('v5', 'suzuka-south')).toBe('v5')
  })
  it('固定コースとアーカイブ（コース集の画面。#333）の、行き来のリンクを作る', () => {
    expect(collectionSwitch('v8')).toEqual({ href: '?v=k1', label: 'アーカイブ（オーバル・教習所）を見る →' })
    expect(collectionSwitch(COLLECTION_VERSION).href).toBe('?v=v8')
    expect(collectionSwitch(ARCHIVE_VERSION).href, 'v7からも、固定コースに戻る').toBe('?v=v8')
    expect(collectionSwitch('v5').href).toBe('?v=k1')
  })
  it('アーカイブの画面のオーバル・教習所は、v7のデータを読み、v7のコースだと説明する（#333・#452）', () => {
    expect(ARCHIVED_COURSES).toEqual(['oval', 'driving-school'])
    expect(sourceVersion('k1', 'oval')).toBe('v7')
    expect(sourceVersion('k1', 'driving-school')).toBe('v7')
    expect(sourceVersion('k1', 'suzuka-south')).toBe('k1')
    expect(sourceVersion('v8', 'suzuka-south'), 'メインの鈴鹿南コースは、コース集の走行データを読む').toBe('k1')
    expect(sourceVersion('v5', 'driving-school'), 'ほかの版の教習所は、その版のまま').toBe('v5')
    expect(courseInfo('k1', 'oval')).toContain('オーバルは、以前の標準のコース（v7）')
    expect(courseInfo('k1', 'driving-school')).toContain('教習所は、以前の標準のコース（v7）')
    expect(courseInfo('k1', 'suzuka-south')).toBe(VERSION_INFO.k1)
    expect(courseInfo('v5', 'driving-school')).toBe(VERSION_INFO.v5)
  })
  it('印刷PDFの置き場所は、v5・v6が版ごとのフォルダ。v7は、同じコースのv6のPDFを使う（#184）', () => {
    expect(printDir('v5')).toBe('print/v5/')
    expect(printDir('v6')).toBe('print/v6/')
    expect(printDir('v7')).toBe('print/v6/')
    expect(printDir('v8')).toBe('print/v8/') // オーバル・富士・鈴鹿（#339）
    expect(printDir('v4')).toBe('print/')
  })
  it('現在の版には、案内文が無い。旧版には、ある', () => {
    expect(VERSION_INFO.v8).toBe('')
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
