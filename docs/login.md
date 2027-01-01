# ログイン（#55）

学習の依頼や手動運転など、**ログインが要る操作**のための認証。Cognitoは使わず、Googleのログインを、バックエンドで検証する。

## 画面ごとの扱い

| 操作 | ログイン前 | ログイン後 |
| --- | --- | --- |
| 学習済みモデルの再生（プレビュー） | できる | できる |
| 走行結果（タイム表・結果の詳細）・コースとモデルの情報 | 見られる | 見られる |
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
- 利用者の識別は、Googleのユーザーid（`sub`）（`google:<sub>`）。セッションにも、この識別子だけを入れる
- **アカウント名（表示名）とメールアドレスは、利用記録のログと `UserTable` に残す**（#273・#686）。下の「利用者の記録」を参照
- **写真は、サーバーに保存しない・記録しない**。ログインの応答で、写真の場所だけを、端末へ返す。Googleの画像のサーバー（`*.googleusercontent.com`、https）のものだけを通す
- 検証に失敗した理由は、利用者へ返さない（401と、短い案内だけ）

## 利用者の記録（#686）

利用者の決定（2026-12-30）で、名前・メールは、期限なく残す（#273では、ログに14日だけだった）。

- 残す場所は、次の2つ。どちらも非公開で、自動では消さない
  - `UserTable`（DynamoDBの `toio-lab-users`。`infra/foundation.yml`）。1利用者につき1項目で、有効期限（TTL）は付けない
  - APIのログ（CloudWatch Logsの `/aws/lambda/toio-lab-api`）。ログインのたびに、1行のJSONを書く（`toio_racer/api/usage_log.py`）
- `UserTable` の項目は、`user_id`（キー）・`name`・`email`・`first_login_at`・`last_login_at`・`login_count`
  - 利用者の識別は `user_id`。メールが変わっても、同じ利用者として扱う
  - ログインのたびに更新する（`toio_racer/api/users.py`）。書けなくても、ログインは成功する。失敗のログには、名前・メールを出さない
  - APIのLambdaに許すのは、書き込み（`UpdateItem`）だけ。読み取りは、許さない
- メールは、画面にも、APIの応答にも、出さない
- 学習の依頼など、以降の利用のログは、`user_id` だけを書く。学習の記録にも、名前は写さない
- このリポジトリ・GitHub Actionsのログ・イシュー・PRには、実在の名前・メールを書かない（テストは、偽の値だけ）
- 画面には、保存することの案内を出さない（利用者の判断）

## 削除の依頼を受けたとき

| 依頼 | 操作 | 結果 |
| --- | --- | --- |
| 削除 | 論理削除（`delete`） | `deleted_at` が付く。名前・メールは残り、誰の記録か分かる |
| 本人からの、情報の消去 | 匿名化（`anonymize`） | 名前・メールが消え、`anonymized_at` が付く。`user_id` と学習の記録は残る |

- どちらも、本人が再ログインすると元に戻る。印は外れ、名前・メールを、あらためて保存する
- 匿名化した利用者の表示名は、「退会した利用者」にする（名前を出す画面は、#689 以降）
- 対象の `user_id` は、AWSのコンソールで、DynamoDBの `toio-lab-users` から探す
- 実行は、AWSの権限がある一時的なworkflowで行う（Claudeに依頼する）。終わったら、workflowを消す

```bash
python scripts/user_record.py delete --table toio-lab-users --user-id "<user_id>"     # 論理削除
python scripts/user_record.py anonymize --table toio-lab-users --user-id "<user_id>"  # 匿名化
```

- スクリプトは、名前・メール・`user_id` を出力しない。workflowでも、`user_id` を `::add-mask::` で隠す
- ログの名前・メールは、行ごとには消せない。消去の依頼では、ロググループに期限を付けて消すかを、利用者と別に決める

## 残りの作業（#55）

- [x] 認証のコード（トークンの検証・セッションの発行と検証・Lambdaの入口）
- [x] APIの土台（Lambda + HTTP API）のAWSへの配備（`infra/api.yml`。デプロイは `aws-deploy.yml`）。GoogleのクライアントIDは、GitHubのSecrets `GOOGLE_OAUTH_CLIENT_ID` を使う
- [x] 画面のログイン（ログイン前は、閲覧と再生だけ）。下の「画面のログイン」を参照
- [ ] 利用者ごとの1日の上限

