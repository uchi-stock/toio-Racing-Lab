import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import sonarjs from 'eslint-plugin-sonarjs'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'

// lint（#210）。dev-standards の規約（docs/code-quality-conventions.md）と、共有ルール（shared/config/eslint.shared-rules.js）の要点を、ここに書いている。
// 共通CIは、submodule（dev-standards）を取得しないため、そこを読むと設定を読み込めない（#72）。
// 重要度は、全て error（警告を0件にした。#213）。新しく違反を足すと、CIの lint が落ちる
const LEVEL = 'error'

export default tseslint.config(
  { ignores: ['dist', 'dist-e2e', 'coverage', 'playwright-report', 'test-results', 'e2e-screenshots'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  sonarjs.configs.recommended,
  jsxA11y.flatConfigs.recommended,
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // 規約の必須ルール: complexity・max-lines・no-unused-vars・sonarjs/*
      complexity: [LEVEL, 15],
      'max-lines': [LEVEL, { max: 400, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': [LEVEL, { max: 80, skipBlankLines: true, skipComments: true }],
      '@typescript-eslint/no-unused-vars': LEVEL,
      'no-alert': LEVEL,
      // APIの呼び出しは、api層の関数に集約する
      'no-restricted-globals': [LEVEL, { name: 'fetch', message: 'APIは、api層の関数経由で呼び出してください' }],
    },
  },
  // テストの describe / it は、関数が長くなるのが自然なので、行数の上限は、テストでは見ない（複雑度などは、そのまま見る）
  {
    files: ['**/*.test.{ts,tsx,js,jsx}', 'e2e/**'],
    rules: { 'max-lines-per-function': 'off' },
  },
  // fetch を直接呼んでよい場所: API呼び出しを集約する層（lib/）、dev-standards由来のコピー（pwa/）、テスト（モックのため）。
  // それ以外の画面・hookは、この層の関数を使う（dev-standards の共有ルール no-restricted-globals と同じ方針）
  {
    files: ['src/lib/auth.ts', 'src/lib/data.ts', 'src/lib/training.ts', 'src/pwa/**', '**/*.test.{ts,tsx,js,jsx}', 'e2e/**'],
    rules: { 'no-restricted-globals': 'off' },
  },
  // テスト・設定・E2Eは、Node・テストの書き方を許す
  { files: ['**/*.test.{ts,tsx,js,jsx}', 'e2e/**', '*.config.{ts,js}', 'swConfigPlugin.ts'], languageOptions: { globals: { ...globals.node } } },
)
