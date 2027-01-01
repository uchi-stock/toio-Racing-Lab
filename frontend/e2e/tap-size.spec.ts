import { test, expect } from '@playwright/test'

// 押せる要素の高さ（#625）。#495で主要な要素を44px以上にそろえたが、公道の再生位置のバーと、情報画面の文中のリンクが残っていた。
// ログイン前に見える画面を、スマホ幅（390px）で開き、見えている押せる要素の高さが、44px未満のものが無いことを確かめる。
// 幅は、測らない（走行履歴の表のタイムは、コースの数だけ列が狭くなる。高さは44px）
const TAP_PAGES = ['/', '/info.html', '/maze.html', '/play.html', '/results.html', '/toio.html', '/urban.html', '/train.html']

test('どの画面も、押せる要素の高さは44px以上（#625）', async ({ page }) => {
  for (const path of TAP_PAGES) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true })) // 折りたたみの中のリンクも測る
    const small = await page.evaluate(() => {
      const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab]'
      return [...document.querySelectorAll(sel)].flatMap((el) => {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') return []
        if (el.closest('[hidden], [aria-hidden=true]')) return []
        if (r.height >= 43.5) return []
        const name = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)
        return [`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} 高さ${Math.round(r.height)}px 「${name}」`]
      })
    })
    expect(small, `${path}: 高さが44px未満の押せる要素が無い`).toEqual([])
  }
})

test('公道・十字路の再生位置のバーは、プレビューと同じ作り（高さ44px以上）（#625）', async ({ page }) => {
  await page.goto('/urban.html')
  await page.waitForLoadState('networkidle')
  for (const id of ['#urban-seek', '#cross-seek']) {
    const box = await page.locator(id).boundingBox()
    expect(box?.height ?? 0, `${id}の高さ`).toBeGreaterThanOrEqual(44)
    expect(box?.width ?? 0, `${id}の幅は、画面いっぱい`).toBeGreaterThan(300)
  }
})
