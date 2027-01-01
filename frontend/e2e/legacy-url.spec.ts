import { test, expect } from '@playwright/test'

// 古いアドレスの移し替え（#631）。アーカイブの画面（?v=k2）は、オーバルと教習所だけになった。
// 鈴鹿南などを指す古いアドレス（ブックマーク・共有したリンク）は、トップ（?v=v9）の同じコース・同じモデルへ移る。
test('古いアドレス（?v=k2&course=suzuka-south）は、トップの同じコース・同じモデルへ移る', async ({ page }) => {
  await page.goto('/?v=k2&course=suzuka-south&model=pure-pursuit')
  await page.waitForURL(/v=v9/)
  const q = new URL(page.url()).searchParams
  expect([q.get('v'), q.get('course'), q.get('model')]).toEqual(['v9', 'suzuka-south', 'pure-pursuit'])
  await page.waitForFunction(() => document.querySelector('#courses button.on'))
  expect(await page.locator('#courses button.on').textContent(), '選んだコースが、鈴鹿南コース').toContain('鈴鹿南')
  expect(await page.locator('body').textContent(), '別のコースへ置き換えた、という案内が出ない').not.toContain('置き換え')
})

test('手動運転の古いアドレスも、トップの同じコースへ移る。オーバル・教習所は、アーカイブのまま', async ({ page }) => {
  await page.goto('/play.html?v=k2&course=suzuka-circuit')
  await page.waitForURL(/v=v9/)
  expect(new URL(page.url()).searchParams.get('course')).toBe('suzuka-circuit')
  await page.goto('/?v=k2&course=oval')
  await page.waitForFunction(() => document.querySelector('#courses button.on'))
  expect(new URL(page.url()).searchParams.get('v'), 'オーバルは、アーカイブのまま').toBe('k2')
})

// 情報の画面の ?v=k2 は、古いアドレスではない。鈴鹿南・筑波・もてぎの走行データと印刷用PDF（コース集）の置き場で、
// 画面の「コースとモデルの情報」のリンクが、この形を作る（sourceVersion）。移さない
test('情報の画面の ?v=k2&course=tsukuba-circuit は、移さない（コース集の印刷用PDFを出す）', async ({ page }) => {
  await page.goto('/info.html?v=k2&course=tsukuba-circuit')
  await page.waitForFunction(() => document.querySelector('#info')?.textContent?.includes('登録日時'))
  expect(new URL(page.url()).searchParams.get('v')).toBe('k2')
  await expect(page.locator("#info a[href='print/collection/tsukuba-circuit-a3.pdf']")).toHaveCount(1)
})
