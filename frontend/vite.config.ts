import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import swConfigPlugin from './swConfigPlugin'

// 公開URLの直下（CloudFront）に置く。結果のデータ・印刷PDF・アイコン・まだ移していない画面は、
// ../app（Pythonが結果を書き出す場所）を、そのまま公開ディレクトリとして配る（#51）。
//
// dev-standards の共通設定（shared/ui/createViteConfig.js）と同じ内容を、ここに書いている。
// 共通CIのテストと、配信workflowは、submodule（dev-standards）を取得しないため、そこを読むと設定を読み込めない（#72）。
// 共通設定が変わったら、見直す。
// バージョンは、semantic-release が更新するルートの package.json から読む（#53）。更新日時は、ビルドした時刻
const rootPackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version?: string }

const buildTime = new Date().toISOString()

export default defineConfig({
  plugins: [react(), swConfigPlugin({ version: rootPackage.version ?? '0.0.0', buildId: buildTime.replace(/\D/g, '').slice(0, 14) })],
  base: '/',
  publicDir: '../app',
  resolve: { preserveSymlinks: true },
  define: {
    __APP_VERSION__: JSON.stringify(rootPackage.version ?? '0.0.0'),
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
  // 画面は10（プレビュー・コースとモデルの情報・タイム表・学習結果・手動運転・学習・学習結果のシミュレーター・toio接続・公道・迷路）。画面ごとに入口のHTMLを持つ
  build: {
    sourcemap: true,
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html'), info: resolve(__dirname, 'info.html'), results: resolve(__dirname, 'results.html'), runs: resolve(__dirname, 'runs.html'), play: resolve(__dirname, 'play.html'), train: resolve(__dirname, 'train.html'), simulator: resolve(__dirname, 'simulator.html'), toio: resolve(__dirname, 'toio.html'), urban: resolve(__dirname, 'urban.html'), maze: resolve(__dirname, 'maze.html') },
    },
  },
  test: {
    environment: 'jsdom',
    // CIでだけ、最大2回リトライする。リトライで通ったテストは、隠さず、原因を調べる
    retry: process.env.CI ? 2 : 0,
    setupFiles: './src/setupTests.ts',
    exclude: [...configDefaults.exclude, 'e2e/**'],
    // カバレッジ（#195）。src配下の全ソースを数える（テストの無いファイルも0%として出る。Vitestは、既定では、テストから読み込まれたファイルしか数えない）。
    // 共通CIは、json-summary を読んで、閾値を判定する（ci.yml の coverage_threshold）
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx,js,jsx}'],
      exclude: ['src/**/*.test.{ts,tsx,js,jsx}', 'src/setupTests.ts', 'src/vite-env.d.ts'],
      reporter: ['text', 'json-summary'],
    },
  },
})
