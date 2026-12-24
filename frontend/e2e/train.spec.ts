import { expect, test, type Page } from '@playwright/test'
import { captureScreenshot } from './screenshot'

// 学習の設定（ログイン後の画面）のE2E（#334）。スマホ幅（390px）で、選択肢のℹ️の解説を確かめる。
// ログインが有効なビルド（playwright.config.ts の2つ目の webServer）を使う。公開URL（E2E_BASE_URL）は、もともとログインが有効。
// APIの応答は、全て偽物に差し替える。本物のAPI・学習には、つながない（#25）
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:4174'
// 差し替えた応答を、Service Worker に横取りされないようにする
test.use({ serviceWorkers: 'block' })

const LIMITS = { per_user_daily: 50, used_today: 0, remaining_today: 50 }
const OPTIONS = {
  modes: { quick: 50000, standard: 200000, deep: 1000000 }, max_timesteps: 1000000, budget: 0.1,
  action_modes: ['continuous', 'discrete', 'lookahead', 'lookahead_speed', 'lookahead_speed_residual'],
  reactions: ['none', 'fast', 'human'], hyperparameters: [],
  reward_defaults: { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5 },
  limits: LIMITS,
}

/** 偽のAPIとログイン済みの状態で、学習画面を開く。学習の依頼（POST /trainings）が来たら、記録する */
async function openTrain(page: Page): Promise<string[]> {
  const started: string[] = []
  await page.route(/\/trainings(\/|$)/, async (route) => {
    const req = route.request()
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type' }
    const path = new URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (path.endsWith('/options')) return route.fulfill({ json: OPTIONS, headers: cors })
    if (path.endsWith('/estimate')) return route.fulfill({ json: { estimated_cost: 0.0004, seconds: 49, budget: 0.1, allowed: true }, headers: cors })
    if (req.method() === 'POST') started.push(path)
    return route.fulfill({ json: { trainings: [], limits: LIMITS }, headers: cors })
  })
  await page.addInitScript(() => localStorage.setItem('toio-session', JSON.stringify({ token: 'e2e', expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: 'google:e2e' })))
  await page.goto(`${BASE}/train.html`)
  await page.waitForSelector('#train-form')
  return started
}

/** 枠の中の全ての選択肢について、ℹ️で解説が開き、閉じても選択が変わらないことを確かめる */
async function checkGroup(page: Page, group: string, title: string, count: number) {
  const choices = page.locator(`${group} .choice`)
  await expect(choices, `${title}: 選択肢の数`).toHaveCount(count)
  const selected = () => page.locator(`${group} button.on`).allTextContents()
  const before = await selected()
  expect(before).toHaveLength(1)
  const dialog = page.locator('.sheet[role=dialog]')
  const texts = new Set<string>()
  for (let i = 0; i < count; i += 1) {
    const info = choices.nth(i).locator('.help-btn')
    const box = await info.boundingBox()
    expect(Math.min(box?.width ?? 0, box?.height ?? 0), `${title}: ℹ️は、押しやすい大きさ`).toBeGreaterThanOrEqual(44)
    await info.click()
    await expect(dialog, `${title}: ℹ️で、解説が開く`).toBeVisible()
    await expect(dialog.locator('h2')).toContainText(`${title}: `)
    texts.add((await dialog.locator('dl').textContent()) ?? '')
    if (i % 2 === 0) {
      await dialog.getByRole('button', { name: '閉じる' }).click()
    } else {
      await expect(dialog, '開くと、モーダルへフォーカスが移る（このあと、Escを受け付ける）').toBeFocused()
      await page.keyboard.press('Escape')
    }
    await expect(dialog, `${title}: 閉じるボタン・Escで閉じる`).toBeHidden()
    await expect(info, '閉じたら、ℹ️へフォーカスが戻る').toBeFocused()
    expect(await selected(), `${title}: 解説を開いて閉じても、選択は変わらない`).toEqual(before)
  }
  expect(texts.size, `${title}: 選択肢ごとに、違う解説が出る`).toBe(count)
}

test('学習の設定: 全ての選択肢に、ℹ️の解説がある。開いて閉じても、選択は変わらない（#334）', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const started = await openTrain(page)

  await checkGroup(page, '#modes', '学習の量', 3)
  await checkGroup(page, '#action-modes', '操作のしかた', 5)
  await page.locator('#reaction-panel summary').click()
  await checkGroup(page, '#reactions', '人間らしさ', 3)

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '横に、はみ出さない').toBe(true)
  await captureScreenshot(page, testInfo, 'train-form', '学習の設定（選択肢の横に、ℹ️）')
  await page.locator('#action-modes .choice').nth(3).locator('.help-btn').click()
  await expect(page.locator('.sheet[role=dialog]')).toBeVisible()
  await captureScreenshot(page, testInfo, 'train-help', '学習の設定（ℹ️の解説のモーダル）', { fullPage: false })
  await page.keyboard.press('Escape')

  // 選ぶ動作は、これまでどおり。先読み方式で押せない選択肢も、解説は読める
  await page.locator('[data-action=lookahead]').click()
  await expect(page.locator('[data-action=lookahead]')).toHaveClass('on')
  await expect(page.locator('[data-reaction=human]')).toBeDisabled()
  await page.locator('#reactions .choice').nth(2).locator('.help-btn').click()
  await expect(page.locator('.sheet[role=dialog]')).toContainText('人並み')

  expect(started, '学習は、始まらない').toEqual([])
  expect(errors, 'エラーが無い').toEqual([])
})

test('学習に使うコース: ふつう・難しい・最難の三択。「ふつう」には、4つの絵が並ぶ（#338）', async ({ page }, testInfo) => {
  const started = await openTrain(page)
  const cards = page.locator('#course-cards [role=radio]')
  await expect(cards.locator('b')).toHaveText(['ふつう', '難しい', '最難'])
  const normal = page.locator('[data-course-choice=normal]')
  await expect(normal, '初めは「ふつう」').toHaveAttribute('aria-checked', 'true')
  await expect(normal.locator('svg.course-shape')).toHaveCount(4)
  await expect(page.locator('[data-course-choice=hard] svg.course-shape')).toHaveCount(1)
  await expect(page.locator('[data-course-choice=expert] svg.course-shape')).toHaveCount(1)
  const boxes = await normal.locator('svg.course-shape').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect))
  expect(new Set(boxes.map((b) => Math.round(b.top))).size, '4つの絵は、横に並ぶ').toBe(1)
  expect(Math.min(...boxes.map((b) => b.width)), '絵が、つぶれていない').toBeGreaterThan(50)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '横に、はみ出さない').toBe(true)

  await page.locator('[data-course-choice=expert]').click()
  await expect(page.locator('[data-course-choice=expert]')).toHaveAttribute('aria-checked', 'true')
  await expect(normal).toHaveAttribute('aria-checked', 'false')
  await normal.click()
  await normal.scrollIntoViewIfNeeded()
  await captureScreenshot(page, testInfo, 'train-courses', '学習に使うコース（ふつう・難しい・最難）', { fullPage: false })
  expect(started, '学習は、始まらない').toEqual([])
})
