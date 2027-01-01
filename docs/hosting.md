# 画面の配信（S3 + CloudFront）

画面（`app/`）は、S3 + CloudFront で配信する（#50）。標準技術スタックの選定に沿う（`dev-standards/docs/intro/standard-tech-stack/README.md`）。
全体の判断は #49。

## 構成

- `infra/hosting.yml`: CloudFormation のスタック `toio-lab-hosting`（東京リージョン）
  - S3 バケット（非公開・暗号化・版管理。誤って壊したとき、30日以内なら前の版へ戻せる）
  - CloudFront（OAC）。バケットを読めるのは、このCloudFrontだけ
  - HTTPS へ自動で転送する。書き込み系の操作（POST など）は、受け付けない
- `.github/workflows/hosting-deploy.yml`: スタックを更新して画面を S3 へ送り、キャッシュを無効化する。`main` へのマージのたびに、CD（`cd.yml`）が、リリースのあとに呼び出す。手動でも、最新の `main` を配信し直せる（Actions → Hosting deploy → Run workflow）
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

## 公開URLを消さない保護

公開URLは、CloudFront のディストリビューションに付く。消すと、同じURLは取り直せない。
URLには、Googleログインの登録（[`login.md`](login.md)）、ホーム画面のアイコン、共有リンク、OGPが結び付く。
通常の配信では、中身を更新するだけなので、URLは変わらない。

`infra/hosting.yml` の `SiteDistribution` には、次の2つを付ける（#678）。`tests/test_hosting.py` が守る。

- `DeletionPolicy: Retain`: スタックを消しても、ディストリビューションを残す
- `UpdateReplacePolicy: Retain`: スタックの更新で置き換えになっても、古いものを残す

### 守れないもの

- 論理ID（`SiteDistribution`）の名前を変えると、新しいディストリビューションができる。公開URLが変わる（古いものは残る）
- 置き換えのあとは、配信先が新しいURLになる。古いURLは残るが、画面は読めなくなる
- スタックを消すと、バケットの読み取り許可（`SiteBucketPolicy`）も消える。URLは残るが、取り込みと配信をやり直すまで、画面は表示できない
- AWSコンソールやCLIで、直接削除した場合は、守れない
- スタックの終了保護は、使っていない（デプロイ用のロールに、別の権限が要るため）

### 残ったものへの課金

残ったディストリビューションとバケットには、スタックを消したあとも、課金が続く。
S3 の保存量と、アクセスがあれば CloudFront の転送量・リクエスト数に応じた従量課金である。

### スタックを消したあとに、取り込む手順の概要

取り込みは、スマホから実行できない。Claude が、一時workflowで行う。手順は概要で、実行して確かめたものではない。

1. 残ったバケット名・ディストリビューションのID・OAC のIDを調べる
2. スタックの削除が OAC で失敗していたら、OAC を残す指定をして、削除を終える（使用中の OAC は、消せない）
3. 取り込みの前にCDが動くと、配信は失敗する（同じ名前のバケットがあるため）。失敗したスタックができていたら、消す
4. `SiteBucket`・`SiteOriginAccessControl`・`SiteDistribution` だけの一時テンプレートを作る。3つとも `DeletionPolicy` を付ける
5. 同じスタック名（`toio-lab-hosting`）で、取り込み（import）の変更セットを作り、実行する
6. Actions の `Hosting deploy` を実行する。読み取り許可が戻る
7. 公開URLが前と同じで、画面が表示されることを確かめる

## 共有用の画像（OGP）

URLをFacebookやXに貼ると、共有用の画像・題名・説明が出る（#671）。
標準は、dev-standardsの`docs/frontend/ogp-sharing-pattern.md`である。

- タグは、`frontend/`の全HTML（10個）の`<head>`に、直接書く。`og:url`と`og:image`は、正本の新URL（`https://d30ikm157go1ne.cloudfront.net/`）の絶対URLである
- 画像は、`app/og-image.png`（1200×630の横長）である。プレビューと走行履歴の画面を、2枚並べている。公開URLの直下に出る
- 画面が大きく変わったときは、`node scripts/generate-og-image.js`で作り直して、コミットする（`frontend/`で`npm ci`済みであること）
- `frontend/ogp.test.ts`が、全HTMLのタグ・絶対URL・画像の大きさを守る
- 公開後は、Facebookの「シェアデバッガー」で、「もう一度スクレイピング」をする。Facebookは、前の結果を覚えているため、画像が変わらないことがある（スマホで使える）
- 旧URL（GitHub Pages）の案内ページ（`legacy-notice/index.html`・`404.html`）にも、同じタグがある。画像は、案内ページだけが配信されるため、新URLの`og-image.png`を指す

