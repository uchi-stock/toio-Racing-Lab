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
  reward_defaults: { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5, racing_line: 0, edge_start: 0.6 },
  limits: LIMITS,
}

/** 偽のAPIとログイン済みの状態で、学習画面を開く。学習の依頼（POST /trainings）が来たら、記録する */
async function openTrain(page: Page, trainings: unknown[] = []): Promise<string[]> {
  const started: string[] = []
  await page.route(/\/trainings(\/|$)/, async (route) => {
    const req = route.request()
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type' }
    const path = new URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (path.endsWith('/options')) return route.fulfill({ json: OPTIONS, headers: cors })
    if (path.endsWith('/estimate')) return route.fulfill({ json: { estimated_cost: 0.0004, seconds: 49, budget: 0.1, allowed: true }, headers: cors })
    if (req.method() === 'POST') started.push(path)
    return route.fulfill({ json: { trainings, limits: LIMITS }, headers: cors })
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

/** 学習の量は、タイトル右側のℹ️1つに解説を統合している（#441）。量ごとのℹ️は無い */
async function checkModes(page: Page) {
  await expect(page.locator('#modes > button'), '学習の量: 選択肢の数').toHaveCount(3)
  await expect(page.locator('#modes .choice, #modes .help-btn'), '学習の量: 量ごとのℹ️は無い').toHaveCount(0)
  const selected = () => page.locator('#modes button.on').allTextContents()
  const before = await selected()
  expect(before).toHaveLength(1)
  const info = page.locator('#modes-label .help-btn')
  await expect(info, '学習の量: ℹ️はタイトル右側に1つだけ').toHaveCount(1)
  const box = await info.boundingBox()
  expect(Math.min(box?.width ?? 0, box?.height ?? 0), '学習の量: ℹ️は、押しやすい大きさ').toBeGreaterThanOrEqual(44)
  const dialog = page.locator('.sheet[role=dialog]')
  await info.click()
  await expect(dialog, '学習の量: ℹ️で、統合した解説が開く').toBeVisible()
  await expect(dialog.locator('h2')).toContainText('学習の量')
  await expect(dialog.locator('dl')).toContainText('クイック')
  await expect(dialog.locator('dl')).toContainText('標準')
  await expect(dialog.locator('dl')).toContainText('じっくり')
  await dialog.getByRole('button', { name: '閉じる' }).click()
  await expect(dialog, '学習の量: 閉じるボタンで閉じる').toBeHidden()
  await expect(info, '閉じたら、ℹ️へフォーカスが戻る').toBeFocused()
  expect(await selected(), '学習の量: 解説を開いて閉じても、選択は変わらない').toEqual(before)
}

test('学習の設定: 全ての選択肢に、ℹ️の解説がある。開いて閉じても、選択は変わらない（#334）', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const started = await openTrain(page)

  await checkModes(page)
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

test('学習の手順: 画面の上は短い1行だけ。ℹ️で説明が開き、閉じるボタン・Escで閉じても、設定は変わらない（#337）', async ({ page }, testInfo) => {
  const started = await openTrain(page)
  await expect(page.getByText('結果が出るまで、数分かかります'), '長い説明は、画面の上に出さない').toHaveCount(0)
  await page.locator('[data-mode=standard]').click()
  await page.locator('[data-course-choice=hard]').click()
  await page.evaluate(() => window.scrollTo(0, 0))
  await captureScreenshot(page, testInfo, 'train-guide-line', '学習画面の上（短い1行とℹ️）', { fullPage: false })

  expect((await page.locator('#train-guide').boundingBox())?.height ?? 0, '見出し・短い1行・ℹ️が、1行に収まる').toBeLessThan(60)
  const info = page.locator('#train-guide .help-btn')
  const box = await info.boundingBox()
  expect(Math.min(box?.width ?? 0, box?.height ?? 0), 'ℹ️は、押しやすい大きさ').toBeGreaterThanOrEqual(44)
  const dialog = page.locator('.sheet[role=dialog]')
  for (const way of ['閉じるボタン', 'Esc']) {
    await info.click()
    await expect(dialog).toContainText('結果が出るまで、数分かかります')
    await expect(dialog, '開くと、モーダルへフォーカスが移る').toBeFocused()
    if (way === 'Esc') {
      await page.keyboard.press('Escape')
    } else {
      await captureScreenshot(page, testInfo, 'train-guide', '学習の手順（ℹ️のモーダル）', { fullPage: false })
      await dialog.getByRole('button', { name: '閉じる' }).click()
    }
    await expect(dialog, `${way}で閉じる`).toBeHidden()
    await expect(page.locator('[data-mode=standard]'), '設定は、変わらない').toHaveClass('on')
    await expect(page.locator('[data-course-choice=hard]'), '設定は、変わらない').toHaveAttribute('aria-checked', 'true')
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '横に、はみ出さない').toBe(true)
  expect(started, '学習は、始まらない').toEqual([])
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

/** 完了した学習（v8の3コースで計測）。設定は、初期値（クイック・選択式・ふつう）から、over で変える */
const doneJob = (id: string, day: number, over: { config?: object; reward?: object; track?: object } = {}) => ({
  training_id: id, status: 'COMPLETED', progress: 1, created_at: `2026-12-${day}T01:00:00Z`, started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0, ...over.config },
  reward_config: over.reward ?? {}, track_set: over.track ?? { difficulty: 'normal' }, parent_model_id: null,
  estimated_cost: 0.0004, actual_cost_estimate: 0.0004, budget: 0.1, error: null,
  evaluation_result: { version: 'v8', has_laps: false, fixed: { completed: 3, courses: 3, total_time: day, lap_times: {}, respawns: {} } },
})

test('似た過去の結果: 近い順に最大3件。全く同じ設定には注意が出るが、始めるボタンは押せる（#335）', async ({ page }, testInfo) => {
  const started = await openTrain(page, [
    doneJob('far', 20, { reward: { speed: 0.6 } }),
    doneJob('near', 21, { reward: { speed: 0.2 } }),
    doneJob('same', 22),
    doneJob('mid', 23, { reward: { speed: 0.4 } }),
    doneJob('hard', 24, { track: { difficulty: 'hard' } }),
  ])
  const items = page.locator('#similar [data-similar]')
  const ids = () => items.evaluateAll((els) => els.map((e) => e.getAttribute('data-similar')))
  await expect(page.locator('#similar-toggle'), '件数だけ出して折りたたむ（#485）').toContainText('3件')
  await expect(items).toHaveCount(0)
  await page.locator('#similar-toggle').click()
  await expect(items).toHaveCount(3)
  expect(await ids(), '近い順').toEqual(['cloud-same', 'cloud-near', 'cloud-mid'])
  await expect(items.first()).toContainText('合計 22.0 秒（完走 3/3）')
  const warning = page.locator('#same-setting')
  await expect(warning).toContainText('同じ設定の学習が、すでにあります（2026-12-22 10:00 (JST)・合計 22.0 秒（完走 3/3））')
  await expect(page.locator('#start'), '注意が出ても、始められる').toBeEnabled()
  await expect(page.locator('#similar-excluded'), '公開している古い結果は、除いた件数が出る').toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '横に、はみ出さない').toBe(true)
  await page.locator('#similar').scrollIntoViewIfNeeded()
  await captureScreenshot(page, testInfo, 'train-similar', '似た過去の結果と、同じ設定の注意', { fullPage: false })

  // 設定を変えると、絞り込み直す
  await page.locator('[data-course-choice=hard]').click()
  await expect(items).toHaveCount(1)
  expect(await ids()).toEqual(['cloud-hard'])
  await page.locator('[data-mode=standard]').click()
  await expect(warning, '量が違えば、同じ設定ではない').toBeHidden()
  await expect(items.first()).toContainText('違い: 学習の量')

  // 引き継ぎと、結果の詳細（遷移せず反映し、取り消せる。#485）
  await items.first().getByRole('button', { name: 'この設定を使う' }).click()
  const notice = page.locator('#imported')
  await expect(notice).toContainText('の設定を入れました')
  await expect(page.locator('#imported-diffs'), '差分はモーダルを開かなくても分かる').toContainText('コース: 難しい')
  await expect(page.locator('#imported-undo')).toBeVisible()
  await expect(page.locator('#imported-reset')).toBeVisible()
  await expect(notice, '長い説明は、画面の上に出さない（#337）').not.toContainText('自動では始まりません')
  await expect(page.locator('.sheet[role=dialog]'), 'モーダルは、自動では開かない').toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '横に、はみ出さない').toBe(true)
  await notice.locator('.help-btn').click()
  await expect(page.locator('.sheet[role=dialog]')).toContainText('自動では始まりません')
  await captureScreenshot(page, testInfo, 'train-imported', '引き継いだ設定の説明（ℹ️のモーダル）', { fullPage: false })
  await page.locator('.sheet[role=dialog]').getByRole('button', { name: '閉じる' }).click()
  await expect(notice, '案内の行は、閉じたあとも残る').toContainText('の設定を入れました')
  await expect(page.locator('[data-course-choice=hard]')).toHaveAttribute('aria-checked', 'true')
  await items.first().getByRole('link', { name: 'この結果を見る' }).click()
  await expect(page.locator('.sheet[role=dialog]')).toContainText('自分の学習')
  expect(started, '学習は、始まらない').toEqual([])
})
