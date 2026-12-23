"""公開後のブラウザ確認（scripts/e2e-hosting.js）の、失敗の数え方を守る（#316）。"""

import re
from pathlib import Path

TEXT = (Path(__file__).resolve().parents[1] / "scripts" / "e2e-hosting.js").read_text(encoding="utf-8")


def _requestfailed_line():
    return next(l for l in TEXT.split("\n") if 'pg.on("requestfailed"' in l)


def test_google_sign_in_parts_are_not_counted_as_failures():
    # ボタンの読み込み（gsi/button）も、描画時間のログ送信（gsi/log）も、移動すると打ち切られる。Googleの部品なので、数えない
    assert 'startsWith("https://accounts.google.com/gsi/")' in _requestfailed_line()


def test_our_own_failures_are_still_counted():
    line = _requestfailed_line()
    assert "errs.push" in line and "取得失敗" in line  # それ以外の取得の失敗は、失敗として数える
    assert re.search(r'pg\.on\("response".*r\.status\(\) >= 400', TEXT)  # 403などの応答も、今までどおり
    assert 'm.type() === "error"' in TEXT  # コンソールのエラーも、今までどおり


def test_query_values_are_not_printed_to_the_log():
    assert 'r.url().split("?")[0]' in _requestfailed_line()  # 問い合わせの値（クライアントIDなど）を、ログに出さない
