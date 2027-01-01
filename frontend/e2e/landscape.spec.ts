import { test, expect, type Page } from '@playwright/test'
import { captureScreenshot } from './screenshot'

// 横向き（スマホ）では、プレビューの盤面が画面全体に広がる（#664）。縦向きに戻すと、元の並びに戻る。
const LANDSCAPE = { width: 844, height: 390 }
const PORTRAIT = { width: 390, height: 844 }

const rectOf = (page: Page, selector: string) => page.locator(selector).first().boundingBox()

async function openPreview(page: Page) {
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('#courses button') && document.querySelectorAll('#model button').length > 0)
  await page.waitForLoadState('networkidle')
}

test('横向き: 盤面が画面全体に広がり、ほかは隠れ、最小の操作だけが残る。縦向きに戻すと、元の並びに戻る', async ({ page }, testInfo) => {
  await openPreview(page)
  const portraitTabs = await rectOf(page, 'nav.tabs')
  expect(portraitTabs, '縦向き: 下のタブが見える').not.toBeNull()

  await page.setViewportSize(LANDSCAPE)
  await expect(page.locator('nav.tabs')).toBeHidden()
  await expect(page.locator('.app-head')).toBeHidden()
  await expect(page.locator('#model')).toBeHidden()
  const stage = await rectOf(page, '.preview-sticky')
  expect(stage, '盤面の枠が、画面全体').toEqual({ x: 0, y: 0, width: LANDSCAPE.width, height: LANDSCAPE.height })
  const canvas = await rectOf(page, '#cv')
  expect(canvas?.height ?? 0, 'キャンバスが、画面の高さいっぱい').toBeGreaterThanOrEqual(LANDSCAPE.height - 1)
  expect((canvas?.x ?? -1) >= 0 && (canvas?.x ?? 0) + (canvas?.width ?? 0) <= LANDSCAPE.width, '画面からはみ出さない').toBe(true)
  await expect.poll(() => page.locator('#cv').evaluate((el) => {
    const cv = el as HTMLCanvasElement
    return Math.abs(cv.width - Math.round(cv.clientWidth * (window.devicePixelRatio || 1))) <= 1
  }), { message: '向きを変えたあと、キャンバスの描画の寸法が、表示の大きさに合う' }).toBe(true)
  await captureScreenshot(page, testInfo, 'landscape', 'プレビュー（横向き。盤面が全画面・最小の操作を隅に重ねる）', { fullPage: false })

  await page.setViewportSize(PORTRAIT)
  await expect(page.locator('nav.tabs')).toBeVisible()
  await expect(page.locator('#model')).toBeVisible()
  const back = await rectOf(page, '.preview-sticky')
  expect(back?.width ?? 0, '縦向きに戻ると、盤面は、画面全体ではない').toBeLessThan(PORTRAIT.width)
})

test('横向き: 残した操作（再生・一時停止、コースの切り替え）が、押せる', async ({ page }) => {
  await openPreview(page)
  await page.setViewportSize(LANDSCAPE)
  const play = page.locator('#play')
  await expect(play).toBeVisible()
  expect((await play.boundingBox())?.height ?? 0, '押せる高さ').toBeGreaterThanOrEqual(43.5)
  await expect(page.locator('[data-rate]').first()).toBeHidden()
  await play.click()
  await expect(play, '押すと、再生・一時停止が切り替わる').toContainText(/再生|もう一度/)
  await play.click()
  await expect(play).toContainText('一時停止')
  const others = page.locator('#courses button:not(.on)')
  const box = await others.first().boundingBox()
  expect(box?.height ?? 0, 'コースのボタンも、押せる高さ').toBeGreaterThanOrEqual(43.5)
  const target = (await others.first().getAttribute('data-id')) ?? ''
  await others.first().click()
  await expect(page.locator(`#courses button[data-id="${target}"]`), '押したコースに切り替わる').toHaveClass(/on/)
  await expect.poll(() => new URL(page.url()).searchParams.get('course'), { message: 'アドレスにも反映' }).toBe(target)
})

test('縦向きの表示は、変わらない（盤面は上部に固定。画面全体にならない）', async ({ page }) => {
  await openPreview(page)
  await expect(page.locator('nav.tabs')).toBeVisible()
  const stage = await rectOf(page, '.preview-sticky')
  expect(stage?.width ?? 0).toBeLessThan(PORTRAIT.width)
  expect(stage?.height ?? 0).toBeLessThan(PORTRAIT.height / 2)
})
