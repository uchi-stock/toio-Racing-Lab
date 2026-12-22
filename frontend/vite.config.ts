import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import createViteConfig from '../dev-standards/shared/ui/createViteConfig.js'

// 公開URLの直下（CloudFront）に置く。結果のデータ・印刷PDF・アイコン・まだ移していない画面は、
// ../app（Pythonが結果を書き出す場所）を、そのまま公開ディレクトリとして配る（#51）
export default defineConfig(
  createViteConfig({
    base: '/',
    plugins: [react()],
    vitestExclude: configDefaults.exclude,
    overrides: { publicDir: '../app' },
  }),
)
