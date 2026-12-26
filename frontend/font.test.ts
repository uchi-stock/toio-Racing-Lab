import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// フォントは、かるたと同じ丸みのある「M PLUS Rounded 1c」（#498）。
// 全画面の入口が styles.css を読むため、ここで読み込みと指定を固定する
const styles = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8')

describe('フォント', () => {
  it('通常と太字を読み込む', () => {
    expect(styles).toContain('@import "@fontsource/m-plus-rounded-1c/400.css";')
    expect(styles).toContain('@import "@fontsource/m-plus-rounded-1c/700.css";')
  })

  it('本文に丸みのあるフォントを指定する', () => {
    expect(styles).toContain('font-family: "M PLUS Rounded 1c"')
  })
})