## 画面のログイン（`frontend/src/LoginButton.tsx`・`lib/auth.ts`）

- ログイン前（#430）: ログイン後のアバターと同じ位置・大きさ・形で、人アイコンを出す。押すと、ログインの枠が開く
- ログイン後（#169）: 見出し（アプリ名）と同じ行の左に、アカウントのアイコンを出す。押すと、ログアウトの枠が開く（枠の外を押す・Escape・ログアウトで閉じる）。見出しの下の行は、出さない（ヘッダーを小さくする）
- アイコンは、Googleアカウントの写真（#273）。写真が無い・読み込めないときは、汎用の人型の図。氏名・メールは、画面に出さない。写真の場所は、端末の保存領域にだけ持つ
- 押すと、Googleの画面が開く。戻ると、GoogleのIDトークンを、APIの `POST /auth/session` に渡し、セッション（30日）に交換する。セッションは、端末（`localStorage`）に保存する。期限が切れたら、ログイン前の扱いになる
- 手動運転は、ログイン前は、操作を出さず、案内だけを出す。プレビュー・走行結果・情報は、ログイン前でも使える
- **画面の「ログインが要る」は、見た目の案内**。費用が出る操作（学習の依頼。#141）は、API（サーバー側）が、セッションを検証して守る
- 設定（GoogleのクライアントIDとAPIのURL）が無いとき（ローカル開発・テスト）は、ログインの仕組みを出さず、全て使える。設定は、配信のときに、ビルドへ渡す。渡す元は、クライアントIDがSecrets `GOOGLE_OAUTH_CLIENT_ID`、APIのURLがスタック `toio-lab-api` の出力である（`hosting-deploy.yml`）。どちらも公開の値
- Googleのボタンは、Googleの部品（`accounts.google.com/gsi/client`）を、ログインが要るときだけ読み込んで出す
- **Google側の設定**: 「承認済みのJavaScript生成元」に、画面のURL（`https://d30ikm157go1ne.cloudfront.net`）が入っている必要がある。入っていないと、ボタンを押しても、Googleがエラーを出す

## AWSでの構成（`infra/api.yml`）

- **Lambdaの関数URL**（Python 3.12）。呼ばれた分だけ費用がかかる（使っていない間は、ほぼ0。関数URLに、追加の費用は無い）。Lambdaを直接呼ぶことは許さず、関数URL経由だけにする
- **デプロイ用のAWSユーザーの権限に合わせた構成**: このユーザーには、API Gateway・Secrets Manager・SSMの権限が無い。権限は確認済みで、Lambda・IAM・DynamoDB・ログは使える。そのため、入口はAPI Gatewayではなく関数URL、署名鍵はSecrets Managerではなく専用のDynamoDBテーブルにした。権限が使えるようになれば、載せ替えられる
- 署名鍵（`SESSION_SECRET`）は、専用の小さなテーブルに置く。**Lambdaが、初回に、ランダムな鍵を1回だけ作る**（条件つきの書き込み。同時に作られても、1つに決まる）。利用者もリポジトリも、値を知らない。環境変数には、テーブル名だけを置く。LambdaがテーブルでできるのはGetItemとPutItemだけで、ほかのテーブルは触れない。テーブルは、消さない設定（鍵が変わると、全員がログアウトになる）
- GoogleのクライアントIDは、GitHubのSecrets（`GOOGLE_OAUTH_CLIENT_ID`）から、デプロイ時にパラメータで渡す（公開の値）。リポジトリには、書かない
- CORSは、画面のURLとローカル開発（`localhost:5173`）だけ許す。認証は、アプリ自身が行う（Googleのトークン・セッショントークン）
- 配布物（`build/api.zip`）は、`scripts/build_lambda.sh` が作る。`toio_racer/api` と `google-auth` だけを入れる（純Python）。版ごとのキー（コミットのid）で、土台のS3バケットに置く
- デプロイの最後に、動作確認をする: ログインなしの `GET /me` と、不正なトークンの `POST /auth/session` が、401で断られること。画面のURLからの、CORSの事前確認も表示する
- 作成に失敗して空のまま残ったスタック（`ROLLBACK_COMPLETE`）は、次のデプロイの前に、自動で片付ける（中身は、何も無い）
