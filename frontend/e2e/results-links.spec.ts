import { test, expect } from '@playwright/test'
import { captureScreenshot } from './screenshot'

// 走行履歴の現在の表（v9・k2。#632・#626）。列は5コースで、オーバルは無い。合計は、表の数字の足し算。
// どのセルを押しても、そのセルのコースの走行が、そのモデルで出る（全リンクをたどる）。
const COURSES = [
  ['fuji', '富士'], ['suzuka-circuit', '鈴鹿サーキット'], ['suzuka-south', '鈴鹿南'], ['tsukuba-circuit', '筑波'], ['mobility-resort-motegi', 'もてぎ'],
]

test('走行履歴: 5コースの合計が表の数字と一致し、全てのセルから、そのコースの走行が再生される', async ({ page }, testInfo) => {
  test.setTimeout(600_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/results.html?v=k2')
  await page.waitForSelector('#table tr[data-run-row]')
  while (await page.locator('#show-more').count()) await page.locator('#show-more').click()
  const heads = await page.locator('#table th button[data-sort-col]').evaluateAll((els) => els.map((e) => e.getAttribute('data-sort-col')))
  expect(heads).toEqual(['name', ...COURSES.map(([id]) => id), 'total', 'created'])
  await captureScreenshot(page, testInfo, 'results-v9-five', '走行履歴（5コースの合計）', { fullPage: false })

  const rows = await page.locator('#table tr[data-run-row]').evaluateAll((els) => els.map((row) => ({
    id: row.getAttribute('data-run-row') ?? '',
    total: row.querySelector('td.sum')?.firstChild?.textContent ?? '',
    cells: [...row.querySelectorAll('td a.time')].map((a) => ({ text: a.textContent ?? '', href: a.getAttribute('href') ?? '' })),
  })))
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) {
    expect(row.cells, `${row.id} は、全セルが押せる`).toHaveLength(COURSES.length)
    const times = row.cells.map((c) => Number(c.text)).filter((t) => !Number.isNaN(t))
    if (times.length) expect(row.total, `${row.id} の合計`).toBe(times.reduce((a, b) => a + b, 0).toFixed(2))
  }

  for (const row of rows) {
    for (const [i, cell] of row.cells.entries()) {
      const [courseId, label] = COURSES[i]
      await page.goto(`/${cell.href.replace('./', '')}`)
      await expect(page.locator('#courses button.on'), `${row.id}×${courseId}`).toHaveAttribute('data-id', courseId)
      const measured = !Number.isNaN(Number(cell.text))
      await expect(page.locator('#sub'), `${row.id}×${courseId}`).toContainText(label)
      await expect(page.locator('#sub'), `${row.id}×${courseId}`).toContainText(measured ? `${cell.text} 秒` : cell.text.replace('未完走', '未完走（'))
      await expect(page.locator('#course-notice')).toHaveCount(0)
      expect(new URL(page.url()).searchParams.get('model'), 'モデルが同じ').toBe(row.id)
      await page.waitForLoadState('networkidle')
    }
  }
  expect(errors).toEqual([])
})
