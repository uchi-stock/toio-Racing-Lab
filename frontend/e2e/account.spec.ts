import { expect, test, type Locator, type Page } from '@playwright/test'
import { captureScreenshot } from './screenshot'

// アカウントのメニュー（ログアウト・ログイン）が、プレビューの盤面より前に出て、押せること（#680）。
// ログインが有効なビルド（playwright.config.ts の2つ目の webServer）を使う。公開URL（E2E_BASE_URL）は、もともとログインが有効。
// Googleの部品とAPIは、偽物に差し替える。本物には、つながない
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:4174'
test.use({ serviceWorkers: 'block' })

const FAKE_GSI = `window.google = { accounts: { id: {
  initialize() {},
  renderButton(el) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Googleでログイン'; el.replaceChildren(b) },
} } }`

async function openPreview(page: Page) {
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_GSI }))
  await page.goto(`${BASE}/`)
  await page.waitForSelector('#courses button')
  await page.waitForSelector('.preview-sticky')
}

/** 要素の四隅の少し内側で、いちばん前にあるのが、その要素（か中身）であること。隠れていると、盤面の要素が返る */
async function expectOnTop(target: Locator, message: string) {
  await expect(target).toBeVisible()
  const onTop = await target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const points = [[r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + 8, r.bottom - 8], [r.right - 8, r.bottom - 8]]
    return points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)))
  })
  expect(onTop, message).toBe(true)
}

test('アカウントのメニュー: ログアウトが、盤面より前に出て、押せる（#680）', async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('toio-session', JSON.stringify({ token: 'e2e', expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: 'google:e2e' })))
  await openPreview(page)
  await page.locator('#account-icon').click()
  await captureScreenshot(page, testInfo, 'account-logout', 'プレビューで、アカウントのメニュー（ログアウト）を開いたところ', { fullPage: false })
  // 短いログアウトのメニューは、見出しの下のリンク（#682）がある今の配置では、盤面に重ならない。
  // 配置が変わっても隠れないことを確かめるため、リンクを外して盤面を近づけ、重なる状態を作る
  await page.addStyleTag({ content: '.app-guide { display: none !important; }' })
  const menuBox = await page.locator('#account-menu').boundingBox()
  const boardBox = await page.locator('.preview-sticky').boundingBox()
  expect((menuBox?.y ?? 0) + (menuBox?.height ?? 0), 'メニューと盤面が、重なっている').toBeGreaterThan(boardBox?.y ?? Infinity)
  await expectOnTop(page.locator('#account-menu'), 'メニューの全体が、盤面に隠れない')
  await page.locator('#logout').click()
  await expect(page.locator('#account-icon')).toHaveAttribute('aria-label', 'ログイン')
})

test('アカウントのメニュー: ログイン前のログインのボタンも、盤面より前に出る（#680）', async ({ page }, testInfo) => {
  await openPreview(page)
  await page.locator('#account-icon').click()
  await expect(page.locator('#account-menu button')).toHaveText('Googleでログイン')
  await expectOnTop(page.locator('#account-menu'), 'メニューの全体が、盤面に隠れない')
  await captureScreenshot(page, testInfo, 'account-login', 'プレビューで、ログインのメニューを開いたところ（Googleのボタンは、E2E用の代わり）', { fullPage: false })
})
