// ビルド時に埋め込む値（vite.config.ts の define）。バージョンは、semantic-release が更新するルートの package.json から読む。
declare const __APP_VERSION__: string
declare const __BUILD_TIME__: string

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'
export const BUILD_TIME: string = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : ''

// 検証用: error のルール（any）を破る
export const unusedForLintCheck = (a: any) => a
