# 画面の配信（S3 + CloudFront）

画面（`app/`）は、S3 + CloudFront で配信する（#50）。標準技術スタックの選定に沿う（`dev-standards/docs/standard-tech-stack.md`）。
全体の判断は #49。

## 構成

- `infra/hosting.yml`: CloudFormation のスタック `toio-lab-hosting`（東京リージョン）
  - S3 バケット（非公開・暗号化・版管理。誤って壊したとき、30日以内なら前の版へ戻せる）
  - CloudFront（OAC）。バケットを読めるのは、このCloudFrontだけ
  - HTTPS へ自動で転送する。書き込み系の操作（POST など）は、受け付けない
- `.github/workflows/hosting-deploy.yml`: `main` の `app/**` が変わると、スタックを更新して画面を S3 へ送り、キャッシュを無効化する
  - アカウントIDは、公開ログに出ないようマスクする
  - 公開URLは、実行の Job Summary に出る

## 旧URLとの関係

- 新URL: `https://d30ikm157go1ne.cloudfront.net/`（CloudFront。配信の実行の Job Summary にも出る）
- 旧URL（GitHub Pages: `https://uchi-stock.github.io/toio-Racing-Lab/`）は、止めない。新URLへのリンクだけの案内ページを置く（利用者の回答、#50）
  - 案内ページは `legacy-notice/`。`pages.yml` が、これだけを GitHub Pages へ配信する
  - リンクは、開いていたページと同じ場所（`results.html?v=v3` など）へ向く。自動では移動しない
  - 旧URLで画面を保存していた端末（以前のService Worker）は、`legacy-notice/sw.js` が、保存した画面を消して解除する
  - 存在しないパスも、`404.html` が同じ案内を出す
- 新URLは、CloudFront のドメイン。独自ドメインを使う場合は、後で足す（URLが変わるので、案内ページのリンクも変える）

## 1つ前の版へ戻す手順（スマホで）

画面の配信は、`main` の `app/` が変わると自動で行う。戻すときは、変更をマージし直す。

1. 戻したい変更の PR を、GitHub の PR 画面で開く（マージ済みのもの）
2. 「Revert」ボタンを押す。取り消しの PR ができる
3. その PR が、CI を通ると、自動でマージされる。続けて、配信が自動で動き、前の画面に戻る
4. Actions の `Hosting deploy` の「ブラウザで3画面の動作確認」が成功すれば、戻っている

- 戻した内容は、キャッシュの無効化で、数分以内に反映される
- S3 は、版管理を有効にしている。上書き・削除したファイルの前の版を、30日間残す。急ぎで、Revert の PR が通らないときの、最後の手段（AWSコンソールが必要）
- 旧URLの案内ページ（`legacy-notice/`）は、画面の配信とは別。ここには、戻す対象の画面は無い

## 確認のしかた（スマホで）

1. 新URLを開き、画面が動くことを確かめる（3画面・版の切り替え・印刷PDF・手動運転）
2. 旧URLを開き、案内ページとボタンが出ることを確かめる
3. 配信の実行（`Hosting deploy`）が、毎回、自動で確かめている
   - 「公開URLの動作確認」: 主な画面・データ・PDFが200で返る、HTTPSへ転送される、書き込み(POST)が拒否される、セキュリティヘッダーが付く
   - 「ブラウザで3画面の動作確認」（`scripts/e2e-hosting.js`）: スマホ幅で、プレビュー・タイム表・手動運転が動く。アドレスの形（`?v=&course=&model=`）が効く。manifest と Service Worker がある。エラーが出ない
   - 画面の中身を変えない移行（#51 など）の、「今と同じに動く」確認にも使う

## 費用

使っていない間は、ほぼ発生しない。S3 の保存量と、CloudFront の転送量に応じた従量課金だけ。