## 1つ前の版へ戻す手順（スマホで）

画面の配信は、`main` へマージするたびに、自動で行う（`cd.yml`）。戻すときは、変更をマージし直す。

1. 戻したい変更の PR を、GitHub の PR 画面で開く（マージ済みのもの）
2. 「Revert」ボタンを押す。取り消しの PR ができる
3. その PR が、CI を通ると、自動でマージされる。続けて、配信が自動で動き、前の画面に戻る
4. Actions の `Hosting deploy` の「ブラウザで3画面の動作確認」が成功すれば、戻っている

- 戻した内容は、キャッシュの無効化で、数分以内に反映される
- S3 は、版管理を有効にしている。上書き・削除したファイルの前の版を、30日間残す。急ぎで、Revert の PR が通らないときの、最後の手段（AWSコンソールが必要）
- 旧URLの案内ページ（`legacy-notice/`）は、画面の配信とは別。ここには、戻す対象の画面は無い

## 配信が失敗したとき（スマホで気づく）

`main` の CD が失敗すると、イシュー「CD失敗」が自動で起票される（#390）。この動きは、`.github/pending-workflow-patches/390.patch` を `cd.yml` へ適用したあとから始まる。

- ラベルは `bug`・`priority: high`・`cd-failure`。`ready-for-auto` は付かない（自動着手の対象にしない）
- 本文に、実行のリンク・失敗した工程・直前に成功した実行が載る。まず、実行のリンクを開いて、失敗した工程のログを見る
- 続けて失敗しても、イシューは増えない。開いている「CD失敗」へ、コメントが付く
- 成功に戻ると、同じイシューへコメントが付く。自動では閉じない。直ったことを確かめて、人が閉じる
- リリースの無いマージ（`docs:` など）では、ログイン後の確認が動かない。この確認の失敗が直ったかは、次のリリースの実行で確かめる

## 確認のしかた（スマホで）

1. 新URLを開き、画面が動くことを確かめる（3画面・版の切り替え・印刷PDF・手動運転）
2. 旧URLを開き、案内ページとボタンが出ることを確かめる
3. 配信の実行（`Hosting deploy`）が、毎回、自動で確かめている
   - 「公開URLの動作確認」: 主な画面・データ・PDFが200で返る、HTTPSへ転送される、書き込み(POST)が拒否される、セキュリティヘッダーが付く
   - 「ブラウザで3画面の動作確認」（`scripts/e2e-hosting.js`）: スマホ幅で、プレビュー・走行結果・手動運転が動く。アドレスの形（`?v=&course=&model=`）が効く。manifest と Service Worker がある。エラーが出ない
   - 画面の中身を変えない移行（#51 など）の、「今と同じに動く」確認にも使う

## 費用

使っていない間は、ほぼ発生しない。S3 の保存量と、CloudFront の転送量に応じた従量課金だけ。

## バージョンの付け方（コミットメッセージの規約）

`main` へのマージのたびに、CD（`.github/workflows/cd.yml`）が、コミットメッセージの規約（Conventional Commits）から、バージョンを自動で決める（#53）。dev-standards の共通CD（`reusable-cd.yml`）と、semantic-release を使う。

| コミットの種類 | バージョン | 例 |
| --- | --- | --- |
| `feat:` | minor が上がる | `0.1.0` → `0.2.0` |
| `fix:` / `refactor:` | patch が上がる | `0.1.0` → `0.1.1` |
| `docs:` / `chore:` / `test:` / `ci:` | 上がらない（リリースしない） | |
| `feat!:` など、破壊的変更 | major が上がる | `0.2.0` → `1.0.0` |

- リリースすると、タグ（`v0.2.0`）・GitHub Release・`CHANGELOG.md` が作られ、`package.json` の `version` が更新される。画面のトップに出るバージョンは、この `version` を、ビルド時に埋め込んだもの
- 配信は、リリースのあとに動く。リリースが失敗したときは、配信しない。公開中の画面は、前のバージョンのまま残る
- リリースのコミットは、`main` が保護されているため、共通CDが、PR 経由で反映する
- 設定は `.releaserc.cjs`。共通のリリース設定（`release-config.cjs`）は、CD が実行のたびにコピーするので、リポジトリには置かない（`.gitignore`）
- 最初のリリースは、タグが無いため、`1.0.0` から始まる
