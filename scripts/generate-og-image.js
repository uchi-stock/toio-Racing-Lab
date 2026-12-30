// 共有用の画像（app/og-image.png）を作る（issue #671）。
// 標準: dev-standards の docs/frontend/ogp-sharing-pattern.md
// アプリをビルドして手元で配信し、スマホ幅で2画面を撮って、横に並べた 1200×630（1.91:1）の画像にする。
//   左: プレビュー（index.html。コースと走る車）
//   右: 走行履歴（results.html。タイム表）
// どちらも、ログインなしで内容が出る画面である（学習・シミュレーターは、ログインが要る）。
//
// 使い方（リポジトリのルートで）: node scripts/generate-og-image.js
// 画面が大きく変わったときだけ、作り直して、app/og-image.png をコミットする。
// 前提: frontend/ で npm ci 済みであること。Playwright と Chromium が使えること
// （Chromium の場所が違うときは、環境変数 CHROMIUM_PATH で指定する）。
// 画像はコミットするため、公開のworkflowでは動かさない。
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "..");
const frontendDir = path.join(repoRoot, "frontend");
const distDir = path.join(frontendDir, "dist");
const outputPath = path.join(repoRoot, "app", "og-image.png");

const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 630;
// スマホ幅（css px）。左右の画面は、同じ幅・同じ高さで撮る
const PHONE_WIDTH = 390;
// 画像の中の1枚の大きさ（px）。1200×630 の中に、2枚と余白が収まる
const FRAME_WIDTH = 540;
const FRAME_HEIGHT = 570;
const FRAME_GAP = 40;
const BACKGROUND = "#11141a";
// 左・右に置く画面（上から撮る）
const SCREENS = ["index.html", "results.html"];

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".webmanifest": "application/manifest+json",
};

function loadPlaywright() {
  const { createRequire } = require("node:module");
  for (const base of [path.join(frontendDir, "package.json"), path.join(repoRoot, "package.json")]) {
    for (const name of ["playwright", "@playwright/test"]) {
      try {
        const loaded = createRequire(base)(name);
        if (loaded.chromium) return loaded;
      } catch {
        // 次の候補を試す
      }
    }
  }
  throw new Error("Playwright が見つかりません。frontend/ で npm ci を実行し、Chromium を使える環境で実行してください。");
}

// dist を、手元のHTTPで配信する（file:// だと、相対パスの動きが公開と変わるため）
function serveDist() {
  const server = http.createServer((request, response) => {
    let pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const filePath = path.join(distDir, path.normalize(pathname));
    if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { "Content-Type": CONTENT_TYPES[path.extname(filePath)] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(response);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function main() {
  // 公開と同じ内容で撮るため、まずビルドする
  execFileSync("npx", ["vite", "build"], { cwd: frontendDir, stdio: "inherit" });

  const { chromium } = loadPlaywright();
  const server = await serveDist();
  // 既定のブラウザが無い環境では、CHROMIUM_PATH でChromiumの場所を指定できる
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const scale = FRAME_WIDTH / PHONE_WIDTH;
    const clipHeight = FRAME_HEIGHT / scale;
    const context = await browser.newContext({
      viewport: { width: PHONE_WIDTH, height: 844 },
      deviceScaleFactor: scale,
    });
    const shots = [];
    for (const screen of SCREENS) {
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/${screen}`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1500);
      shots.push(await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: PHONE_WIDTH, height: clipHeight } }));
      await page.close();
    }

    // 2枚を、背景の上に並べて、1200×630 で撮る
    const composePage = await (await browser.newContext({
      viewport: { width: IMAGE_WIDTH, height: IMAGE_HEIGHT },
      deviceScaleFactor: 1,
    })).newPage();
    const frame = (buffer) => `<img src="data:image/png;base64,${buffer.toString("base64")}" width="${FRAME_WIDTH}" height="${FRAME_HEIGHT}">`;
    await composePage.setContent(`<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
      html, body { margin: 0; width: ${IMAGE_WIDTH}px; height: ${IMAGE_HEIGHT}px; overflow: hidden; background: ${BACKGROUND}; }
      body { display: flex; align-items: center; justify-content: center; gap: ${FRAME_GAP}px; }
      img { display: block; border-radius: 22px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5); }
    </style></head><body>${shots.map(frame).join("")}</body></html>`);
    const image = await composePage.screenshot({ type: "png", clip: { x: 0, y: 0, width: IMAGE_WIDTH, height: IMAGE_HEIGHT } });
    fs.writeFileSync(outputPath, image);
    console.log(`app/og-image.png を作りました（${IMAGE_WIDTH}×${IMAGE_HEIGHT}）`);
  } finally {
    await browser.close();
    server.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
