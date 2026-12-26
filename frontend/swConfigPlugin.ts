import type { Plugin } from 'vite'

// 標準の Service Worker（app/sw.js。dev-standards の shared/pwa/sw.js のコピー）が読む設定を、ビルドで作る（#52）。
// cacheVersion は、公開のたびに変わる値にする。変わると、新しい Service Worker が、前の保存（結果データを含む）を
// 確実に捨てる。そのため、古い結果が残らない。

export interface SwConfigOptions {
  version: string // バージョン（semantic-release が更新する package.json の version）
  buildId: string // ビルドごとに変わる値（ビルドした時刻）
}

export function buildSwConfig({ version, buildId }: SwConfigOptions): string {
  const config = {
    cacheVersion: `${version}-${buildId}`,
    // インストール時に、先読みして保存する画面（オフラインでも、一度開いた画面と結果の再生を動かすため）
    precacheUrls: ['./', 'info.html', 'results.html', 'runs.html', 'play.html', 'train.html', 'toio.html', 'urban.html'],
    apiHostnames: [] as string[],
    // 印刷用のPDFは、大きく、都度開くため、保存しない（以前の Service Worker と同じ）。
    // 結果データも保存しない。保存すると、配信直後の表示で古い結果が先に返り、
    // 計測済みになった後も「未計測」が残ったり、走行を再生できなかったりする（#471）
    noCacheSameOriginPrefixes: ['/print/', '/results/'],
    noCacheApiPathPrefixes: [] as string[],
    // 画面（HTML）は、常に最新を取る。取れないとき（圏外）だけ、保存したものを使う
    navigationStrategy: 'network-first',
  }
  return `// ビルドで作った設定（frontend/swConfigPlugin.ts）。手で書かない\nself.SW_CONFIG = ${JSON.stringify(config, null, 2)};\n`
}

export default function swConfigPlugin(options: SwConfigOptions): Plugin {
  return {
    name: 'toio-sw-config',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sw-config.js', source: buildSwConfig(options) })
    },
  }
}
