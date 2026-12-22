import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

// 公開URLの直下（CloudFront）に置く。結果のデータ・印刷PDF・アイコン・まだ移していない画面は、
// ../app（Pythonが結果を書き出す場所）を、そのまま公開ディレクトリとして配る（#51）。
//
// dev-standards の共通設定（shared/ui/createViteConfig.js）と同じ内容を、ここに書いている。
// 共通CIのテストと、配信workflowは、submodule（dev-standards）を取得しないため、そこを読むと設定を読み込めない（#72）。
// 共通設定が変わったら、見直す。
export default defineConfig({
  plugins: [react()],
  base: '/',
  publicDir: '../app',
  resolve: { preserveSymlinks: true },
  build: { sourcemap: true },
  test: {
    environment: 'jsdom',
    // CIでだけ、最大2回リトライする。リトライで通ったテストは、隠さず、原因を調べる
    retry: process.env.CI ? 2 : 0,
    setupFiles: './src/setupTests.ts',
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
