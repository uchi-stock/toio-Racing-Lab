import { test, expect } from '@playwright/test'

// プレビューの再生は、最後まで来たら、約1秒止めて、スタートから繰り返す（#679）
test('プレビュー: 最後まで再生すると、止まらずに、スタートへ戻って繰り返す', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('#courses button') && document.querySelector('#seek'))
  const state = () => page.evaluate(() => {
    const seek = document.querySelector('#seek') as HTMLInputElement
    return { v: Number(seek.value), max: Number(seek.max), label: document.querySelector('#play')?.textContent ?? '' }
  })
  await expect.poll(async () => (await state()).v, { message: '自動で再生が始まる' }).toBeGreaterThan(0)
  await page.locator('#seek').evaluate((el) => { // 再生位置を、最後の少し手前へ（指は使わないので、再生は止まらない）
    const input = el as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    set?.call(input, String(Math.floor(Number(input.max) * 0.98)))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect.poll(async () => { const s = await state(); return s.v >= s.max }, { message: '最後のコマに着く', timeout: 15000 }).toBe(true)
  expect((await state()).label, 'ゴールで止めている間も、再生中の表示のまま').toContain('一時停止')
  await expect.poll(async () => { const s = await state(); return s.v < s.max * 0.5 }, { message: '約1秒後、スタートへ戻って、再生が続く', timeout: 15000 }).toBe(true)
  expect((await state()).label, '戻ったあとも、再生中').toContain('一時停止')
})
