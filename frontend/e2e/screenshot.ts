import fs from 'node:fs'
import path from 'node:path'
import type { Page, TestInfo } from '@playwright/test'

// スクリーンショットの保存先。共通CI（reusable-ci.yml）が、このフォルダのPNGを、専用のブランチ（e2e-screenshots）へ出して、
// Job Summary・PRコメントへ、画像として埋め込む。スマホでは、Playwrightのレポート（zip）を、見られないため。
// dev-standards の shared/e2e/screenshot.js と同じ形のファイルを書く（submodule を取得しないため、ここに持つ）
const DIR = path.resolve(process.cwd(), 'e2e-screenshots')

// fullPage を false にすると、画面の上部（スマホ1画面分）だけを撮る。詳細のカードが並んで、縦に長くなる画面のため
export async function captureScreenshot(page: Page, testInfo: TestInfo, name: string, caption: string, { fullPage = true } = {}) {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    await document.fonts.ready
  })
  const body = await page.screenshot({ fullPage })
  await testInfo.attach(name, { body, contentType: 'image/png' })
  fs.mkdirSync(DIR, { recursive: true })
  fs.writeFileSync(path.join(DIR, `${name}.png`), body)
  fs.writeFileSync(path.join(DIR, `${name}.caption.txt`), caption, 'utf-8')
  fs.writeFileSync(path.join(DIR, `${name}.spec.txt`), path.basename(testInfo.file), 'utf-8')
  fs.writeFileSync(path.join(DIR, `${name}.title.txt`), testInfo.title, 'utf-8')
}
