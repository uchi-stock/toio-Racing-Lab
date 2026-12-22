# ログイン（#55）

学習の依頼や手動運転など、**ログインが要る操作**のための認証。Cognitoは使わず、Googleのログインを、バックエンドで検証する。

## 画面ごとの扱い

| 操作 | ログイン前 | ログイン後 |
| --- | --- | --- |
| 学習済みモデルの再生（プレビュー） | できる | できる |
| タイム表・学習結果の一覧・コースとモデルの情報 | 見られる | 見られる |
| 手動運転 | できない（ログインの案内） | できる |
| 学習の依頼 | できない | できる（利用者ごとの1日の上限つき） |

利用者の指示（2026-12-22）: 「ログイン前の画面では、学習済みのシミュレーションだけができる」。

## 方式

1. 画面が、Googleのログインで、IDトークンを受け取る（初回だけ）
2. `POST /auth/session` に、IDトークンを渡す（`Authorization: Bearer <IDトークン>`）。バックエンドが検証し、セッショントークンを返す
3. 以降のAPIは、`Authorization: Bearer <セッショントークン>` で認証する。Googleとの通信は要らない
4. `GET /me` で、ログイン中の利用者（`user_id`）を確認できる

コードは、`toio_racer/api/`（`auth.py`・`handler.py`）。Lambdaは、学習の費用・予算の検証（`toio_racer/jobs`）と同じコードを使うため、標準のNodeではなく、**Python**にした。

## セキュリティ

- Googleのトークンは、`audience` にクライアントIDを指定して検証する（ほかのサービス向けのトークンは、受け付けない）
- セッショントークンは、HS256のJWT。署名・期限・形式を検証し、`alg=none` などへのすり替えを受け付けない。有効期間は30日
- 署名鍵（`SESSION_SECRET`）は、環境変数（Secrets Managerなど）から渡す。**リポジトリには、置かない**
- **個人情報（メールアドレス・名前）は、保存しない・返さない・記録しない**。利用者の識別は、Googleのユーザーid（`sub`）だけ（`google:<sub>`）
- 検証に失敗した理由は、利用者へ返さない（401と、短い案内だけ）

## 残りの作業（#55）

- [x] 認証のコード（トークンの検証・セッションの発行と検証・Lambdaの入口）
- [x] APIの土台（Lambda + HTTP API）のAWSへの配備（`infra/api.yml`。デプロイは `aws-deploy.yml`）。GoogleのクライアントIDは、GitHubのSecrets `GOOGLE_OAUTH_CLIENT_ID` を使う
- [ ] 画面のログイン（ログイン前は、閲覧と再生だけ）
- [ ] 利用者ごとの1日の上限

## AWSでの構成（`infra/api.yml`）

- Lambda（Python 3.12）+ HTTP API。呼ばれた分だけ費用がかかる（使っていない間は、ほぼ0）
- 署名鍵（`SESSION_SECRET`）は、Secrets Managerが**ランダムに作る**。利用者もリポジトリも、値を知らない。Lambdaの環境変数には、ARNだけを置き、起動時に1回読む。Lambdaが読める秘密は、この1つだけ
- GoogleのクライアントIDは、GitHubのSecrets（`GOOGLE_OAUTH_CLIENT_ID`）から、デプロイ時にパラメータで渡す（公開の値）。リポジトリには、書かない
- CORSは、画面のURLとローカル開発（`localhost:5173`）だけ許す。APIには、呼び出し回数の上限を付けた（毎秒10回・瞬間20回）
- 配布物（`build/api.zip`）は、`scripts/build_lambda.sh` が作る。`toio_racer/api` と `google-auth` だけを入れる（純Python）。版ごとのキー（コミットのid）で、土台のS3バケットに置く
- デプロイの最後に、動作確認をする: ログインなしの `GET /me` と、不正なトークンの `POST /auth/session` が、401で断られること

