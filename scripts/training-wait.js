// 公開後のログイン確認（e2e-login.js）で、学習の最後の状態を、どう扱うかを決める（#737）。
// 確認の学習（クイック）は、見積りの2倍を実行時間の上限にしている。実行環境が遅いと、ときどき、上限に達する。
// 直近15回のうち2回（約13%）が、この理由で止まった。公開の不具合ではない。

/** 学習が、この状態で終わったら、失敗として扱う（待つのをやめる） */
const FAILED = ["FAILED", "CANCELLED", "BUDGET_EXCEEDED"];

/** 学習を依頼する回数の上限（最初の1回 + 再依頼1回） */
const MAX_ATTEMPTS = 2;

/**
 * 実行時間の上限（BUDGET_EXCEEDED）で止まり、まだ再依頼できるなら、真。
 * FAILED・CANCELLED は、実行環境の遅れではなく、本当の失敗の可能性があるため、やり直さない。
 */
function shouldRetry(status, attempt) {
  return status === "BUDGET_EXCEEDED" && attempt < MAX_ATTEMPTS;
}

module.exports = { FAILED, MAX_ATTEMPTS, shouldRetry };
