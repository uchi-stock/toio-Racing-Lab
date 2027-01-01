import { test, expect, type Page } from '@playwright/test'

// 他のアプリの紹介（#669）。全画面の一番下に、ハブの「遊び・ゲーム」の一覧へのリンクが出る。
const SCREENS = ['/', '/train.html', '/results.html', '/play.html', '/urban.html', '/maze.html']

/** 一番下までスクロールして、リンクと下のタブの位置を測る */
async function measureAtBottom(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY + window.innerHeight) >= document.body.scrollHeight - 1)).toBe(true)
  const link = await page.locator('.other-apps a').boundingBox()
  const tabs = await page.locator('nav.tabs').boundingBox()
  return { link, tabs, width: page.viewportSize()?.width ?? 0 }
}

for (const path of SCREENS) {
  test(`他のアプリの紹介: ${path} の一番下に、遊び・ゲームの一覧へのリンクがある`, async ({ page }, testInfo) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const link = page.locator('.other-apps a')
    await expect(link).toHaveText('遊び・ゲームのアプリ一覧を見る →')
    await expect(link).toHaveAttribute('href', 'https://bamiyanapp.github.io/dev-standards/#play')
    const { link: box, tabs, width } = await measureAtBottom(page)
    expect(box?.height ?? 0, '押せる高さ').toBeGreaterThanOrEqual(43.5)
    expect((box?.x ?? 0) + (box?.width ?? 0), '画面の幅に収まる').toBeLessThanOrEqual(width)
    expect((box?.y ?? 0) + (box?.height ?? 0), '下のタブに隠れない').toBeLessThanOrEqual(tabs?.y ?? 0)
    if (path === '/') await page.screenshot({ path: testInfo.outputPath('other-apps.png') })
  })
}
