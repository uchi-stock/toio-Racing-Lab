"""公開後のブラウザ確認（scripts/e2e-hosting.js）の、失敗の数え方を守る（#316）。"""

import re
from pathlib import Path

TEXT = (Path(__file__).resolve().parents[1] / "scripts" / "e2e-hosting.js").read_text(encoding="utf-8")


def _requestfailed_line():
    return next(l for l in TEXT.split("\n") if 'pg.on("requestfailed"' in l)


def _google_sign_in_parts():
    line = next(l for l in TEXT.split("\n") if "const GOOGLE_SIGNIN_PARTS" in l)
    return re.findall(r'"(https://[^"]+)"', line)


def test_google_sign_in_parts_are_not_counted_as_failures():
    # ボタンの読み込み（gsi/button）も、描画時間のログ送信（gsi/log）も、移動すると打ち切られる。Googleの部品なので、数えない
    # ボタンのiframeが出す、frame-ancestorsの確認（csp.withgoogle.com）も、同じ理由で打ち切られる（#424）
    # 一覧が、この2つと完全に等しいことを見る（部分一致の検証ではない）
    assert _google_sign_in_parts() == [
        "https://accounts.google.com/gsi/",
        "https://csp.withgoogle.com/",
    ]
    # 数えない先は、この一覧だけ。取得失敗の行は、一覧を使って、前方一致で除く
    assert "GOOGLE_SIGNIN_PARTS.some((part) => r.url().startsWith(part))" in _requestfailed_line()


def test_only_google_sign_in_parts_are_allowed():
    # 許す先が、増えすぎていない（自分たちの配信先や、Google以外は、入れない）
    parts = _google_sign_in_parts()
    assert len(parts) == 2
    assert all(re.match(r"https://(accounts|csp)\.(google|withgoogle)\.com/", part) for part in parts)


def test_our_own_failures_are_still_counted():
    line = _requestfailed_line()
    assert "errs.push" in line and "取得失敗" in line  # それ以外の取得の失敗は、失敗として数える
    # 403などの応答も、今までどおり。400以上の判定そのものは、frontend/hostingFailures.test.ts が確かめる
    assert re.search(r'pg\.on\("response".*responseError\(r\.status\(\), r\.url\(\)\).*errs\.push', TEXT)
    assert 'm.type() === "error"' in TEXT  # コンソールのエラーも、今までどおり


def test_query_values_are_not_printed_to_the_log():
    assert 'r.url().split("?")[0]' in _requestfailed_line()  # 問い合わせの値（クライアントIDなど）を、ログに出さない
