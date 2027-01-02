// ログイン後の流れを、ブラウザで通す（#54 段階3）。使い方:
//   node scripts/e2e-login.js <画面のURL> <券のファイル> [待つ分数（既定: 14）]
// 確認専用の系統（確認用のAPI）に向けてビルドした画面を開き、確認用の利用者の券を、
// 画面の保存領域へ入れて、「学習を依頼→結果が出るまで待つ→走行結果に出る」を確かめる。
// 券は、ファイルから読むだけ。ログにも、画面にも、出さない。
const fs = require("fs");

const base = (process.argv[2] || "").replace(/\/$/, "");
const tokenFile = process.argv[3] || "";
const waitMin = Number(process.argv[4] || 14);
if (!base || !tokenFile) { console.error("使い方: node scripts/e2e-login.js <URL> <券のファイル> [分]"); process.exit(2); }
// Playwrightは、引数の確認のあとで読む（引数が足りないときは、ブラウザの部品が無い環境でも、使い方を出して終わる）
const { chromium } = require("playwright");
const { FAILED, shouldRetry } = require("./training-wait");

const fails = [];
const ok = (cond, msg) => { console.log((cond ? "OK   " : "NG   ") + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 券（JWT）の期限（exp）を読む。画面の保存形式（Session）に合わせるため
function expiresAtOf(token) {
  const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  return Number(payload.exp);
}

(async () => {
  const token = fs.readFileSync(tokenFile, "utf8").trim();
  const session = { token, expiresAt: expiresAtOf(token), userId: "verify:bot" };

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // 画面を開く前に、券を入れる（ログイン済みの状態から始める）
  await ctx.addInitScript(([key, value]) => localStorage.setItem(key, value), ["toio-session", JSON.stringify(session)]);
  const pg = await ctx.newPage();
  const errs = [];
  // Googleのログインの部品は、確認用の設定（偽のクライアントID）では、エラーを出してよい。それ以外は、失敗として数える
  const isGoogle = (s) => /accounts\.google\.com|GSI|gsi/.test(s);
  pg.on("pageerror", (e) => errs.push(e.message));
  pg.on("console", (m) => { if (m.type() === "error" && !isGoogle(m.text())) errs.push(m.text()); });
  pg.on("requestfailed", (r) => { if (!isGoogle(r.url())) errs.push("取得失敗 " + r.url().split("?")[0]); });
  pg.on("response", (r) => { if (r.status() >= 400 && !isGoogle(r.url())) errs.push(r.status() + " " + r.url().split("?")[0]); });

  // 1) 学習画面: ログイン済みで、学習のフォームが出る
  await pg.goto(`${base}/train.html`);
  await pg.waitForSelector("#train-form", { timeout: 30000 }).then(
    () => ok(true, "学習画面: ログイン済みで、フォームが出る"),
    () => ok(false, "学習画面: フォームが出ない（ログイン済みになっていない）"));
  const before = new Set(await pg.locator("article.run-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-job"))));

  // 2) 最小の学習を依頼する（既定は、いちばん小さい量）
  ok(await pg.locator("#modes button.on").getAttribute("data-mode") === "quick", "学習画面: 学習の量の既定が、最小（quick）");
  await pg.click("#start");
  await pg.waitForFunction((known) => [...document.querySelectorAll("article.run-card")].some((e) => !known.includes(e.getAttribute("data-job"))), [...before], { timeout: 30000 }).then(
    () => ok(true, "学習画面: 学習の依頼が受け付けられ、新しいカードが出る"),
    () => ok(false, "学習画面: 依頼したのに、新しいカードが出ない"));

  // 3) 結果が出るまで待つ（失敗・中止・予算オーバーは、その場で待つのをやめる）
  //    実行時間の上限（BUDGET_EXCEEDED）だけは、実行環境の遅れの可能性があるため、もう1回だけ依頼し直す（#737）
  const newCard = () => pg.locator("article.run-card").evaluateAll((els, known) => {
    const e = els.find((x) => !known.includes(x.getAttribute("data-job")));
    return e ? { id: e.getAttribute("data-job"), status: e.getAttribute("data-status"), total: !!e.querySelector(".run-total"), error: e.querySelector(".login-error")?.textContent ?? "" } : null;
  }, [...before]);
  const until = Date.now() + waitMin * 60 * 1000;
  const waitForCard = async () => {
    let c = await newCard();
    let last = "";
    while (c && c.status !== "COMPLETED" && !FAILED.includes(c.status) && Date.now() < until) {
      if (c.status !== last) { console.log("     状態: " + c.status); last = c.status; }
      await sleep(15000);
      c = await newCard(); // 画面は、自分で更新される。見つからないときは、再読み込みする
      if (!c) { await pg.reload(); c = await newCard(); }
    }
    return c;
  };
  let attempt = 1;
  let card = await waitForCard();
  while (card && shouldRetry(card.status, attempt)) {
    console.log(`     再依頼: ${attempt}回目は ${card.status}（${card.error}）。実行環境の遅れの可能性があるため、もう1回だけ依頼する`);
    before.add(card.id); // 次の「新しいカード」は、この止まったカードを除いて探す
    attempt += 1;
    await pg.click("#start");
    const appeared = await pg.waitForFunction((known) => [...document.querySelectorAll("article.run-card")].some((e) => !known.includes(e.getAttribute("data-job"))), [...before], { timeout: 30000 }).then(() => true, () => false);
    ok(appeared, "学習画面: 再依頼が受け付けられ、新しいカードが出る");
    if (!appeared) break;
    card = await waitForCard();
  }
  const tries = attempt > 1 ? ` / 依頼 ${attempt}回目` : "";
  ok(!!card && card.status === "COMPLETED", `学習: 完了まで進む（最後の状態: ${card ? card.status : "不明"}${card && card.error ? " / " + card.error : ""}${tries}）`);
  ok(!!card && card.total, "学習: 完了したカードに、固定コースのタイムが出る");

  // 4) 走行結果: 「自分の学習」として、結果の一覧に出る
  // 一覧は、上位10件だけを出す（#342）。初期の並び（合計の昇順）では、直後の最小の学習は、遅くて10件に入らない。
  // 日時の新しい順で開く（新しい学習が、先頭に並ぶ）。
  const NEWEST = "sort=created&dir=desc";
  await pg.goto(`${base}/results.html?${NEWEST}`);
  await pg.waitForSelector("#table", { timeout: 30000 }).catch(() => {});
  // 自分の学習は、固定コースの表ができたあとに、APIから読み込まれる。出るまで待つ（最大30秒）
  await pg.waitForSelector("#table .mine-tag", { timeout: 30000 }).catch(() => {});
  const mine = await pg.locator("#table .mine-tag").count();
  let hint = "";
  if (mine < 1) {
    // 出なかったときは、どの版になら出るかを調べて、理由が分かるようにする（版が違うと、既定の版には出ない）
    const found = [];
    for (const v of ["v7", "v6", "v5", "v4", "v3", "v2", "v1"]) {
      await pg.goto(`${base}/results.html?v=${v}&${NEWEST}`);
      await pg.waitForSelector("#table .mine-tag", { timeout: 6000 }).catch(() => {});
      if ((await pg.locator("#table .mine-tag").count()) >= 1) found.push(v);
    }
    hint = found.length ? `（既定の版には出ない。出る版: ${found.join(", ")}）` : "（どの版にも出ない）";
  }
  ok(mine >= 1, "走行結果: 自分の学習が、結果の一覧に出る" + hint);
  ok((await pg.locator("#cloud-error").count()) === 0, "走行結果: 自分の学習の読み込みで、エラーが出ない");

  ok(errs.length === 0, "ブラウザのエラー・取得の失敗が無い" + (errs.length ? ": " + [...new Set(errs)].slice(0, 4).join(" | ") : ""));
  await b.close();
  console.log(fails.length ? `\n失敗 ${fails.length} 件` : "\n全て成功");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error("実行中のエラー:", e.message); process.exit(1); });
