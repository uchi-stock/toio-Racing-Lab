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

## 確認のしかた（スマホで）

1. 新URLを開き、画面が動くことを確かめる（3画面・版の切り替え・印刷PDF・手動運転）
2. 旧URLを開き、案内ページとボタンが出ることを確かめる
3. 配信の実行（`Hosting deploy`）の「公開URLの動作確認」が、毎回、自動で確かめている
   （主な画面・データ・PDFが200で返る、HTTPSへ転送される、書き込み(POST)が拒否される、セキュリティヘッダーが付く）

## 費用

使っていない間は、ほぼ発生しない。S3 の保存量と、CloudFront の転送量に応じた従量課金だけ。
