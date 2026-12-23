import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import sonarjs from 'eslint-plugin-sonarjs'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'

// lint（#210）。dev-standards の規約（docs/code-quality-conventions.md）と、共有ルール（shared/config/eslint.shared-rules.js）の要点を、ここに書いている。
// 共通CIは、submodule（dev-standards）を取得しないため、そこを読むと設定を読み込めない（#72）。
// 重要度は、段階的に上げる: まず warn で件数を数え、--max-warnings で「増えない」ことを守り、減らしながら error へ上げる
const LEVEL = 'warn'

// 導入の初めは、全てのルールを warn にする。プラグインの推奨設定は error で出るため、ここで warn に揃える。
// 件数は、package.json の lint の --max-warnings で、増えないように守る。減らしながら、error へ上げる
const toWarn = (configs) =>
  configs.map((c) => {
    if (!c.rules) return c
    const rules = Object.fromEntries(
      Object.entries(c.rules).map(([k, v]) => {
        const sev = Array.isArray(v) ? v[0] : v
        const isError = sev === 'error' || sev === 2
        if (!isError) return [k, v]
        return [k, Array.isArray(v) ? ['warn', ...v.slice(1)] : 'warn']
      }),
    )
    return { ...c, rules }
  })

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'playwright-report', 'test-results', 'e2e-screenshots'] },
  ...toWarn([js.configs.recommended, ...tseslint.configs.recommended, sonarjs.configs.recommended, jsxA11y.flatConfigs.recommended]),
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...Object.fromEntries(Object.entries(reactHooks.configs.recommended.rules).map(([k, v]) => [k, v === 'error' ? 'warn' : v])),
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
  // 0件にできたルールは、error に上げる（#213）。新しく違反を足すと、すぐ落ちる
  {
    rules: {
      'sonarjs/prefer-specific-assertions': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      'sonarjs/no-nested-conditional': 'error',
      'sonarjs/no-nested-template-literals': 'error',
      'jsx-a11y/label-has-associated-control': 'error',
      'sonarjs/no-fixed-wait-in-tests': 'error',
      'sonarjs/no-unenclosed-multiline-block': 'error',
      'sonarjs/super-linear-regex': 'error',
      'sonarjs/no-nested-assignment': 'error',
      'sonarjs/no-floating-point-equality': 'error',
      'sonarjs/publicly-writable-directories': 'error',
      'sonarjs/code-eval': 'error',
      'no-restricted-globals': 'error',
      'react-hooks/refs': 'error',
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
