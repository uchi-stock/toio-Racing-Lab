import { defineConfig } from '@playwright/test'

// 画面のE2E（#192）。dev-standards の共通設定（shared/e2e/playwright.config.base.js）の要点を、ここに書いている。
// 共通CIは、submodule（dev-standards）を取得しないため、そこを読むと設定を読み込めない（#72）。
//
// 実行の形:
// - CI: 共通CIが、ビルドしてから `npm run test:e2e` を呼ぶ。ここで、ビルド済みの画面（dist）を、vite preview で配る
// - 公開URLに対して実行するときは、E2E_BASE_URL を指定する（webServer は、起動しない）
// 学習・AWSには、つながない（#25）。ログインも、無効のビルド（VITE_GOOGLE_CLIENT_ID なし）で動かす
// ログインが要る画面（学習の設定。#334）だけは、ログインが有効なビルドを、別のポートで配る。APIの宛先は、存在しない場所にし、
// 応答は、テストの中で偽物に差し替える（e2e/train.spec.ts）
const PORT = 4173
const LOGIN_PORT = 4174
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`

export default defineConfig({
  testDir: './e2e',
  // CIでだけ、最大2回リトライする。リトライで通ったテストは、隠さず、原因を調べる
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  // 共通CIは、playwright-report/results.json を読んで、失敗の概要を Job Summary・PRコメントへ出す
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'playwright-report/results.json' }]],
  use: {
    baseURL,
    // 検証端末（iPhone 13）相当の画面。Chromiumで動かす
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    // 手元の環境で、別の場所のChromiumを使うとき（CIでは、指定しない）
    launchOptions: process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {},
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
      { command: `npm run preview -- --port ${PORT} --strictPort`, url: baseURL, reuseExistingServer: !process.env.CI, timeout: 60_000 },
      {
        // --bypass-lock: Viteは、同じプロジェクトの2つ目の preview を止める。ここは、ポートも出力先も別なので、並べて動かしてよい
        command: `npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --port ${LOGIN_PORT} --strictPort --bypass-lock`,
        url: `http://localhost:${LOGIN_PORT}`,
        env: { VITE_GOOGLE_CLIENT_ID: 'e2e', VITE_API_URL: 'https://api.invalid' },
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
    ],
})
