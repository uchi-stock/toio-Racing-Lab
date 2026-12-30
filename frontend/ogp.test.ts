import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 共有用の情報（OGP）のテスト（#671）。標準: dev-standards の docs/frontend/ogp-sharing-pattern.md
// Facebookは、ページのJavaScriptを動かさないため、HTMLに直接書かれていること、
// og:image が絶対URLで、実ファイルの大きさと宣言が一致することを守る。
const BASE_URL = 'https://d30ikm157go1ne.cloudfront.net/'
const pages = readdirSync('.').filter((name) => name.endsWith('.html')).sort()
const html = (name: string) => readFileSync(name, 'utf-8')
const content = (source: string, property: string) =>
  source.match(new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`))?.[1]

describe('共有用の情報（OGP）', () => {
  it('HTMLのページが、10個ある（増えたら、このテストが、タグの有無を確かめる）', () => {
    expect(pages).toHaveLength(10)
  })

  it.each(pages)('%s に、og・twitterのタグが、すべてある', (name) => {
    const source = html(name)
    for (const property of [
      'description', 'og:type', 'og:site_name', 'og:title', 'og:description', 'og:url',
      'og:image', 'og:image:type', 'og:image:width', 'og:image:height', 'og:image:alt', 'twitter:card',
    ]) {
      expect(content(source, property), `${name} の ${property}`).toBeTruthy()
    }
    expect(content(source, 'twitter:card')).toBe('summary_large_image')
  })

  it.each(pages)('%s の og:url と og:image は、https:// で始まる絶対URLである', (name) => {
    const source = html(name)
    expect(content(source, 'og:url')).toBe(name === 'index.html' ? BASE_URL : `${BASE_URL}${name}`)
    expect(content(source, 'og:image')).toBe(`${BASE_URL}og-image.png`)
  })

  it.each(pages)('%s の og:title は、<title> と同じである', (name) => {
    const source = html(name)
    expect(content(source, 'og:title')).toBe(source.match(/<title>(.*?)<\/title>/)?.[1])
  })

  it('宣言した大きさは、1200×630（1.91:1）で、実ファイルと一致する', () => {
    for (const name of pages) {
      expect(content(html(name), 'og:image:width')).toBe('1200')
      expect(content(html(name), 'og:image:height')).toBe('630')
    }
    // 画像は、publicDir（app/）に置き、公開URLの直下に出る
    const data = readFileSync('../app/og-image.png')
    expect([...data.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(data.readUInt32BE(16)).toBe(1200)
    expect(data.readUInt32BE(20)).toBe(630)
  })

  // 旧URL（GitHub Pages）の案内ページ。画像は、正本の新URLを指す（案内ページだけが配信されるため）
  it.each(['../legacy-notice/index.html', '../legacy-notice/404.html'])('%s にも、同じ共有用の情報がある', (name) => {
    const source = html(name)
    expect(content(source, 'og:image')).toBe(`${BASE_URL}og-image.png`)
    expect(content(source, 'og:image:width')).toBe('1200')
    expect(content(source, 'og:image:height')).toBe('630')
    expect(content(source, 'og:url')).toBe('https://uchi-stock.github.io/toio-Racing-Lab/')
    expect(content(source, 'twitter:card')).toBe('summary_large_image')
  })
})
