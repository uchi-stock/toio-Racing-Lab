import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 「はじめての方へ」（docs/getting-started.md。#670）の画面（タブ）の名前を、Shell.tsx の TABS と一致させる。
// 画面の名前が変わったら、文書も直す（ずれたら、このテストが失敗する）。
const shell = readFileSync('src/Shell.tsx', 'utf-8')
const doc = readFileSync('../docs/getting-started.md', 'utf-8')
const readme = readFileSync('../README.md', 'utf-8')

const tabLabels = [...shell.matchAll(/\{ id: '[a-z]+', href: '[^']+', label: '([^']+)' \}/g)].map((m) => m[1])

// 「画面（タブ）」の表の、1列目の名前
const tabSection = doc.split('| 画面（タブ） |')[1]?.split('\n\n')[0] ?? ''
const docTabNames = [...tabSection.matchAll(/^\| ([^|\n]+?) \|/gm)].map((m) => m[1]).filter((name) => name !== '---')

describe('はじめての方へ（docs/getting-started.md）', () => {
  it('Shell.tsx のタブを、読み取れている（テスト自身の確認）', () => {
    expect(tabLabels.length).toBeGreaterThanOrEqual(6)
  })

  it('画面（タブ）の表の名前が、TABS の label と、同じ並びで一致する', () => {
    expect(docTabNames).toEqual(tabLabels)
  })

  it('5つの内容が、見出しとして、そろっている', () => {
    for (const heading of ['## 1. toio とは何か', '## 2. このアプリで何ができるか', '## 3. 最初の一歩', '## 4. 実機のtoioがあると', '## 5. 用語']) {
      expect(doc, heading).toContain(heading)
    }
  })

  it('アプリの見出しの下のリンク（Shell.tsx。#682）の行き先の文書が、実在する', () => {
    const path = shell.match(/https:\/\/github\.com\/uchi-stock\/toio-Racing-Lab\/blob\/main\/([^'"]+)/)?.[1]
    expect(path, 'Shell.tsx に、文書へのリンクがある').toBeDefined()
    expect(existsSync(`../${path}`), path).toBe(true)
  })

  it('README の先頭近く（「なぜ作るのか」の前）と、ドキュメント一覧の表から、リンクされている', () => {
    const link = 'docs/getting-started.md'
    expect(readme.indexOf(link)).toBeGreaterThan(-1)
    expect(readme.indexOf(link)).toBeLessThan(readme.indexOf('## なぜ作るのか'))
    expect(readme.split(link).length - 1).toBeGreaterThanOrEqual(2)
  })
})
