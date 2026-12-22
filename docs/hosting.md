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

- 旧URL（GitHub Pages: `https://uchi-stock.github.io/toio-Racing-Lab/`）は、止めない
- 移行が済んだら、旧URLには、新URLへのリンクだけの案内ページを置く（利用者の回答、#50）
- それまでは、どちらのURLでも同じ画面が見られる

## 確認のしかた（スマホで）

1. GitHub の Actions で、`Hosting deploy` の実行を開き、Job Summary の「公開URL」を開く
2. 画面が、旧URLと同じように動くことを確かめる（3画面・版の切り替え・印刷PDF・手動運転）

## 費用

使っていない間は、ほぼ発生しない。S3 の保存量と、CloudFront の転送量に応じた従量課金だけ。
