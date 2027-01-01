// 公開URLで、3画面が動くことを確かめる（#50）。使い方: node scripts/e2e-hosting.js <URL>
// 画面の中身を変えない移行（#51 など）の、「今と同じに動く」確認にも使う。
const { chromium } = require("playwright");
const { isAbortedFont, responseError } = require("./hosting-failures");

const base = (process.argv[2] || "").replace(/\/$/, "");
if (!base) { console.error("URLを指定してください"); process.exit(2); }

const fails = [];
const ok = (cond, msg) => { console.log((cond ? "OK   " : "NG   ") + msg); if (!cond) fails.push(msg); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pg = await ctx.newPage();
  const errs = [];
  // 画面を移動する前に、読み込み中の通信が終わるのを待つ（#622）。読み込み中に移ると、フォントやデータの取得が、ブラウザに中断され、取得失敗に数えられる。
  // 通信が止まらない画面でも、待ちすぎないよう、5秒で打ち切る
  const go = async (url) => { await pg.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); await pg.goto(url); };
  pg.on("pageerror", (e) => errs.push(e.message));
  pg.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  // Googleのログインの部品（gsi/以下。ボタンの読み込み・描画時間のログ送信など）は、画面を移動・再読み込みすると、通信の途中で打ち切られる（#316）。この確認が自分で再読み込みするための打ち切りなので、取得失敗には数えない。
  // 403などの応答（許可されていないURLなど）と、コンソールのエラーは、今までどおり失敗として数える
  // csp.withgoogle.com も、同じ部品（ボタンのiframe）が、自分で出す通信で、同じ理由で打ち切られる（#424）。許すのは、取得失敗だけ
  const GOOGLE_SIGNIN_PARTS = ["https://accounts.google.com/gsi/", "https://csp.withgoogle.com/"];
  // 画面の移動で中断されたフォントの取得は、数えない（#622）。404などのHTTPエラーは、下の response で、フォントも含めて数える
  pg.on("requestfailed", (r) => { if (!GOOGLE_SIGNIN_PARTS.some((part) => r.url().startsWith(part)) && !isAbortedFont(r.url(), r.failure()?.errorText)) errs.push("取得失敗 " + r.url().split("?")[0]); }); // 問い合わせの値（?以降）は、ログに出さない
  pg.on("response", (r) => { const err = responseError(r.status(), r.url()); if (err) errs.push(err); });

  // 0) 現在の版（v8。A3。#339）: アドレスに版が無いときは、現在の版（v9）の5コース（富士・鈴鹿サーキット・鈴鹿南コース・筑波サーキット・もてぎ）が出る。オーバルはアーカイブへ移した（#452）。情報の画面に、A3の入稿用PDFのリンクがある
  await go(`${base}/?course=suzuka-circuit`);
  await pg.waitForFunction(() => document.querySelector("#courses button") && document.querySelectorAll("#model button").length > 1, null, { timeout: 20000 });
  const courseIds = await pg.locator("#courses button").evaluateAll((els) => els.map((e) => e.getAttribute("data-id")).join(","));
  ok(courseIds === "fuji,suzuka-circuit,suzuka-south,tsukuba-circuit,mobility-resort-motegi", "現在の版（v9）: 富士・鈴鹿サーキット・鈴鹿南コース・筑波サーキット・もてぎが並ぶ（" + courseIds + "）");
  // 走行のデータ（laps）の読み込みが終わってから、次の画面へ移る（読み込み中に移ると、通信が打ち切られて、取得失敗になる）
  await pg.waitForFunction(() => !/読み込み中/.test(document.querySelector("#sub")?.textContent ?? "読み込み中"), null, { timeout: 20000 });
  ok((await pg.locator("#courses + #collection-link").getAttribute("href")) === "?v=k2" && /アーカイブ/.test(await pg.textContent("#collection-link")), "現在の版（v8）: コース選択の下に、アーカイブへのリンクがある（#333）");
  ok(/鈴鹿サーキット: \d+\.\d\d 秒/.test((await pg.textContent("#sub")) ?? ""), "現在の版（v8）: 鈴鹿サーキットの走りが読める");
  await go(`${base}/info.html?v=v8&course=suzuka-circuit&model=pure-pursuit`);
  await pg.waitForSelector('#info a[href="print/v8/suzuka-circuit-a3.pdf"]', { timeout: 20000 }).then(() => ok(true, "現在の版（v8）: A3の入稿用PDFのリンクがある"), () => ok(false, "現在の版（v8）: A3の入稿用PDFのリンクがある"));
  ok((await pg.locator('#info a[href$="-a4.pdf"]').count()) === 0, "現在の版（v8）: A4用のリンクは無い");

  for (const id of ["oval", "fuji", "suzuka-circuit"]) {
    const pdf = await pg.request.get(`${base}/print/v8/${id}-a3.pdf`);
    ok(pdf.ok(), `現在の版（v8）: A3の入稿用PDF（${id}）を取得できる（${pdf.status()}）`);
  }
  // 開発用マット用PDF（#509）: 現在の版（v9。PDFの置き場所はv8と同じコース形のためprint/v8/）の情報画面にリンクがあり、現在の版とコース集（k2）のファイルを取得できる
  await go(`${base}/info.html?v=v9&course=suzuka-circuit&model=pure-pursuit`);
  await pg.waitForSelector('#info a[href="print/v8/suzuka-circuit-a3-devmat.pdf"]', { timeout: 20000 }).then(() => ok(true, "現在の版（v9）: 開発用マット用PDFのリンクがある（#509）"), () => ok(false, "現在の版（v9）: 開発用マット用PDFのリンクがある（#509）"));
  for (const p of ["print/v8/oval-a3-devmat.pdf", "print/v8/fuji-a3-devmat.pdf", "print/v8/suzuka-circuit-a3-devmat.pdf", "print/collection/suzuka-south-a3-devmat.pdf", "print/collection/suzuka-circuit-a3-devmat.pdf", "print/collection/tsukuba-circuit-a3-devmat.pdf", "print/collection/mobility-resort-motegi-a3-devmat.pdf"]) {
    const pdf = await pg.request.get(`${base}/${p}`);
    ok(pdf.ok(), `開発用マット用PDFを取得できる（${p}・${pdf.status()}）`);
  }

  // 0a) 1つ前の版（v7。教習所を含む3コース。#339）: アドレスで開け、教習所を再生できる
  await go(`${base}/?v=v7&course=driving-school`);
  await pg.waitForFunction(() => /教習所: \d/.test(document.querySelector("#sub")?.textContent ?? ""), null, { timeout: 20000 }).then(() => ok(true, "1つ前の版（v7）: 教習所を再生できる"), () => ok(false, "1つ前の版（v7）: 教習所を再生できる"));

  // 0b) アーカイブ（?v=k2。#63・#333・#688）: オーバルと教習所だけを選べる。固定コースとの行き来のリンクがある。コース集のコースは、メインで再生する。情報の画面に、印刷用PDF（A3）のリンクがある
  const waitLoaded = () => pg.waitForFunction(() => !/読み込み中/.test(document.querySelector("#sub")?.textContent ?? "読み込み中"), null, { timeout: 20000 });
  await go(`${base}/?v=k2&course=driving-school`);
  await pg.waitForFunction(() => document.querySelector("#courses button") && document.querySelectorAll("#model button").length > 1, null, { timeout: 20000 });
  const archiveIds = await pg.locator("#courses button").evaluateAll((els) => els.map((e) => e.getAttribute("data-id")).join(","));
  ok(archiveIds === "oval,driving-school", "アーカイブ: オーバルと教習所だけが並ぶ（" + archiveIds + "）");
  await pg.waitForFunction(() => /教習所: \d/.test(document.querySelector("#sub")?.textContent ?? ""), null, { timeout: 20000 }).then(() => ok(true, "アーカイブ: 教習所を再生できる"), () => ok(false, "アーカイブ: 教習所を再生できる"));
  ok((await pg.locator("#collection-link").getAttribute("href")) === "?v=v9", "アーカイブ: 固定コースに戻るリンクがある");
  await pg.click('#courses button[data-id="oval"]');
  await pg.waitForFunction(() => /オーバル.*: \d/.test(document.querySelector("#sub")?.textContent ?? ""), null, { timeout: 20000 }).then(() => ok(true, "アーカイブ: オーバルを再生できる"), () => ok(false, "アーカイブ: オーバルを再生できる"));
  await go(`${base}/?course=suzuka-south`);
  await pg.waitForFunction(() => document.querySelector("#courses button") && document.querySelectorAll("#model button").length > 1, null, { timeout: 20000 });
  await waitLoaded();
  ok(/鈴鹿南コース: \d+\.\d\d 秒/.test((await pg.textContent("#sub")) ?? ""), "現在の版: 鈴鹿南コースを再生できる");
  await go(`${base}/info.html?v=k2&course=suzuka-south&model=pure-pursuit`);
  await pg.waitForSelector('#info a[href="print/collection/suzuka-south-a3.pdf"]', { timeout: 20000 }).then(() => ok(true, "コース集: A3の印刷用PDFのリンクがある"), () => ok(false, "コース集: A3の印刷用PDFのリンクがある"));
  await go(`${base}/info.html?v=k2&course=suzuka-circuit&model=pure-pursuit`);
  await pg.waitForSelector('#info a[href="print/collection/suzuka-circuit-a3.pdf"]', { timeout: 20000 }).then(() => ok(true, "コース集（鈴鹿サーキット）: A3の印刷用PDFのリンクがある"), () => ok(false, "コース集（鈴鹿サーキット）: A3の印刷用PDFのリンクがある"));
  await go(`${base}/info.html?v=k2&course=tsukuba-circuit&model=pure-pursuit`);
  await pg.waitForSelector('#info a[href="print/collection/tsukuba-circuit-a3.pdf"]', { timeout: 20000 }).then(() => ok(true, "コース集（筑波サーキット）: A3の印刷用PDFのリンクがある"), () => ok(false, "コース集（筑波サーキット）: A3の印刷用PDFのリンクがある"));
  await go(`${base}/info.html?v=k2&course=mobility-resort-motegi&model=pure-pursuit`);
  await pg.waitForSelector('#info a[href="print/collection/mobility-resort-motegi-a3.pdf"]', { timeout: 20000 }).then(() => ok(true, "コース集（モビリティリゾートもてぎ）: A3の印刷用PDFのリンクがある"), () => ok(false, "コース集（モビリティリゾートもてぎ）: A3の印刷用PDFのリンクがある"));
  await go(`${base}/info.html?v=v9&course=mobility-resort-motegi&model=pure-pursuit`);
  await pg.waitForSelector('#info a[href="print/collection/mobility-resort-motegi-a3.pdf"]', { timeout: 20000 }).then(() => ok(true, "現在の版（もてぎ）: コース集の印刷用PDFのリンクがある（#603）"), () => ok(false, "現在の版（もてぎ）: コース集の印刷用PDFのリンクがある（#603）"));

  // 1) プレビュー: アドレスの形（?v=&course=&model=）が、画面の状態に反映される
  await go(`${base}/?v=v5&course=fuji&model=20261222-ppo-200k`);
  await pg.waitForFunction(() => document.querySelector("#courses button") && document.querySelectorAll("#model button").length > 1, null, { timeout: 20000 });
  ok(await pg.locator("#courses button").count() === 3, "プレビュー: 固定コースが3本ある");
  // アーカイブのモデルも、アドレスで指定できる。アーカイブ（過去のモデル）のリンクは出さない（#462）
  ok((await pg.locator("details.archive, #model-archive").count()) === 0, "プレビュー: アーカイブ（過去のモデル）のリンクが無い");
  // 走行履歴は下部タブにあり（#558）、プレビュー中のリンクは無い（#575）
  ok((await pg.locator('nav.tabs a[href="results.html"]').count()) === 1, "プレビュー: 下部タブに走行履歴がある");
  ok((await pg.locator("#results-link").count()) === 0, "プレビュー: 走行履歴へのリンクが無い");
  const mainOpts = await pg.locator("#model button").count();
  // メイン: 最良のPPO・その基準（1種類）・先読み調整（第三の種別）。過去のモデルは、ボタンに出さない（#126・#171・#228・#462）
  ok(mainOpts === 3, "プレビュー: メインのモデルのボタンは、3件だけ（" + mainOpts + "件）");
  const modelNames = await pg.locator("#model button").allTextContents();
  ok(modelNames.every((n) => !/[（(]/.test(n)) && new Set(modelNames).size === modelNames.length, "プレビュー: ボタンの文字に補足が無く、重ならない（" + modelNames.join(" / ") + "）");
  const active = await pg.locator("#courses button.on, #courses button.active, #courses button[aria-pressed=true]").first().getAttribute("data-id").catch(() => null);
  ok(active === "fuji" || active === null, "プレビュー: コースがアドレスの指定どおり（" + active + "）");
  // コースと結果の一覧が出たあとに、走行のデータを読む。読み込みが終わるまで待つ
  const loaded = await pg.waitForFunction(() => !/読み込み中/.test(document.querySelector("#sub")?.textContent ?? "読み込み中"), null, { timeout: 20000 }).then(() => true, () => false);
  const sub = await pg.textContent("#sub");
  ok(loaded, "プレビュー: 読み込みが終わった（" + sub.trim().slice(0, 40) + "）");
  await pg.click("#play");
  await pg.waitForTimeout(800);
  ok(/\d/.test(await pg.textContent("#time")), "プレビュー: 再生できる");
  ok((await pg.locator("#info").count()) === 0, "プレビュー: コースとモデルの情報は、下に出さない");
  const ver = await pg.textContent("#version");
  ok(/^バージョン \S+ ／ 更新 \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(JST\)$/.test(ver), "プレビュー: バージョンと更新日時（日本時間）が出る（" + ver + "）");

  // 1b) コースとモデルの情報: 別の画面。選択を引き継ぎ、印刷リンクと日本時間の登録日時がある
  await pg.click("#info-link");
  await pg.waitForFunction(() => document.querySelector("#info")?.textContent.includes("登録日時"), null, { timeout: 20000 });
  ok(/info\.html\?.*course=fuji.*model=20261222-ppo-200k/.test(pg.url()), "情報: 選んだコース・モデルを引き継ぐ（" + pg.url().split("?")[1] + "）");
  ok((await pg.locator("#info a[href*='-a4.pdf']").count()) > 0, "情報: 印刷リンクがある");
  ok(/登録日時\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(JST\)/.test(await pg.textContent("#info")), "情報: 登録日時は日本時間");
  ok((await pg.locator(".print-card").count()) === 3, "情報: 印刷用PDFが、コースごとのカードに並ぶ（3コース）");
  ok((await pg.locator("#back").count()) === 0, "情報: 戻るリンクは無い（上のタブがある）");
  await pg.click("nav.tabs a:first-child");
  await pg.waitForFunction(() => document.querySelector("#courses button"), null, { timeout: 20000 });
  // 走行のデータの読み込み中に、次の画面へ移ると、通信が打ち切られて、取得失敗になる（#333 の確認で、まれに起きた）
  await pg.waitForFunction(() => !/読み込み中/.test(document.querySelector("#sub")?.textContent ?? "読み込み中"), null, { timeout: 20000 });

  // 2) タイム表: 版を切り替えられ、セルを押すと、プレビューへ移る
  await go(`${base}/results.html?v=v5`);
  await pg.waitForFunction(() => document.querySelectorAll("#table tr").length > 2, null, { timeout: 20000 });
  ok(await pg.locator("#table tr").count() >= 3, "タイム表: 行がある");
  await pg.locator("#ver button[data-ver=v2]").click();
  // 固定で待たない。切り替え先のデータを読み込んだあとに、アドレスが変わる。公開直後は、読み込みが遅いことがある（#97）
  await pg.waitForFunction(() => /v=v2/.test(location.search), null, { timeout: 10000 }).catch(() => {});
  ok(/v=v2/.test(pg.url()), "タイム表: 版を切り替えると、アドレスが変わる（" + pg.url().split("?")[1] + "）");

  // 2b) 走行結果（#175）: 旧「学習結果」の、モデルごとのカード・成績・パラメータ・並べ替えが、同じ画面にある
  await go(`${base}/results.html?v=v5`);
  await pg.waitForFunction(() => document.querySelectorAll("#table tr[data-run-row]").length > 2, null, { timeout: 20000 });
  // 見出しの数は、決め打ちしない（日時の列を足した #342 で、5個から6個になり、この確認だけが落ち続けた #362）。
  // すべての見出しが並べ替えのボタンで、モデル・コース・合計の5個以上あることを確かめる
  const heads = await pg.locator("#table th").count();
  const sortHeads = await pg.locator("#table th button[data-sort-col]").count();
  ok(await pg.locator("#kind-filter button").count() >= 2 && await pg.locator("#course-filter").count() === 0 && sortHeads >= 5 && sortHeads === heads, `走行結果: 種類の絞り込みがあり、コースの選択ボタンは無く、見出しが並べ替えのボタン（見出し ${heads} 個、ボタン ${sortHeads} 個）`);
  ok((await pg.locator("#kind-filter button[data-kind=mine]").count()) === 0, "走行結果: ログイン前は、「自分の学習」の絞り込みが出ない");
  ok((await pg.locator("#verinfo, #howto").count()) === 0, "走行結果: 説明の文章は、画面の上に常には出ない（❓のモーダルへ）");
  await pg.locator("#help").click();
  await pg.locator(".sheet[role=dialog]").waitFor({ timeout: 10000 });
  ok((await pg.locator(".sheet .verinfo-text").textContent()).includes("オーバル"), "走行結果: ❓で、この版のコースの説明が読める");
  await pg.keyboard.press("Escape");
  await pg.locator(".sheet").waitFor({ state: "detached", timeout: 10000 });
  ok(await pg.locator("#help").evaluate((el) => el === document.activeElement), "走行結果: 閉じたら、❓へフォーカスが戻る");
  ok((await pg.locator("#runs").count()) === 0, "走行結果: 表の下の詳細の一覧は無い");
  await pg.locator("#table a.name-link").first().click();
  await pg.locator(".sheet[role=dialog]").waitFor({ timeout: 10000 });
  ok(/run=/.test(pg.url()), "走行結果: 名前をタップすると、詳細がモーダルで開き、アドレスに入る");
  const first = await pg.locator(".sheet").textContent();
  ok(/固定コースの合計/.test(first) && /コースアウト \d+回/.test(first), "学習結果: 合計・コース別のコースアウト回数が出る");
  ok((await pg.locator(".sheet details").first().textContent()).includes("学習の回数"), "学習結果: 学習のパラメータが見られる");
  ok(await pg.locator(".sheet .cmp").count() > 0 || /基準の \d/.test(first), "走行結果: 基準との差が、モーダルの中に出る");
  ok((await pg.locator("#table .cmp").count()) === 0, "走行結果: 表には、基準との差の行は無い");
  await pg.keyboard.press("Escape"); // 詳細を閉じる（開いたままだと、後ろの見出しを押せない）
  await pg.locator(".sheet").waitFor({ state: "detached", timeout: 10000 });
  await pg.waitForFunction(() => !location.search.includes("run="), null, { timeout: 10000 });
  ok(!/run=/.test(pg.url()), "走行結果: Escで詳細が閉じ、アドレスから run= が消える");
  const ids = await pg.locator("#table tr[data-run-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-run-row") || ""));
  const ppo = ids.find((i) => /ppo/.test(i)) || "";
  await pg.locator('#table tr[data-run-row="' + ppo + '"] a.name-link').click();
  const trainLink = pg.locator(".sheet a#train-from");
  await trainLink.waitFor({ timeout: 10000 });
  await trainLink.click();
  await pg.waitForURL(/train\.html\?from=.+&v=v5/, { timeout: 15000 });
  ok(pg.url().includes("from=" + encodeURIComponent(ppo)), "走行結果: 「この設定で学習する」で、結果のidを持って学習画面へ移る");
  await pg.goBack(); // 戻ると、開いていた詳細も、また開く
  await pg.locator(".sheet").waitFor({ timeout: 15000 });
  await pg.keyboard.press("Escape");
  await pg.locator(".sheet").waitFor({ state: "detached", timeout: 10000 });
  const order1 = await pg.locator("#table tr[data-run-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-run-row")).join(","));
  await pg.locator("#table th button[data-sort-col=name]").click();
  const order2 = await pg.locator("#table tr[data-run-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-run-row")).join(","));
  ok(order1 !== order2, "学習結果: 並べ替えができる");
  // 旧URL（runs.html）は、走行結果へ案内する
  await go(`${base}/runs.html`);
  await pg.waitForFunction(() => /results\.html/.test(location.pathname), null, { timeout: 10000 }).catch(() => {});
  ok(/results\.html/.test(pg.url()), "旧「学習結果」のアドレスは、走行結果へ移る（" + pg.url().split("/").pop() + "）");

  // 2c) 学習画面（#143）: ログイン前は、案内だけで、学習の操作（開始ボタン）は出ない。実際の学習・APIの呼び出しは、しない（#25）
  await go(`${base}/toio.html`);
  await pg.waitForSelector("#toio-status", { timeout: 20000 });
  ok((await pg.locator("#toio-connect").count()) === 1 && (await pg.locator("#toio-link").count()) === 1, "toioとの接続（確認用）: 画面が出る（#174）");
  await pg.waitForSelector("#toio-expect", { timeout: 20000 }).then(() => ok(true, "toioとの接続（確認用）: 印刷物の確認（期待座標）が出る（#173）"), () => ok(false, "toioとの接続（確認用）: 印刷物の確認（期待座標）が出る（#173）"));
  await go(`${base}/urban.html`); // 公道モード（#172）: ログイン不要。赤で待ち、青で進み、目的地に着く
  await pg.waitForSelector("#urban-summary", { timeout: 20000 });
  ok((await pg.locator("#urban-light").textContent()).includes("赤"), "公道モード: 時刻0は、赤信号");
  ok((await pg.locator("#urban-verdict").textContent()).trim() === "完走（違反なし）", "公道モード: 違反なしで完走する");
  ok(parseFloat((await pg.locator("#urban-delay").textContent()).replace("+", "")) > 0, "公道モード: 赤で待った分、信号が無い道より遅い");
  await pg.waitForSelector("#cross-summary", { timeout: 20000 }); // 第2弾: 十字路
  ok((await pg.locator("#cross-verdict").textContent()).trim() === "完走（違反なし）", "公道モード（十字路）: 違反なしで完走する");
  ok((await pg.locator(".tabs a.on").textContent()).trim() === "公道", "公道モード: タブが選ばれている");
  await go(`${base}/train.html`);
  await pg.waitForFunction(() => document.querySelector("#login-required") || document.querySelector("#train-unavailable"), null, { timeout: 20000 });
  ok((await pg.locator("#start").count()) === 0, "学習: ログイン前は、学習を始めるボタンが出ない");
  if (await pg.locator("#login-required").count()) {
    ok((await pg.locator("#login-required").textContent()).includes("学習は、ログイン後に使えます"), "学習: ログイン前は、案内が出る");
  }
  ok((await pg.locator(".tabs a.on").textContent()).trim() === "学習", "学習: タブが選ばれている");

  // 3) 手動運転: 開始でき、操作が反映される
  await go(`${base}/play.html`);
  // ログインが有効な公開版では、ログイン前は、ゲームではなく案内が出る（#55）。無効な版（ローカル）では、そのままゲームが出る
  await pg.waitForFunction(() => document.querySelector("#login-required") || (window.__play && window.__play.course()), null, { timeout: 20000 });
  if (await pg.locator("#login-required").count()) {
    ok((await pg.locator("#login-required").textContent()).includes("手動運転は、ログイン後に使えます"), "ログイン: ログイン前の手動運転は、案内が出る");
    ok((await pg.locator("#account-icon").count()) === 1, "ログイン: ログイン前も、人アイコンが出る（#430）");
    await pg.locator("#account-icon").click();
    ok((await pg.locator("#google-button").count()) === 1, "ログイン: 人アイコンを押すと、Googleのログインのボタンが、1つ出る（#430）");
    ok((await pg.locator("#cv, #padL").count()) === 0, "ログイン: ログイン前は、ゲームの操作が出ない");
    // ログイン済みの状態にする（画面の見た目の確認。サーバー側の確認は、APIの動作確認で行う）
    await pg.evaluate(() => localStorage.setItem("toio-session", JSON.stringify({ token: "e2e", expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: "google:e2e" })));
    await pg.reload();
    ok((await pg.locator("#account-icon").count()) === 1 && (await pg.locator("#google-button").count()) === 0, "ログイン: ログイン済みは、見出しの行にアカウントのアイコンが出る（#169）");
    ok((await pg.locator("#logout").count()) === 0, "ログイン: ログアウトは、アイコンを押すまで出ない");
    await pg.locator("#account-icon").click();
    ok(await pg.locator("#logout").isVisible(), "ログイン: アイコンを押すと、ログアウトが出る");
    await pg.keyboard.press("Escape");
    ok((await pg.locator("#logout").count()) === 0, "ログイン: Escapeで、ログアウトの枠が閉じる");
  }
  await pg.waitForFunction(() => window.__play && window.__play.course(), null, { timeout: 20000 });
  await pg.evaluate(() => window.__play.start());
  await pg.waitForFunction(() => window.__play.state().phase === "run", null, { timeout: 10000 });
  await pg.evaluate(() => window.__play.setInput(1, 1));
  // コースアウトで止まる前の、速度が出る瞬間を待つ
  const moved = await pg.waitForFunction(() => window.__play.state().vl > 0, null, { timeout: 5000, polling: "raf" }).then(() => true, () => false);
  ok(moved, "手動運転: 操作が速度に反映される");
  // 直進を続けると、コースアウトする。その場でスピンし、止めておけば、コース上に戻って再開する（#51）
  const spun = await pg.waitForFunction(() => window.__play.state().phase === "spin", null, { timeout: 15000, polling: "raf" }).then(() => true, () => false);
  await pg.evaluate(() => window.__play.setInput(0, 0));
  ok(spun, "手動運転: コースアウトすると、その場でスピンする");
  const resumed = await pg.waitForFunction(() => window.__play.state().phase === "run" && window.__play.state().respawns >= 1, null, { timeout: 8000, polling: "raf" }).then(() => true, () => false);
  ok(resumed, "手動運転: スピンのあと、コース上に戻って再開する");

  // 4) 保存（Service Worker）と manifest
  const sw = await pg.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()));
  ok(sw, "Service Workerが登録されている");
  const mf = await (await ctx.request.get(`${base}/manifest.webmanifest`)).json();
  ok(!!mf.name && Array.isArray(mf.icons) && mf.icons.length > 0, "manifestに名前とアイコンがある");

  // 5) エラーが出ていない（ほかの確認の取得も含む）
  const real = errs.filter((e) => !/favicon/.test(e));
  ok(real.length === 0, "エラー・取得失敗が無い" + (real.length ? "：" + real.slice(0, 3).join(" / ") : ""));

  // 6) PWA（#52）。新しい端末（保存が空）で、プレビューを開く。標準のService Workerが、プレビューから登録され、
  //    公開のたびに変わる保存の名前を持ち、圏外でも、一度開いた画面と結果が動く
  const cfg = await (await ctx.request.get(`${base}/sw-config.js`)).text();
  ok(/"cacheVersion":\s*"\d+\.\d+\.\d+-\d{14}"/.test(cfg), "PWA: 保存の名前が、バージョンとビルド時刻から作られる");
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pg2 = await ctx2.newPage();
  const PWA_URL = `${base}/`; // ホーム画面から開くときのアドレス（manifestのstart_url）。アプリは開いたあと、?以降を書き換えるため、保存の確認は、この入口で行う
  await pg2.goto(PWA_URL);
  await pg2.waitForFunction(() => document.querySelector("#courses button"), null, { timeout: 20000 });
  const swActive = await pg2.evaluate(async () => !!(await navigator.serviceWorker.ready).active);
  ok(swActive, "PWA: プレビューから、Service Workerが登録され、有効になる");
  await pg2.reload(); // Service Workerの制御下で読み直す（画面と結果が、保存される）
  await pg2.waitForFunction(() => navigator.serviceWorker.controller && document.querySelector("#courses button"), null, { timeout: 20000 });
  // 結果（走行のデータ）の読み込みが終わってから、圏外にする。終わる前だと、保存が間に合わないことがある（公開直後は、特に）
  await pg2.waitForFunction(() => !/読み込み中/.test(document.querySelector("#sub")?.textContent ?? "読み込み中"), null, { timeout: 20000 });
  await ctx2.setOffline(true);
  const offlineOk = await pg2.goto(PWA_URL).then(
    () => pg2.waitForFunction(() => document.querySelector("#courses button.on") && !/読み込み中/.test(document.querySelector("#sub")?.textContent ?? "読み込み中"), null, { timeout: 15000 }),
  ).then(() => true, () => false);
  await ctx2.setOffline(false);
  ok(offlineOk, "PWA: 圏外でも、一度開いた画面と結果が開く");

  await b.close();
  if (fails.length) { console.error(`\n失敗 ${fails.length} 件`); process.exit(1); }
  console.log("\n全て成功");
})().catch((e) => { console.error(e); process.exit(1); });
