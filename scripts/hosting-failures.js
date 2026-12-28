// 公開URLの動作確認（e2e-hosting.js）で、「取得失敗」に数えない通信を決める（#622）。
// M PLUS Rounded 1c は、文字の範囲ごとに、数百の小さなフォントのファイルに分かれて配信される。
// 画面を移動すると、読み込み中のフォントの取得が、ブラウザに中断される（net::ERR_ABORTED）。
// これは、本番の不具合ではない。HTTPの応答（404など）は、response で別に数えるので、ここでは扱わない。

const ABORTED = "net::ERR_ABORTED";
const FONT_PATH = /^\/assets\/[^/]+\.woff2$/;

/** 中断されたフォント（/assets/*.woff2）の取得なら、真。それ以外の取得失敗は、偽（失敗として数える） */
function isAbortedFont(url, errorText) {
  if (errorText !== ABORTED) return false;
  try {
    return FONT_PATH.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

module.exports = { isAbortedFont };
