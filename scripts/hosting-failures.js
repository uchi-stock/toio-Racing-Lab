// 公開URLの動作確認（e2e-hosting.js）で、通信の何を失敗に数えるかを決める（#622）。
// M PLUS Rounded 1c は、文字の範囲ごとに、数百の小さなフォントのファイルに分かれて配信される。
// 画面を移動すると、読み込み中のフォントの取得が、ブラウザに中断される（net::ERR_ABORTED）。
// これは、本番の不具合ではない。HTTPの応答（404など）は、responseError で、フォントも含めて失敗に数える。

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

/** HTTPの応答が400以上なら、失敗の内容を返す。それ以外は null。フォントも、除かない */
function responseError(status, url) {
  return status >= 400 ? status + " " + url : null;
}

module.exports = { isAbortedFont, responseError };
