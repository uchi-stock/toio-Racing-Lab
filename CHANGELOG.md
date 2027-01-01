# [1.117.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.116.0...v1.117.0) (2027-01-01)


### Features

* **results:** 走行履歴からオーバルの列を削除し、合計と順位を5コースで計算する ([#731](https://github.com/uchi-stock/toio-Racing-Lab/issues/731)) ([f6bf780](https://github.com/uchi-stock/toio-Racing-Lab/commit/f6bf780ab386e9381ebc2e6a720aea7896c1be0c))

# [1.116.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.115.0...v1.116.0) (2027-01-01)


### Features

* **preview:** 横向きにしたとき、プレビューの盤面を画面全体に広げる ([aaf0385](https://github.com/uchi-stock/toio-Racing-Lab/commit/aaf0385598025bb8eff31a3511125e971a0dfcf5)), closes [#play](https://github.com/uchi-stock/toio-Racing-Lab/issues/play) [#664](https://github.com/uchi-stock/toio-Racing-Lab/issues/664)

# [1.115.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.114.0...v1.115.0) (2027-01-01)


### Bug Fixes

* **infra:** CloudFrontのディストリビューションを、スタックの削除・置き換えから守る（[#678](https://github.com/uchi-stock/toio-Racing-Lab/issues/678)） ([04934fb](https://github.com/uchi-stock/toio-Racing-Lab/commit/04934fbbd97ba4b2b2206f66c871917825302067))
* **train:** 学習の解説が、有効にしても「準備中」のままになる原因を直す（[#168](https://github.com/uchi-stock/toio-Racing-Lab/issues/168)） ([714f425](https://github.com/uchi-stock/toio-Racing-Lab/commit/714f425956a9270ad18874aa4b81a461479bbaf9))


### Features

* **preview:** 最後まで再生したら、約1秒止めて、スタートから繰り返す ([ea03594](https://github.com/uchi-stock/toio-Racing-Lab/commit/ea03594b6b822c0123e812e8d99394c1cf779017)), closes [#679](https://github.com/uchi-stock/toio-Racing-Lab/issues/679)
* **shell:** 全画面の一番下に、ハブの「遊び・ゲーム」の一覧へのリンクを置く ([cf9391f](https://github.com/uchi-stock/toio-Racing-Lab/commit/cf9391f12e54f09ffb160fd549a899ec40742e17)), closes [#669](https://github.com/uchi-stock/toio-Racing-Lab/issues/669)

# [1.114.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.113.0...v1.114.0) (2027-01-01)


### Features

* **results:** モデルが無い未計測のAI17件を現在の版（v9・k2）から削除する ([#729](https://github.com/uchi-stock/toio-Racing-Lab/issues/729)) ([a7d03da](https://github.com/uchi-stock/toio-Racing-Lab/commit/a7d03daab9c8eb53c7aff2e6e6428f663e9988ca))

# [1.113.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.112.0...v1.113.0) (2027-01-01)


### Features

* **vehicle:** 車両に慣性を持たせる（前進速度の加速・減速に上限。初期設定は無効） ([#727](https://github.com/uchi-stock/toio-Racing-Lab/issues/727)) ([5f3e53e](https://github.com/uchi-stock/toio-Racing-Lab/commit/5f3e53eae9b333a7f94700df29c537312fa8129c)), closes [#627](https://github.com/uchi-stock/toio-Racing-Lab/issues/627)

# [1.112.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.111.1...v1.112.0) (2027-01-01)


### Bug Fixes

* **ui:** 公道の再生位置のバーと情報画面のリンクを、高さ44px以上にする ([f916bd6](https://github.com/uchi-stock/toio-Racing-Lab/commit/f916bd62253ce1fcc5be7c69791f2884713a803a)), closes [#seek](https://github.com/uchi-stock/toio-Racing-Lab/issues/seek) [#625](https://github.com/uchi-stock/toio-Racing-Lab/issues/625)


### Features

* **login:** ログインした利用者のアカウント名・メールを、UserTableに永続化する ([29f1bcf](https://github.com/uchi-stock/toio-Racing-Lab/commit/29f1bcf283be44900badb2beb48f4e5986883312))
* **preview:** 古いアドレス（?v=k2&course=鈴鹿南など）を、トップの同じコース・同じモデルへ移す ([5101e1e](https://github.com/uchi-stock/toio-Racing-Lab/commit/5101e1e879766387668e2338bdb5d83a184e7f59)), closes [#631](https://github.com/uchi-stock/toio-Racing-Lab/issues/631) [#631](https://github.com/uchi-stock/toio-Racing-Lab/issues/631)

## [1.111.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.111.0...v1.111.1) (2027-01-01)


### Bug Fixes

* **preview:** アカウントのメニューが盤面の下に隠れる不具合を直す ([#714](https://github.com/uchi-stock/toio-Racing-Lab/issues/714)) ([20b6202](https://github.com/uchi-stock/toio-Racing-Lab/commit/20b62025505d3ff684882629c6e876e7a5b0e583))

# [1.111.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.110.0...v1.111.0) (2027-01-01)


### Features

* **share:** リンク共有（URLのコピーとQRコード）を全画面の見出しの行に足す ([#711](https://github.com/uchi-stock/toio-Racing-Lab/issues/711)) ([da1369d](https://github.com/uchi-stock/toio-Racing-Lab/commit/da1369d821df7a67010b8f21206d818ff4cb1163))

# [1.110.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.109.0...v1.110.0) (2027-01-01)


### Features

* **guide:** 全画面の見出しの下に「はじめての方へ」のリンクを足す ([#708](https://github.com/uchi-stock/toio-Racing-Lab/issues/708)) ([f00165e](https://github.com/uchi-stock/toio-Racing-Lab/commit/f00165e9713bba4d638f09785dbb3de16d617d20)), closes [#691](https://github.com/uchi-stock/toio-Racing-Lab/issues/691) [#691](https://github.com/uchi-stock/toio-Racing-Lab/issues/691)

# [1.109.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.108.1...v1.109.0) (2027-01-01)


### Features

* **preview:** アーカイブのコースを、オーバルと教習所だけにする ([#705](https://github.com/uchi-stock/toio-Racing-Lab/issues/705)) ([fcdf07b](https://github.com/uchi-stock/toio-Racing-Lab/commit/fcdf07b0462a7122f95e84a943fad67f49a5c6e0))

## [1.108.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.108.0...v1.108.1) (2026-12-31)


### Bug Fixes

* **docs:** dev-standardsの移転先へリンクを直す ([#697](https://github.com/uchi-stock/toio-Racing-Lab/issues/697)) ([b462636](https://github.com/uchi-stock/toio-Racing-Lab/commit/b462636506bcae977a80cd35ba4d9b85a7e967fe))

# [1.108.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.107.0...v1.108.0) (2026-12-30)


### Features

* **frontend:** add OGP tags and share image ([#674](https://github.com/uchi-stock/toio-Racing-Lab/issues/674)) ([c34cf55](https://github.com/uchi-stock/toio-Racing-Lab/commit/c34cf557ea1f85bb9aba1b7b5e4d78db9dbdd0be)), closes [#671](https://github.com/uchi-stock/toio-Racing-Lab/issues/671)

# [1.107.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.106.2...v1.107.0) (2026-12-29)


### Features

* **ci:** 自動着手のPRの失敗したCIを、自動で見届けて直す（claude-pr-watch を取り込む） ([2db6d88](https://github.com/uchi-stock/toio-Racing-Lab/commit/2db6d88f2610a9e706269df5d48f0dc9471c7ff8)), closes [#653](https://github.com/uchi-stock/toio-Racing-Lab/issues/653)

## [1.106.2](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.106.1...v1.106.2) (2026-12-28)


### Bug Fixes

* **deps:** update dependency @fontsource/m-plus-rounded-1c to v6 ([5e401cb](https://github.com/uchi-stock/toio-Racing-Lab/commit/5e401cb2c048bc553c6a31e8e09f7f4b58c81a90))

## [1.106.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.106.0...v1.106.1) (2026-12-28)


### Bug Fixes

* **cd:** 配信後の動作確認の、古い期待値と、中断されたフォントの取得の誤検知を直す（[#622](https://github.com/uchi-stock/toio-Racing-Lab/issues/622)） ([#642](https://github.com/uchi-stock/toio-Racing-Lab/issues/642)) ([959f2ea](https://github.com/uchi-stock/toio-Racing-Lab/commit/959f2ea69edf91a98a612a0697923949742bd725)), closes [#638](https://github.com/uchi-stock/toio-Racing-Lab/issues/638)

# [1.106.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.105.3...v1.106.0) (2026-12-28)


### Features

* **preview:** AI最速ボタンを、旧い条件（v8）の最速で、参考として出す（[#628](https://github.com/uchi-stock/toio-Racing-Lab/issues/628)） ([#638](https://github.com/uchi-stock/toio-Racing-Lab/issues/638)) ([e3ec29c](https://github.com/uchi-stock/toio-Racing-Lab/commit/e3ec29cbe3770107f5007873590dfab571e5e22c))

## [1.105.3](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.105.2...v1.105.3) (2026-12-28)


### Bug Fixes

* **results:** 走行履歴の再生できないセルを押せなくし、無効なコースの指定を黙って置き換えない（[#626](https://github.com/uchi-stock/toio-Racing-Lab/issues/626)） ([#636](https://github.com/uchi-stock/toio-Racing-Lab/issues/636)) ([1a31770](https://github.com/uchi-stock/toio-Racing-Lab/commit/1a3177018b147d40a0ccbcc2af8b0c65cf6a85d6))

## [1.105.2](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.105.1...v1.105.2) (2026-12-26)


### Bug Fixes

* **results:** もてぎをメインのコース選択と新しい学習の計測に入れる（[#614](https://github.com/uchi-stock/toio-Racing-Lab/issues/614)） ([#616](https://github.com/uchi-stock/toio-Racing-Lab/issues/616)) ([798ffe2](https://github.com/uchi-stock/toio-Racing-Lab/commit/798ffe2c6f8765c777ea7a576f61518088bb75fa))

## [1.105.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.105.0...v1.105.1) (2026-12-26)


### Bug Fixes

* **deploy:** 運用監視と解説モデルIDのデプロイ配線をpending patchで用意する（[#231](https://github.com/uchi-stock/toio-Racing-Lab/issues/231)・[#168](https://github.com/uchi-stock/toio-Racing-Lab/issues/168)） ([#615](https://github.com/uchi-stock/toio-Racing-Lab/issues/615)) ([896654c](https://github.com/uchi-stock/toio-Racing-Lab/commit/896654cf185bfb61f7e5e55da472be9343b60525)), closes [#581](https://github.com/uchi-stock/toio-Racing-Lab/issues/581)

# [1.105.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.104.2...v1.105.0) (2026-12-26)


### Features

* **play:** スタート時の表現をシグナルと音でリッチにする（[#608](https://github.com/uchi-stock/toio-Racing-Lab/issues/608)） ([#612](https://github.com/uchi-stock/toio-Racing-Lab/issues/612)) ([34f2a12](https://github.com/uchi-stock/toio-Racing-Lab/commit/34f2a12995e528e8805bf5a5698e2d9ff092838c))
* **train:** 学習結果のシミュレーターをプレビューと同じ設計のページにする（[#607](https://github.com/uchi-stock/toio-Racing-Lab/issues/607)） ([#610](https://github.com/uchi-stock/toio-Racing-Lab/issues/610)) ([f6e4621](https://github.com/uchi-stock/toio-Racing-Lab/commit/f6e4621461db600739bfde5a164380fd9b856434))

## [1.104.2](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.104.1...v1.104.2) (2026-12-26)


### Bug Fixes

* **print:** 現在の版でもてぎの印刷PDFが見えるようにする（[#603](https://github.com/uchi-stock/toio-Racing-Lab/issues/603)） ([#606](https://github.com/uchi-stock/toio-Racing-Lab/issues/606)) ([f7633f2](https://github.com/uchi-stock/toio-Racing-Lab/commit/f7633f2ef60b8c2471ee0fb0e7ecef21ad3aefd2))

## [1.104.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.104.0...v1.104.1) (2026-12-26)


### Bug Fixes

* **results:** 条件変更時は全結果を計算し直す決まりを固定する（[#602](https://github.com/uchi-stock/toio-Racing-Lab/issues/602)） ([#605](https://github.com/uchi-stock/toio-Racing-Lab/issues/605)) ([cb392be](https://github.com/uchi-stock/toio-Racing-Lab/commit/cb392be2f895309cc1f4ae388cc345a07af30ff0))

# [1.104.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.103.0...v1.104.0) (2026-12-26)


### Features

* **kart:** モビリティリゾートもてぎをコース集（k2）に追加する（[#80](https://github.com/uchi-stock/toio-Racing-Lab/issues/80)） ([#600](https://github.com/uchi-stock/toio-Racing-Lab/issues/600)) ([5cba5e0](https://github.com/uchi-stock/toio-Racing-Lab/commit/5cba5e092b6284d7d2876671cc743e77db3da70d))

# [1.103.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.102.0...v1.103.0) (2026-12-26)


### Features

* **print:** 開発用マット用PDFを情報画面から配布する（[#509](https://github.com/uchi-stock/toio-Racing-Lab/issues/509)） ([#592](https://github.com/uchi-stock/toio-Racing-Lab/issues/592)) ([8ea4430](https://github.com/uchi-stock/toio-Racing-Lab/commit/8ea44305eb2975bfdaab42b8ea67977beccd76fd))

# [1.102.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.101.0...v1.102.0) (2026-12-26)


### Features

* **play:** コースの形にスピン・光るの指示を付けたリモコン遊びのデータをダウンロードできるようにする（[#290](https://github.com/uchi-stock/toio-Racing-Lab/issues/290)） ([#586](https://github.com/uchi-stock/toio-Racing-Lab/issues/586)) ([83d3806](https://github.com/uchi-stock/toio-Racing-Lab/commit/83d38065cf5872f9c6bb504c4531646aeb959323))

# [1.101.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.100.0...v1.101.0) (2026-12-26)


### Features

* **info:** 印刷用紙の購入先と印刷サービスのリンクを付ける（[#590](https://github.com/uchi-stock/toio-Racing-Lab/issues/590)） ([#594](https://github.com/uchi-stock/toio-Racing-Lab/issues/594)) ([3b5fe1b](https://github.com/uchi-stock/toio-Racing-Lab/commit/3b5fe1bd09a041a0da82e6cbb4db3de9b699e6a7))

# [1.100.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.99.0...v1.100.0) (2026-12-26)


### Features

* **infra:** Lambda・ECSの失敗をSNS経由でメール通知する運用監視を追加する（[#231](https://github.com/uchi-stock/toio-Racing-Lab/issues/231)） ([527c4bf](https://github.com/uchi-stock/toio-Racing-Lab/commit/527c4bf4872fdaadb32f2c195d67e4efa522ba95))
* **train:** 学習結果をLLM（Bedrock）に解説してもらう「解説を見る」ボタンを付ける（[#168](https://github.com/uchi-stock/toio-Racing-Lab/issues/168)） ([cb052aa](https://github.com/uchi-stock/toio-Racing-Lab/commit/cb052aa81338f0e6e17b0f60c351c86835f15ce1))

# [1.99.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.98.1...v1.99.0) (2026-12-26)


### Features

* **toio:** 左右モーターの低速操作・電池表示・安全停止と共通の位置データ形を加える（[#40](https://github.com/uchi-stock/toio-Racing-Lab/issues/40)・[#174](https://github.com/uchi-stock/toio-Racing-Lab/issues/174)） ([#584](https://github.com/uchi-stock/toio-Racing-Lab/issues/584)) ([cbfc2cd](https://github.com/uchi-stock/toio-Racing-Lab/commit/cbfc2cd9e3898dc1190ebb06809e7faf8a534861))

## [1.98.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.98.0...v1.98.1) (2026-12-26)


### Bug Fixes

* **api:** 報酬設定racing_lineを本番Lambdaへ配備し、配布物変更でデプロイが起動するようにする（[#581](https://github.com/uchi-stock/toio-Racing-Lab/issues/581)） ([#582](https://github.com/uchi-stock/toio-Racing-Lab/issues/582)) ([4d9a894](https://github.com/uchi-stock/toio-Racing-Lab/commit/4d9a89449a4b84c167b0f04b3d277159942e0982))

# [1.98.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.97.0...v1.98.0) (2026-12-26)


### Features

* **vehicle:** 走行制約を追加し、各コース・モデルをv9・k2で測り直す（[#563](https://github.com/uchi-stock/toio-Racing-Lab/issues/563)） ([#579](https://github.com/uchi-stock/toio-Racing-Lab/issues/579)) ([92600bc](https://github.com/uchi-stock/toio-Racing-Lab/commit/92600bc124abe451340365790d3a48a8a20b90e8))

# [1.97.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.96.1...v1.97.0) (2026-12-26)


### Features

* **preview:** 「アーカイブ（オーバル・教習所）を見る」のカッコ部分を削除する（[#574](https://github.com/uchi-stock/toio-Racing-Lab/issues/574)） ([#576](https://github.com/uchi-stock/toio-Racing-Lab/issues/576)) ([72b76f5](https://github.com/uchi-stock/toio-Racing-Lab/commit/72b76f5a06fb6985bf5e5c86f0b29c4887fe1f45))
* **preview:** 下部タブがあるためプレビュー中の走行履歴リンクを削除する（[#575](https://github.com/uchi-stock/toio-Racing-Lab/issues/575)） ([#577](https://github.com/uchi-stock/toio-Racing-Lab/issues/577)) ([31d36c8](https://github.com/uchi-stock/toio-Racing-Lab/commit/31d36c832b40df2b1000fa4b8c009cfec7de4bc1))

## [1.96.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.96.0...v1.96.1) (2026-12-26)


### Bug Fixes

* **pwa:** 更新通知の枠の幅を広げて文言の改行を減らす（[#569](https://github.com/uchi-stock/toio-Racing-Lab/issues/569)） ([#572](https://github.com/uchi-stock/toio-Racing-Lab/issues/572)) ([c92dace](https://github.com/uchi-stock/toio-Racing-Lab/commit/c92dace6f14bf0a56410dd41c5a75aa6727849ea))

# [1.96.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.95.0...v1.96.0) (2026-12-26)


### Features

* **ui,info:** タップ領域を44pxに統一し情報画面にアンカーチップと印刷カードの折りたたみを入れる（[#495](https://github.com/uchi-stock/toio-Racing-Lab/issues/495)・[#496](https://github.com/uchi-stock/toio-Racing-Lab/issues/496)） ([#568](https://github.com/uchi-stock/toio-Racing-Lab/issues/568)) ([72be6bd](https://github.com/uchi-stock/toio-Racing-Lab/commit/72be6bd55331ec14e0312421550756bbedf38eb8))

# [1.95.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.94.0...v1.95.0) (2026-12-26)


### Features

* **reward:** アウト・イン・アウト用のパラメーター（racing_line・edge_start）を足す（[#561](https://github.com/uchi-stock/toio-Racing-Lab/issues/561)） ([#562](https://github.com/uchi-stock/toio-Racing-Lab/issues/562)) ([dec0597](https://github.com/uchi-stock/toio-Racing-Lab/commit/dec05975f609c252ca1eb770b82eedaecf483d44))

# [1.94.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.93.0...v1.94.0) (2026-12-26)


### Features

* **train,preview:** 選択肢のℹ️・報酬スライダーとシーク操作をスマホで正確に操作しやすくする（[#486](https://github.com/uchi-stock/toio-Racing-Lab/issues/486)・[#494](https://github.com/uchi-stock/toio-Racing-Lab/issues/494)） ([#564](https://github.com/uchi-stock/toio-Racing-Lab/issues/564)) ([c995438](https://github.com/uchi-stock/toio-Racing-Lab/commit/c9954386d686c80583c1fe973b6de7b12af736ae))

# [1.93.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.92.0...v1.93.0) (2026-12-26)


### Features

* **preview:** 開始・停止ボタンを再生スピード調整の並びの左端に配置する（[#554](https://github.com/uchi-stock/toio-Racing-Lab/issues/554)） ([#556](https://github.com/uchi-stock/toio-Racing-Lab/issues/556)) ([b5b6de0](https://github.com/uchi-stock/toio-Racing-Lab/commit/b5b6de063616581aa7a8699c2ac556e4b46e4ab9))

# [1.92.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.91.0...v1.92.0) (2026-12-26)


### Features

* **train:** 続き学習の候補を比較して選べるシートと、引き継ぎ差分・取り消しの表示を追加する（[#484](https://github.com/uchi-stock/toio-Racing-Lab/issues/484)・[#485](https://github.com/uchi-stock/toio-Racing-Lab/issues/485)） ([#552](https://github.com/uchi-stock/toio-Racing-Lab/issues/552)) ([b3a6a0d](https://github.com/uchi-stock/toio-Racing-Lab/commit/b3a6a0deb1b3ef2d7e74150392f6fc21d01dbec3))

# [1.91.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.90.0...v1.91.0) (2026-12-26)


### Features

* **preview:** 筑波サーキットをメインのコース選択で選べるようにする（[#538](https://github.com/uchi-stock/toio-Racing-Lab/issues/538)） ([#549](https://github.com/uchi-stock/toio-Racing-Lab/issues/549)) ([bdc862d](https://github.com/uchi-stock/toio-Racing-Lab/commit/bdc862d7a52854573321cddc9f45677b09c1b3a0))

# [1.90.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.89.1...v1.90.0) (2026-12-26)


### Features

* **results,preview:** 走行履歴の表で合計列まで見切れずモデル名を読みやすくし、モデルボタンに成績と未計測バッジを出す（[#483](https://github.com/uchi-stock/toio-Racing-Lab/issues/483)・[#493](https://github.com/uchi-stock/toio-Racing-Lab/issues/493)） ([#547](https://github.com/uchi-stock/toio-Racing-Lab/issues/547)) ([20d81da](https://github.com/uchi-stock/toio-Racing-Lab/commit/20d81da3e7719b1c5c6c03dd0a0fd413d5e4495e))

## [1.89.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.89.0...v1.89.1) (2026-12-26)


### Bug Fixes

* **preview:** 一時停止ボタンをコースに重ねず盤面の下に置く（[#526](https://github.com/uchi-stock/toio-Racing-Lab/issues/526)） ([#548](https://github.com/uchi-stock/toio-Racing-Lab/issues/548)) ([0f4bbf5](https://github.com/uchi-stock/toio-Racing-Lab/commit/0f4bbf59a0eb79e1c8df890db4f8ad911c1ce9b0))

# [1.89.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.88.0...v1.89.0) (2026-12-26)


### Features

* **results,print:** 走行履歴をもっと見る・順位表示にし印刷物チェックへ選択中コースを引き継ぐ（[#490](https://github.com/uchi-stock/toio-Racing-Lab/issues/490)・[#491](https://github.com/uchi-stock/toio-Racing-Lab/issues/491)） ([#545](https://github.com/uchi-stock/toio-Racing-Lab/issues/545)) ([fcf7b53](https://github.com/uchi-stock/toio-Racing-Lab/commit/fcf7b53a31f75a7f17b517ad552a992972b4bddd))

# [1.88.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.87.1...v1.88.0) (2026-12-26)


### Features

* **ui:** コース境界の紅白ラインを倍くらいに太くする（[#539](https://github.com/uchi-stock/toio-Racing-Lab/issues/539)） ([#541](https://github.com/uchi-stock/toio-Racing-Lab/issues/541)) ([b581717](https://github.com/uchi-stock/toio-Racing-Lab/commit/b58171770a540e630f82009defc1808c75594add))

## [1.87.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.87.0...v1.87.1) (2026-12-26)


### Bug Fixes

* **kart:** 筑波サーキットは印刷PDFとPPO計測がそろうまでコース選択などに出さない（[#530](https://github.com/uchi-stock/toio-Racing-Lab/issues/530)） ([#537](https://github.com/uchi-stock/toio-Racing-Lab/issues/537)) ([52d7f94](https://github.com/uchi-stock/toio-Racing-Lab/commit/52d7f94b5e7587dcdbc80b185f6bc915b15eaaf1))

# [1.87.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.86.2...v1.87.0) (2026-12-26)


### Features

* **ui:** ログイン状態を文字とドットで分かるようにし、十字路は一時停止から始める（[#488](https://github.com/uchi-stock/toio-Racing-Lab/issues/488)・[#489](https://github.com/uchi-stock/toio-Racing-Lab/issues/489)） ([#533](https://github.com/uchi-stock/toio-Racing-Lab/issues/533)) ([a50a6e9](https://github.com/uchi-stock/toio-Racing-Lab/commit/a50a6e9c303d199772d25019427b3a90c01d6a2a))

## [1.86.2](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.86.1...v1.86.2) (2026-12-26)


### Bug Fixes

* **print:** 筑波サーキットの印刷PDFを追加し、富士スピードウェイの印刷カードを復元する（[#527](https://github.com/uchi-stock/toio-Racing-Lab/issues/527)） ([#531](https://github.com/uchi-stock/toio-Racing-Lab/issues/531)) ([4b7f447](https://github.com/uchi-stock/toio-Racing-Lab/commit/4b7f447dee71ba66f02c55c3e2f4419d6e88c35e))

## [1.86.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.86.0...v1.86.1) (2026-12-26)


### Bug Fixes

* **preview:** スクロール時にコースの絵が拡大縮小しないよう盤面の大きさを固定する（[#528](https://github.com/uchi-stock/toio-Racing-Lab/issues/528)） ([#534](https://github.com/uchi-stock/toio-Racing-Lab/issues/534)) ([97352ae](https://github.com/uchi-stock/toio-Racing-Lab/commit/97352ae801ca4e95806dd175bb4d442737502d7c))

# [1.86.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.85.0...v1.86.0) (2026-12-26)


### Features

* **play,toio:** 手動運転を1画面構成にし、接続できないiPhoneへURLコピーと移行手順を案内する ([#525](https://github.com/uchi-stock/toio-Racing-Lab/issues/525)) ([c1bc105](https://github.com/uchi-stock/toio-Racing-Lab/commit/c1bc105bc930dccee761d3db7e252ea77f8485bd))

# [1.85.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.84.1...v1.85.0) (2026-12-26)


### Features

* **results:** 走行履歴の見出しを「筑波／サーキット」に改行する（[#521](https://github.com/uchi-stock/toio-Racing-Lab/issues/521)） ([#523](https://github.com/uchi-stock/toio-Racing-Lab/issues/523)) ([01924a6](https://github.com/uchi-stock/toio-Racing-Lab/commit/01924a639e3ad80f2174235c475ce1b69a26df66))
* **train,maze:** 学習の開始操作と迷路の再生操作を画面下部に固定表示する（[#478](https://github.com/uchi-stock/toio-Racing-Lab/issues/478)・[#482](https://github.com/uchi-stock/toio-Racing-Lab/issues/482)） ([#522](https://github.com/uchi-stock/toio-Racing-Lab/issues/522)) ([3f43f36](https://github.com/uchi-stock/toio-Racing-Lab/commit/3f43f36d18d782c95ad0a049caa27cbba912e56c))

## [1.84.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.84.0...v1.84.1) (2026-12-26)


### Bug Fixes

* **preview:** 切替中は旧走行を再生せず読み込み中表示にし、盤面とタブを固定して走行を見ながら切り替えられるようにする（[#477](https://github.com/uchi-stock/toio-Racing-Lab/issues/477)・[#487](https://github.com/uchi-stock/toio-Racing-Lab/issues/487)） ([#518](https://github.com/uchi-stock/toio-Racing-Lab/issues/518)) ([ee7e09f](https://github.com/uchi-stock/toio-Racing-Lab/commit/ee7e09f8dfc4947e4156ac92bb9f7d2c04519c27))

# [1.84.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.83.0...v1.84.0) (2026-12-26)


### Features

* **print:** 家庭用プリンターで印刷して遊べるよう、開発用マット用のCMYのみの印刷PDFを作る（[#509](https://github.com/uchi-stock/toio-Racing-Lab/issues/509)） ([#513](https://github.com/uchi-stock/toio-Racing-Lab/issues/513)) ([07129e4](https://github.com/uchi-stock/toio-Racing-Lab/commit/07129e48d20dc2c5bf5c76431a339c3a9b334aa6))

# [1.83.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.82.0...v1.83.0) (2026-12-26)


### Features

* **info:** 印刷用PDFを新規タブで開き、鈴鹿南コースを追加する（[#510](https://github.com/uchi-stock/toio-Racing-Lab/issues/510)） ([#514](https://github.com/uchi-stock/toio-Racing-Lab/issues/514)) ([5b46c67](https://github.com/uchi-stock/toio-Racing-Lab/commit/5b46c67de7b7cf14b43afb3972740fafb2b318d8))

# [1.82.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.81.0...v1.82.0) (2026-12-26)


### Features

* **kart:** コース集に筑波サーキット（コース2000）を足し、候補表の数値を更新する（[#506](https://github.com/uchi-stock/toio-Racing-Lab/issues/506)） ([#507](https://github.com/uchi-stock/toio-Racing-Lab/issues/507)) ([5d7e8e2](https://github.com/uchi-stock/toio-Racing-Lab/commit/5d7e8e2674426855be22984a6b4b69f049a1273c))

# [1.81.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.80.1...v1.81.0) (2026-12-26)


### Features

* **ui:** CSSも共通テーマ（dev-standards）を踏襲する ([#508](https://github.com/uchi-stock/toio-Racing-Lab/issues/508)) ([7e01d52](https://github.com/uchi-stock/toio-Racing-Lab/commit/7e01d52b8382abd6bb072eb875daec7bc0e37933))

## [1.80.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.80.0...v1.80.1) (2026-12-26)


### Bug Fixes

* **pwa:** 更新ボタンの幅を広げ文言を「更新」に短縮する ([#502](https://github.com/uchi-stock/toio-Racing-Lab/issues/502)) ([6d0bb24](https://github.com/uchi-stock/toio-Racing-Lab/commit/6d0bb2468837aa28f415651a4a0b2d55975b1d74))

# [1.80.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.79.1...v1.80.0) (2026-12-26)


### Features

* **ui:** フォントをかるたと同じ丸みのあるものにする ([#501](https://github.com/uchi-stock/toio-Racing-Lab/issues/501)) ([6dcf51d](https://github.com/uchi-stock/toio-Racing-Lab/commit/6dcf51d0b2d6b723c5a39d7db9f96c8a87e85278)), closes [#498](https://github.com/uchi-stock/toio-Racing-Lab/issues/498)

## [1.79.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.79.0...v1.79.1) (2026-12-26)


### Bug Fixes

* **pwa:** 結果URLへビルド時刻を付け古い未計測表示を残さない ([#473](https://github.com/uchi-stock/toio-Racing-Lab/issues/473)) ([4786cda](https://github.com/uchi-stock/toio-Racing-Lab/commit/4786cda3d95da21e87a81acc01c26bd03351fbdd)), closes [#471](https://github.com/uchi-stock/toio-Racing-Lab/issues/471)

# [1.79.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.78.0...v1.79.0) (2026-12-26)


### Features

* **train:** 学習結果のシミュレーターをプレビューと同じコースにする ([#480](https://github.com/uchi-stock/toio-Racing-Lab/issues/480)) ([7a3e271](https://github.com/uchi-stock/toio-Racing-Lab/commit/7a3e271b39b6ffa38ef83e13ae3adce365d96e2c)), closes [#476](https://github.com/uchi-stock/toio-Racing-Lab/issues/476)

# [1.78.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.77.0...v1.78.0) (2026-12-26)


### Features

* **ui:** 走行履歴のモデルからアーカイブの表記を削除する ([#474](https://github.com/uchi-stock/toio-Racing-Lab/issues/474)) ([791db79](https://github.com/uchi-stock/toio-Racing-Lab/commit/791db79d432432ff5a0099622f09e362867c4627)), closes [#472](https://github.com/uchi-stock/toio-Racing-Lab/issues/472)

# [1.77.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.76.0...v1.77.0) (2026-12-26)


### Features

* **results:** v8の未計測PPO17件を計測して数値を埋める ([#469](https://github.com/uchi-stock/toio-Racing-Lab/issues/469)) ([9a9ee83](https://github.com/uchi-stock/toio-Racing-Lab/commit/9a9ee8364d08eaac979ff66b5a4a2bfbd81f16f1))

# [1.76.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.75.0...v1.76.0) (2026-12-26)


### Features

* **preview:** AI最速ボタンはモデル名にし遷移せずプレビュー画面で再生する ([#466](https://github.com/uchi-stock/toio-Racing-Lab/issues/466)) ([83f56ee](https://github.com/uchi-stock/toio-Racing-Lab/commit/83f56ee396641358667e10ec061b738d7cb9d5b2)), closes [#464](https://github.com/uchi-stock/toio-Racing-Lab/issues/464)

# [1.75.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.74.0...v1.75.0) (2026-12-26)


### Features

* **ui:** アーカイブ過去モデルのリンクを削除し走行履歴をその場所へ移す ([#463](https://github.com/uchi-stock/toio-Racing-Lab/issues/463)) ([1af77e4](https://github.com/uchi-stock/toio-Racing-Lab/commit/1af77e43e63d31c1a8ffff433332b20050d79ef3)), closes [#462](https://github.com/uchi-stock/toio-Racing-Lab/issues/462)

# [1.74.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.73.0...v1.74.0) (2026-12-26)


### Features

* **preview:** オーバルをアーカイブへ移し、鈴鹿南コースをメインに追加する ([#456](https://github.com/uchi-stock/toio-Racing-Lab/issues/456)) ([91937a6](https://github.com/uchi-stock/toio-Racing-Lab/commit/91937a689e0205f1625c2bf742564047920b77c5)), closes [#452](https://github.com/uchi-stock/toio-Racing-Lab/issues/452) [#448](https://github.com/uchi-stock/toio-Racing-Lab/issues/448)
* **ui:** コース名を「〜風」でなく言い切りにし、走行履歴の見出しは改行して幅を抑える ([#453](https://github.com/uchi-stock/toio-Racing-Lab/issues/453)) ([6f6fa60](https://github.com/uchi-stock/toio-Racing-Lab/commit/6f6fa601a5d0ecfa5d0cbbadd925f34151a913a9)), closes [#448](https://github.com/uchi-stock/toio-Racing-Lab/issues/448) [#452](https://github.com/uchi-stock/toio-Racing-Lab/issues/452)

# [1.73.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.72.0...v1.73.0) (2026-12-26)


### Features

* **maze:** ブロックを半分の大きさで統一し、滑らかな実走行の動きにする ([#458](https://github.com/uchi-stock/toio-Racing-Lab/issues/458)) ([458ee98](https://github.com/uchi-stock/toio-Racing-Lab/commit/458ee98342536498563bf2a5d7b7ba80f05ae523)), closes [#457](https://github.com/uchi-stock/toio-Racing-Lab/issues/457)

# [1.72.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.71.0...v1.72.0) (2026-12-26)


### Features

* **ui:** 走行履歴の日時は日付と時刻で改行して表示する ([#454](https://github.com/uchi-stock/toio-Racing-Lab/issues/454)) ([02b1a88](https://github.com/uchi-stock/toio-Racing-Lab/commit/02b1a88bf379742685d50be04c384a47de16847e))

# [1.71.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.70.0...v1.71.0) (2026-12-25)


### Features

* **maze:** 迷路の壁の厚さを通路の半分にする ([#443](https://github.com/uchi-stock/toio-Racing-Lab/issues/443)) ([b6dfcc9](https://github.com/uchi-stock/toio-Racing-Lab/commit/b6dfcc96845c5f4c013aef48f076a14677784736))

# [1.70.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.69.0...v1.70.0) (2026-12-25)


### Features

* **ui:** 走行結果を走行履歴に改名し、アーカイブ欄を削除して版のボタンを最下部へ移す ([#442](https://github.com/uchi-stock/toio-Racing-Lab/issues/442)) ([2f40584](https://github.com/uchi-stock/toio-Racing-Lab/commit/2f4058482ad68619e1e5951631afa436fb1374cc))

# [1.69.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.68.0...v1.69.0) (2026-12-25)


### Features

* **maze:** 印刷した迷路と条件プログラムで自動走行する迷路モードを追加する ([#434](https://github.com/uchi-stock/toio-Racing-Lab/issues/434)) ([9484baf](https://github.com/uchi-stock/toio-Racing-Lab/commit/9484bafb2098a46ac60d49934a1df084dbb3dd43))

# [1.68.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.67.1...v1.68.0) (2026-12-25)


### Features

* **ui:** ログイン前アバターと走行結果の統合・アーカイブ化 ([a50faae](https://github.com/uchi-stock/toio-Racing-Lab/commit/a50faae1fd881448b83db7eac1066c7c1b256952)), closes [#430](https://github.com/uchi-stock/toio-Racing-Lab/issues/430) [#431](https://github.com/uchi-stock/toio-Racing-Lab/issues/431) [#432](https://github.com/uchi-stock/toio-Racing-Lab/issues/432)

## [1.67.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.67.0...v1.67.1) (2026-12-25)


### Bug Fixes

* **cd:** 公開後の確認で、Googleログインの部品の外部通信の打ち切りを許し、アイコンの公開も確かめる ([4786036](https://github.com/uchi-stock/toio-Racing-Lab/commit/4786036e408376cf82d753a8b9ef15cb60ae4cdf)), closes [#424](https://github.com/uchi-stock/toio-Racing-Lab/issues/424)

# [1.67.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.66.0...v1.67.0) (2026-12-25)


### Features

* **frontend:** アプリアイコンとファビコンを、toioの走行写真に差し替える ([#422](https://github.com/uchi-stock/toio-Racing-Lab/issues/422)) ([b292a06](https://github.com/uchi-stock/toio-Racing-Lab/commit/b292a06c4ed3a9e8eefffde0f719097f4dfc79ae)), closes [#1e2128](https://github.com/uchi-stock/toio-Racing-Lab/issues/1e2128) [#421](https://github.com/uchi-stock/toio-Racing-Lab/issues/421)

# [1.66.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.65.1...v1.66.0) (2026-12-24)


### Features

* **train:** 学習画面の上の説明を、ℹ️から開くモーダルにする ([#410](https://github.com/uchi-stock/toio-Racing-Lab/issues/410)) ([591c064](https://github.com/uchi-stock/toio-Racing-Lab/commit/591c0642776c54f2d6071336e5a5a0f2ef34d22b)), closes [#337](https://github.com/uchi-stock/toio-Racing-Lab/issues/337)

## [1.65.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.65.0...v1.65.1) (2026-12-24)


### Bug Fixes

* **train:** 「難しい」のカードの絵を、ヘアピンと左右カーブが見える形に作り直す ([#408](https://github.com/uchi-stock/toio-Racing-Lab/issues/408)) ([15005c3](https://github.com/uchi-stock/toio-Racing-Lab/commit/15005c3f8b68799ea7404cfc8ba9ae43e21d5e31))

# [1.65.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.64.0...v1.65.0) (2026-12-24)


### Features

* **train:** 学習を始める前に、似た過去の結果と、同じ設定の注意を出す ([#403](https://github.com/uchi-stock/toio-Racing-Lab/issues/403)) ([1bc8e07](https://github.com/uchi-stock/toio-Racing-Lab/commit/1bc8e07f408d1153f900da64c4096c823e9bf569)), closes [#335](https://github.com/uchi-stock/toio-Racing-Lab/issues/335)

# [1.64.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.63.0...v1.64.0) (2026-12-24)


### Features

* **train:** 学習コースの選択肢を、ふつう・難しい・最難の三択にまとめる ([#401](https://github.com/uchi-stock/toio-Racing-Lab/issues/401)) ([ddaa2dd](https://github.com/uchi-stock/toio-Racing-Lab/commit/ddaa2ddea753b7c8d5c785b95c0a6e53fd8490cc)), closes [#335](https://github.com/uchi-stock/toio-Racing-Lab/issues/335)

# [1.63.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.62.0...v1.63.0) (2026-12-24)


### Features

* **preview:** コース選択の下にアーカイブを置き、教習所と鈴鹿南コース風を選べるようにする ([#395](https://github.com/uchi-stock/toio-Racing-Lab/issues/395)) ([ca9d549](https://github.com/uchi-stock/toio-Racing-Lab/commit/ca9d54942362b605b117421715172be969dc817e)), closes [#333](https://github.com/uchi-stock/toio-Racing-Lab/issues/333)

# [1.62.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.61.0...v1.62.0) (2026-12-24)


### Features

* **results:** 標準の固定コースを、オーバル・富士・鈴鹿サーキット風（v8）にする ([#391](https://github.com/uchi-stock/toio-Racing-Lab/issues/391)) ([dacfd92](https://github.com/uchi-stock/toio-Racing-Lab/commit/dacfd92b8e546f3a6166bab52da814b5544f0455)), closes [#339](https://github.com/uchi-stock/toio-Racing-Lab/issues/339)

# [1.61.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.60.0...v1.61.0) (2026-12-24)


### Features

* **train:** 学習の選択肢に、ℹ️の解説のモーダルを足す ([#387](https://github.com/uchi-stock/toio-Racing-Lab/issues/387)) ([b6d6bf9](https://github.com/uchi-stock/toio-Racing-Lab/commit/b6d6bf98f9bdf19e22b614157b90f8b31981daa2)), closes [#334](https://github.com/uchi-stock/toio-Racing-Lab/issues/334)

# [1.60.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.59.2...v1.60.0) (2026-12-24)


### Features

* **urban:** 公道モード第2弾（十字路1つと、進路の選択） ([#381](https://github.com/uchi-stock/toio-Racing-Lab/issues/381)) ([ea9d825](https://github.com/uchi-stock/toio-Racing-Lab/commit/ea9d8251a3771f7b1e506addde3c24d54e726c96))

## [1.59.2](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.59.1...v1.59.2) (2026-12-24)


### Bug Fixes

* **usage:** 利用回数の保存値が形の違うJSONでも例外や上限超過にならないようにする ([#383](https://github.com/uchi-stock/toio-Racing-Lab/issues/383)) ([2dabff0](https://github.com/uchi-stock/toio-Racing-Lab/commit/2dabff03e8b0c2bfa442a4de9bd5612ac8090d14)), closes [#382](https://github.com/uchi-stock/toio-Racing-Lab/issues/382)

## [1.59.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.59.0...v1.59.1) (2026-12-24)


### Bug Fixes

* **frontend:** 日時が空の結果を、日時の並べ替えで末尾にする（[#374](https://github.com/uchi-stock/toio-Racing-Lab/issues/374)） ([#375](https://github.com/uchi-stock/toio-Racing-Lab/issues/375)) ([c6abf8d](https://github.com/uchi-stock/toio-Racing-Lab/commit/c6abf8d372ed0cd2be9fc60cf6a12e86f474c563))

# [1.59.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.58.1...v1.59.0) (2026-12-24)


### Features

* 鈴鹿風の学習用コースを、新しい難易度「最難」（expert）として通す ([#359](https://github.com/uchi-stock/toio-Racing-Lab/issues/359)) ([#372](https://github.com/uchi-stock/toio-Racing-Lab/issues/372)) ([cbf80b9](https://github.com/uchi-stock/toio-Racing-Lab/commit/cbf80b9e356ce9359bb2a25e25e4eb126025728c))

## [1.58.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.58.0...v1.58.1) (2026-12-24)


### Bug Fixes

* **ci:** ログイン後の確認で、走行結果を日時の新しい順に開く ([#370](https://github.com/uchi-stock/toio-Racing-Lab/issues/370)) ([0a5283c](https://github.com/uchi-stock/toio-Racing-Lab/commit/0a5283c638df4859a460c8d1c3387076d10742e4)), closes [#342](https://github.com/uchi-stock/toio-Racing-Lab/issues/342) [#369](https://github.com/uchi-stock/toio-Racing-Lab/issues/369)

# [1.58.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.57.1...v1.58.0) (2026-12-24)


### Features

* **generator:** 鈴鹿風の形に、合格の基準と、評価の公平さの検証を足す ([#365](https://github.com/uchi-stock/toio-Racing-Lab/issues/365)) ([f8e4a1c](https://github.com/uchi-stock/toio-Racing-Lab/commit/f8e4a1cee265ef214d954ac8a7d58a1e327f16df))

## [1.57.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.57.0...v1.57.1) (2026-12-24)


### Bug Fixes

* **ci:** 公開後の確認で、並べ替えボタンの数を決め打ちしない ([#363](https://github.com/uchi-stock/toio-Racing-Lab/issues/363)) ([fa8f5e2](https://github.com/uchi-stock/toio-Racing-Lab/commit/fa8f5e2ef30c579036c7b01c52a9b225f7d9de97)), closes [#342](https://github.com/uchi-stock/toio-Racing-Lab/issues/342) [#362](https://github.com/uchi-stock/toio-Racing-Lab/issues/362)

# [1.57.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.56.0...v1.57.0) (2026-12-24)


### Features

* **generator:** 学習用コース生成に鈴鹿風の形（suzuka_like）を足す ([#360](https://github.com/uchi-stock/toio-Racing-Lab/issues/360)) ([2033cb4](https://github.com/uchi-stock/toio-Racing-Lab/commit/2033cb4972bc001182c82b599cbb358da9846652)), closes [#357](https://github.com/uchi-stock/toio-Racing-Lab/issues/357)

# [1.56.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.55.0...v1.56.0) (2026-12-24)


### Features

* **ci:** ラベルを付けたイシューへ、Claudeが自動で着手する仕組みを入れる ([#354](https://github.com/uchi-stock/toio-Racing-Lab/issues/354)) ([ff7653e](https://github.com/uchi-stock/toio-Racing-Lab/commit/ff7653e827dcb44e72e2c1a760e1f281e5a4d0c3)), closes [#351](https://github.com/uchi-stock/toio-Racing-Lab/issues/351)

# [1.55.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.54.0...v1.55.0) (2026-12-24)


### Features

* **ci:** 開発共通の [@claude](https://github.com/claude) 応答を導入する ([#345](https://github.com/uchi-stock/toio-Racing-Lab/issues/345)) ([447b3f4](https://github.com/uchi-stock/toio-Racing-Lab/commit/447b3f4f935a160d589fc92567c67252ab8394ae)), closes [#344](https://github.com/uchi-stock/toio-Racing-Lab/issues/344) [#344](https://github.com/uchi-stock/toio-Racing-Lab/issues/344)

# [1.54.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.53.0...v1.54.0) (2026-12-24)


### Features

* **generator:** 学習用コース生成に教習所風（driving_school_like）を追加し、難易度「難しい」に混ぜる ([#309](https://github.com/uchi-stock/toio-Racing-Lab/issues/309)) ([3a7cbf9](https://github.com/uchi-stock/toio-Racing-Lab/commit/3a7cbf92bf669371f655aaf221439aea5b4cd003)), closes [#297](https://github.com/uchi-stock/toio-Racing-Lab/issues/297)

# [1.53.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.52.0...v1.53.0) (2026-12-23)


### Features

* **urban:** 公道モードの第1弾として、信号機が1つの一本道を走る画面を足す ([#331](https://github.com/uchi-stock/toio-Racing-Lab/issues/331)) ([295f99f](https://github.com/uchi-stock/toio-Racing-Lab/commit/295f99fe2b8d166174f104ca004a2162e29124fe)), closes [#172](https://github.com/uchi-stock/toio-Racing-Lab/issues/172)

# [1.52.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.51.1...v1.52.0) (2026-12-23)


### Features

* **kart-courses:** 鈴鹿サーキット（レーシングコース）風を、コース集に足す ([#327](https://github.com/uchi-stock/toio-Racing-Lab/issues/327)) ([56dc2a3](https://github.com/uchi-stock/toio-Racing-Lab/commit/56dc2a31cdb0baf551550f706b6f0a3d874f4140)), closes [#80](https://github.com/uchi-stock/toio-Racing-Lab/issues/80)

## [1.51.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.51.0...v1.51.1) (2026-12-23)


### Bug Fixes

* **frontend:** モーダルのEscを、画面に出た時点から受け付ける（まれなE2E失敗の対策） ([#326](https://github.com/uchi-stock/toio-Racing-Lab/issues/326)) ([12b8d67](https://github.com/uchi-stock/toio-Racing-Lab/commit/12b8d6729935073bf4a8bd21065e4cbfd697e9cb)), closes [#270](https://github.com/uchi-stock/toio-Racing-Lab/issues/270)

# [1.51.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.50.2...v1.51.0) (2026-12-23)


### Features

* **infra:** 新しいバージョンが出るたびに、公開のあとで、ログイン後の確認を動かす ([#323](https://github.com/uchi-stock/toio-Racing-Lab/issues/323)) ([da8d341](https://github.com/uchi-stock/toio-Racing-Lab/commit/da8d3414adb711c387fcd93ef3d6c7e67a97d4ac)), closes [#54](https://github.com/uchi-stock/toio-Racing-Lab/issues/54)

## [1.50.2](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.50.1...v1.50.2) (2026-12-23)


### Bug Fixes

* **infra:** ログイン後の確認で、自分の学習の印が出るまで待ってから数える ([#320](https://github.com/uchi-stock/toio-Racing-Lab/issues/320)) ([c6f992d](https://github.com/uchi-stock/toio-Racing-Lab/commit/c6f992d97560ab1cf3e348e4ec446bcd21886be3)), closes [#319](https://github.com/uchi-stock/toio-Racing-Lab/issues/319) [#54](https://github.com/uchi-stock/toio-Racing-Lab/issues/54)

## [1.50.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.50.0...v1.50.1) (2026-12-23)


### Bug Fixes

* **infra:** 公開後の確認で、Googleの部品（gsi/）の通信の中断を、失敗に数えない ([#317](https://github.com/uchi-stock/toio-Racing-Lab/issues/317)) ([b58fe20](https://github.com/uchi-stock/toio-Racing-Lab/commit/b58fe205907c545521794e7be77c53f69b683ddd)), closes [#316](https://github.com/uchi-stock/toio-Racing-Lab/issues/316)

# [1.50.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.49.0...v1.50.0) (2026-12-23)


### Features

* **infra:** ログイン後の流れを、ブラウザで通す確認を足す（[#54](https://github.com/uchi-stock/toio-Racing-Lab/issues/54) 段階3） ([#311](https://github.com/uchi-stock/toio-Racing-Lab/issues/311)) ([c12f40c](https://github.com/uchi-stock/toio-Racing-Lab/commit/c12f40ca184645ccefb852f2d73ed2ec19130baa))

# [1.49.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.48.1...v1.49.0) (2026-12-23)


### Features

* **login:** アイコンをGoogleの写真にし、利用記録に名前・メールを残す ([#312](https://github.com/uchi-stock/toio-Racing-Lab/issues/312)) ([9702f95](https://github.com/uchi-stock/toio-Racing-Lab/commit/9702f95b7414fd81b0354a35d24cecf41adbd643)), closes [#273](https://github.com/uchi-stock/toio-Racing-Lab/issues/273)

## [1.48.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.48.0...v1.48.1) (2026-12-23)


### Bug Fixes

* **infra:** 確認用の鍵を、標準出力へ出さない設計に直す（CodeQLの指摘） ([#304](https://github.com/uchi-stock/toio-Racing-Lab/issues/304)) ([d34ebec](https://github.com/uchi-stock/toio-Racing-Lab/commit/d34ebec7b1f9f5b00997128149a3dbc618fa7b50)), closes [#54](https://github.com/uchi-stock/toio-Racing-Lab/issues/54)

# [1.48.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.47.0...v1.48.0) (2026-12-23)


### Features

* **infra:** 確認用の使い捨ての署名の鍵と、確認用の利用者の券を作る（[#54](https://github.com/uchi-stock/toio-Racing-Lab/issues/54) 段階2） ([#301](https://github.com/uchi-stock/toio-Racing-Lab/issues/301)) ([75d618b](https://github.com/uchi-stock/toio-Racing-Lab/commit/75d618b79f43e164a4b784fb0ee34e2e5fca0e30))

# [1.47.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.46.0...v1.47.0) (2026-12-23)


### Features

* **infra:** ログイン後の自動確認のための、確認専用の系統を定義する（段階1） ([#299](https://github.com/uchi-stock/toio-Racing-Lab/issues/299)) ([1f99316](https://github.com/uchi-stock/toio-Racing-Lab/commit/1f99316a585cbe61f237fa41017ce1f8aa0ac72b)), closes [#54](https://github.com/uchi-stock/toio-Racing-Lab/issues/54)

# [1.46.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.45.0...v1.46.0) (2026-12-23)


### Features

* 規則を直す方式（lookahead_speed_residual）を追加し、1回目の学習結果を登録（[#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171)） ([#296](https://github.com/uchi-stock/toio-Racing-Lab/issues/296)) ([6a0056d](https://github.com/uchi-stock/toio-Racing-Lab/commit/6a0056d7570ba81eaab0c6bf8a59991aaa0c4f93))

# [1.45.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.44.0...v1.45.0) (2026-12-23)


### Features

* **app:** コース集（鈴鹿サーキット南コース風）を、プレビュー・手動運転・走行結果・印刷で選べるようにする ([#294](https://github.com/uchi-stock/toio-Racing-Lab/issues/294)) ([ee4db5d](https://github.com/uchi-stock/toio-Racing-Lab/commit/ee4db5d608730ae51e10c47c6c079ce633c5dcb3)), closes [#63](https://github.com/uchi-stock/toio-Racing-Lab/issues/63)

# [1.44.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.43.0...v1.44.0) (2026-12-23)


### Features

* **kart:** 国内のカートコース集の土台（鈴鹿サーキット南コース風・A3・印刷PDF・作り方の記録）を作る ([#291](https://github.com/uchi-stock/toio-Racing-Lab/issues/291)) ([c1c760f](https://github.com/uchi-stock/toio-Racing-Lab/commit/c1c760f53afec41d7521ba38ef5c6d6040a043e1)), closes [#63](https://github.com/uchi-stock/toio-Racing-Lab/issues/63)

# [1.43.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.42.1...v1.43.0) (2026-12-23)


### Features

* 先読み方式（lookahead・lookahead_speed）を、学習画面と結果画面で扱えるようにする（[#287](https://github.com/uchi-stock/toio-Racing-Lab/issues/287)） ([#288](https://github.com/uchi-stock/toio-Racing-Lab/issues/288)) ([c2985ea](https://github.com/uchi-stock/toio-Racing-Lab/commit/c2985ea936c6edffcb15ffb769d03980d3f19207)), closes [#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171)

## [1.42.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.42.0...v1.42.1) (2026-12-23)


### Bug Fixes

* **environment:** コースを生成できないシードは、その学習の間、使わない（[#283](https://github.com/uchi-stock/toio-Racing-Lab/issues/283)） ([#284](https://github.com/uchi-stock/toio-Racing-Lab/issues/284)) ([f90e49e](https://github.com/uchi-stock/toio-Racing-Lab/commit/f90e49ea4254efd3a5baa1b8531c16aa98a6e4f7)), closes [#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171)

# [1.42.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.41.0...v1.42.0) (2026-12-23)


### Features

* **frontend:** コースとモデルの情報ページを、区切りと印刷ボタンで読みやすくする（[#275](https://github.com/uchi-stock/toio-Racing-Lab/issues/275)） ([#280](https://github.com/uchi-stock/toio-Racing-Lab/issues/280)) ([83dbb28](https://github.com/uchi-stock/toio-Racing-Lab/commit/83dbb2846d3206a70480adf721faf9802d54e4bc))

# [1.41.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.40.0...v1.41.0) (2026-12-23)


### Features

* 先読み距離と目標速度をPPOが決める操作モードを足す（[#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171) Phase 3b） ([#277](https://github.com/uchi-stock/toio-Racing-Lab/issues/277)) ([2c6a114](https://github.com/uchi-stock/toio-Racing-Lab/commit/2c6a11423af89173b5dd3477d73c5a909d9dba2a)), closes [#184](https://github.com/uchi-stock/toio-Racing-Lab/issues/184) [#184](https://github.com/uchi-stock/toio-Racing-Lab/issues/184)

# [1.40.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.39.0...v1.40.0) (2026-12-23)


### Features

* 固定コースv7: 車に旋回の限界を入れる（[#184](https://github.com/uchi-stock/toio-Racing-Lab/issues/184)） ([#274](https://github.com/uchi-stock/toio-Racing-Lab/issues/274)) ([c398e2b](https://github.com/uchi-stock/toio-Racing-Lab/commit/c398e2b4d44a1d2c5ce29955a5bdbfb985600612)), closes [#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171)

# [1.39.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.38.1...v1.39.0) (2026-12-23)


### Features

* **app:** toioの確認画面に、印刷物で確かめる機能（期待座標との差）を足す ([#271](https://github.com/uchi-stock/toio-Racing-Lab/issues/271)) ([8720635](https://github.com/uchi-stock/toio-Racing-Lab/commit/87206359abf030fbcb102f12e8eba61042f8676e)), closes [#173](https://github.com/uchi-stock/toio-Racing-Lab/issues/173)

## [1.38.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.38.0...v1.38.1) (2026-12-23)


### Bug Fixes

* **ci:** 公開後の確認で、読み込みが終わってから画面を移動する ([#267](https://github.com/uchi-stock/toio-Racing-Lab/issues/267)) ([53629b3](https://github.com/uchi-stock/toio-Racing-Lab/commit/53629b3807940479376d3322c063250077b644fa)), closes [#sub](https://github.com/uchi-stock/toio-Racing-Lab/issues/sub) [#266](https://github.com/uchi-stock/toio-Racing-Lab/issues/266)

# [1.38.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.37.0...v1.38.0) (2026-12-23)


### Features

* **print:** 入稿用のA3のPDFを、グラフィック社の入稿テンプレートの条件（塗り足し3mm）に合わせる ([#265](https://github.com/uchi-stock/toio-Racing-Lab/issues/265)) ([5dfd712](https://github.com/uchi-stock/toio-Racing-Lab/commit/5dfd712f64a187a1ae48415569e456285287f80b)), closes [#173](https://github.com/uchi-stock/toio-Racing-Lab/issues/173)

# [1.37.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.36.0...v1.37.0) (2026-12-23)


### Features

* **courses:** 固定コースをA3に収まる大きさ（v6）にし、道幅も大きくする ([#261](https://github.com/uchi-stock/toio-Racing-Lab/issues/261)) ([06cad01](https://github.com/uchi-stock/toio-Racing-Lab/commit/06cad0165685596bcfb4fd806fdfdd10b9b909b7)), closes [#256](https://github.com/uchi-stock/toio-Racing-Lab/issues/256)

# [1.36.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.35.0...v1.36.0) (2026-12-23)


### Features

* **app:** toioとBLEで接続し、位置（XY座標・角度）を取る確認用の画面を加える ([#259](https://github.com/uchi-stock/toio-Racing-Lab/issues/259)) ([b7bd1ea](https://github.com/uchi-stock/toio-Racing-Lab/commit/b7bd1eaddd222c271b8090b007efa9e1223d1480)), closes [#174](https://github.com/uchi-stock/toio-Racing-Lab/issues/174) [#7](https://github.com/uchi-stock/toio-Racing-Lab/issues/7)

# [1.35.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.34.0...v1.35.0) (2026-12-23)


### Features

* **env:** PPOが先読み距離だけを決める操作モード（lookahead）を加える ([#257](https://github.com/uchi-stock/toio-Racing-Lab/issues/257)) ([edb461f](https://github.com/uchi-stock/toio-Racing-Lab/commit/edb461fdadca4905ebabacc28fb8c6b4ddfe5a57)), closes [#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171)

# [1.34.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.33.0...v1.34.0) (2026-12-23)


### Features

* **app:** ログイン中のアカウントを、見出しの行のアイコンにまとめる ([#253](https://github.com/uchi-stock/toio-Racing-Lab/issues/253)) ([c0fb112](https://github.com/uchi-stock/toio-Racing-Lab/commit/c0fb112307fbae891980e72314474ceacb028678)), closes [#169](https://github.com/uchi-stock/toio-Racing-Lab/issues/169) [#55](https://github.com/uchi-stock/toio-Racing-Lab/issues/55)

# [1.33.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.32.1...v1.33.0) (2026-12-23)


### Features

* **app:** 自分のクラウド学習の結果を、走行結果の表に並べる ([#252](https://github.com/uchi-stock/toio-Racing-Lab/issues/252)) ([b6ec79d](https://github.com/uchi-stock/toio-Racing-Lab/commit/b6ec79d5042444622aa107e746708c6a7de33796)), closes [#250](https://github.com/uchi-stock/toio-Racing-Lab/issues/250) [#175](https://github.com/uchi-stock/toio-Racing-Lab/issues/175)

## [1.32.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.32.0...v1.32.1) (2026-12-23)


### Bug Fixes

* **app:** 走行結果の詳細を閉じたとき、足した履歴を戻すようにする ([#249](https://github.com/uchi-stock/toio-Racing-Lab/issues/249)) ([5bfce04](https://github.com/uchi-stock/toio-Racing-Lab/commit/5bfce0425b3985970ef5f2f1e2e2f7a79ae47376)), closes [#227](https://github.com/uchi-stock/toio-Racing-Lab/issues/227) [#248](https://github.com/uchi-stock/toio-Racing-Lab/issues/248) [#227](https://github.com/uchi-stock/toio-Racing-Lab/issues/227)

# [1.32.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.31.0...v1.32.0) (2026-12-23)


### Features

* **app:** 走行結果の説明を、画面の上に出さず、❓のモーダルから読めるようにする ([#246](https://github.com/uchi-stock/toio-Racing-Lab/issues/246)) ([3913448](https://github.com/uchi-stock/toio-Racing-Lab/commit/39134489bd87fd22488935593c1e86c04ae5ee91)), closes [#howto](https://github.com/uchi-stock/toio-Racing-Lab/issues/howto) [#225](https://github.com/uchi-stock/toio-Racing-Lab/issues/225)

# [1.31.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.30.0...v1.31.0) (2026-12-23)


### Features

* **app:** 「基準との差」を詳細のモーダルだけに移し、「この設定で学習する」で学習画面へ設定を引き継ぐ ([#244](https://github.com/uchi-stock/toio-Racing-Lab/issues/244)) ([8336e76](https://github.com/uchi-stock/toio-Racing-Lab/commit/8336e76be3f8fa0f1075ac593cedd70de3d7d4d2)), closes [#234](https://github.com/uchi-stock/toio-Racing-Lab/issues/234)

# [1.30.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.29.0...v1.30.0) (2026-12-23)


### Features

* **app:** 走行結果の詳細を、表の名前をタップして開くモーダルにする ([#242](https://github.com/uchi-stock/toio-Racing-Lab/issues/242)) ([6095b41](https://github.com/uchi-stock/toio-Racing-Lab/commit/6095b41c61ff4fecd5a8bc6aa58dad872962d038)), closes [#227](https://github.com/uchi-stock/toio-Racing-Lab/issues/227)

# [1.29.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.28.0...v1.29.0) (2026-12-23)


### Features

* **app:** 走行結果のコース選択をなくして全コースを常に出し、見出しのタップで並べ替える ([#240](https://github.com/uchi-stock/toio-Racing-Lab/issues/240)) ([64ebfe8](https://github.com/uchi-stock/toio-Racing-Lab/commit/64ebfe8b683083cd6805fe7cb1adf4b7695fef8f)), closes [#236](https://github.com/uchi-stock/toio-Racing-Lab/issues/236)

# [1.28.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.27.0...v1.28.0) (2026-12-23)


### Features

* **app:** トップのモデル選択を、名前だけのボタンにし、基準を1種類にする ([#238](https://github.com/uchi-stock/toio-Racing-Lab/issues/238)) ([741e900](https://github.com/uchi-stock/toio-Racing-Lab/commit/741e90080e5f2978df7aeb20675be5bc145c0729)), closes [#228](https://github.com/uchi-stock/toio-Racing-Lab/issues/228)

# [1.27.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.26.1...v1.27.0) (2026-12-23)


### Features

* **simulator:** 学習コース「難しい」を、富士のような細い道・ヘアピン・左右カーブにする ([#235](https://github.com/uchi-stock/toio-Racing-Lab/issues/235)) ([0d9bf7d](https://github.com/uchi-stock/toio-Racing-Lab/commit/0d9bf7de8d74eee5b126001bacb00ce67a38edaf)), closes [#232](https://github.com/uchi-stock/toio-Racing-Lab/issues/232)

## [1.26.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.26.0...v1.26.1) (2026-12-23)


### Bug Fixes

* **app:** コース名「オーバルなど」を「オーバル」に変える ([#230](https://github.com/uchi-stock/toio-Racing-Lab/issues/230)) ([d96b8b1](https://github.com/uchi-stock/toio-Racing-Lab/commit/d96b8b193e628210852d6d8d5fed7b0e6812a465)), closes [#229](https://github.com/uchi-stock/toio-Racing-Lab/issues/229)

# [1.26.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.25.0...v1.26.0) (2026-12-23)


### Features

* **frontend:** タイム表と学習結果を、「走行結果」の1画面にまとめる ([#189](https://github.com/uchi-stock/toio-Racing-Lab/issues/189)) ([76289d3](https://github.com/uchi-stock/toio-Racing-Lab/commit/76289d31fb9a18c4d3bd6a96f4e2274556a2f0be)), closes [#175](https://github.com/uchi-stock/toio-Racing-Lab/issues/175) [#175](https://github.com/uchi-stock/toio-Racing-Lab/issues/175)

# [1.25.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.24.0...v1.25.0) (2026-12-23)


### Features

* **frontend:** 学習画面の設定を、コースのカード・スライダー・畳んだ詳細設定にする ([#187](https://github.com/uchi-stock/toio-Racing-Lab/issues/187)) ([5c90052](https://github.com/uchi-stock/toio-Racing-Lab/commit/5c90052d09b657e72ef7ce56731c9cd86a4e044d)), closes [#170](https://github.com/uchi-stock/toio-Racing-Lab/issues/170)

# [1.24.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.23.1...v1.24.0) (2026-12-23)


### Features

* **controller:** 先読み調整に、先のカーブの手前から減速する目標速度を加える ([#185](https://github.com/uchi-stock/toio-Racing-Lab/issues/185)) ([222867b](https://github.com/uchi-stock/toio-Racing-Lab/commit/222867be382130386016edad2657415fc07b0b8d)), closes [#184](https://github.com/uchi-stock/toio-Racing-Lab/issues/184) [#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171)

## [1.23.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.23.0...v1.23.1) (2026-12-23)


### Bug Fixes

* **training:** 続きから学習するモデルは、操作のしかたが同じものだけにする（[#178](https://github.com/uchi-stock/toio-Racing-Lab/issues/178)） ([#182](https://github.com/uchi-stock/toio-Racing-Lab/issues/182)) ([a7fcd14](https://github.com/uchi-stock/toio-Racing-Lab/commit/a7fcd149430fc68e8c22029bfd06eae4e377ee81))

# [1.23.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.22.0...v1.23.0) (2026-12-23)


### Features

* **reward:** 境界への接近の減点を、コースアウトと別の項目にし、学習中はコースアウトで終了する ([#180](https://github.com/uchi-stock/toio-Racing-Lab/issues/180)) ([9ba7d55](https://github.com/uchi-stock/toio-Racing-Lab/commit/9ba7d5532b85580c0afab2088f5a03ed2ac2e72b)), closes [#179](https://github.com/uchi-stock/toio-Racing-Lab/issues/179)

# [1.22.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.21.1...v1.22.0) (2026-12-23)


### Features

* **controller:** 先読みを動的に変えるPure Pursuitを、第三の種別として加える（[#171](https://github.com/uchi-stock/toio-Racing-Lab/issues/171) Phase 1） ([#176](https://github.com/uchi-stock/toio-Racing-Lab/issues/176)) ([43a4f0e](https://github.com/uchi-stock/toio-Racing-Lab/commit/43a4f0e5342fdd2931bde2f4aee9854115fa8a13))

## [1.21.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.21.0...v1.21.1) (2026-12-22)


### Bug Fixes

* **jobs:** 学習のイメージに固定コースのデータを入れ、失敗の詳細を利用者へ出さない ([#166](https://github.com/uchi-stock/toio-Racing-Lab/issues/166)) ([166dcb9](https://github.com/uchi-stock/toio-Racing-Lab/commit/166dcb9d324f09c70be4af8e66e328f99f916514)), closes [#165](https://github.com/uchi-stock/toio-Racing-Lab/issues/165) [#142](https://github.com/uchi-stock/toio-Racing-Lab/issues/142) [#144](https://github.com/uchi-stock/toio-Racing-Lab/issues/144)

# [1.21.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.20.0...v1.21.0) (2026-12-22)


### Features

* **frontend:** 学習画面を加える（設定・学習開始・結果のタイム・シミュレーター） ([#162](https://github.com/uchi-stock/toio-Racing-Lab/issues/162)) ([97e243f](https://github.com/uchi-stock/toio-Racing-Lab/commit/97e243fa93924cceb8d846faa39c6088efc998a0)), closes [#143](https://github.com/uchi-stock/toio-Racing-Lab/issues/143) [#144](https://github.com/uchi-stock/toio-Racing-Lab/issues/144)

# [1.20.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.19.0...v1.20.0) (2026-12-22)


### Features

* **jobs:** 学習のコンテナの本体（worker）と、ECRへのイメージ登録を加える ([#160](https://github.com/uchi-stock/toio-Racing-Lab/issues/160)) ([d50cdbe](https://github.com/uchi-stock/toio-Racing-Lab/commit/d50cdbe649063c83810836f65dcb2386cd9961aa)), closes [#142](https://github.com/uchi-stock/toio-Racing-Lab/issues/142) [#144](https://github.com/uchi-stock/toio-Racing-Lab/issues/144)

# [1.19.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.18.0...v1.19.0) (2026-12-22)


### Features

* **api:** 学習の依頼API（依頼・一覧・状態・走行データ・概算）を加える ([#158](https://github.com/uchi-stock/toio-Racing-Lab/issues/158)) ([7e5b788](https://github.com/uchi-stock/toio-Racing-Lab/commit/7e5b78806ca6c06874f362d91187b336eb32c30a)), closes [#141](https://github.com/uchi-stock/toio-Racing-Lab/issues/141) [#144](https://github.com/uchi-stock/toio-Racing-Lab/issues/144)

# [1.18.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.17.2...v1.18.0) (2026-12-22)


### Features

* **app:** 画面にGoogleログインを加え、手動運転はログイン後だけ使えるようにする ([#155](https://github.com/uchi-stock/toio-Racing-Lab/issues/155)) ([4640593](https://github.com/uchi-stock/toio-Racing-Lab/commit/464059367ca85f879a64cb3e8276d397bbc1accf)), closes [#55](https://github.com/uchi-stock/toio-Racing-Lab/issues/55)

## [1.17.2](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.17.1...v1.17.2) (2026-12-22)


### Bug Fixes

* **api:** パスの二重・末尾のスラッシュを取り除き、関数URLの動作確認が通るようにする ([#153](https://github.com/uchi-stock/toio-Racing-Lab/issues/153)) ([84b8fc4](https://github.com/uchi-stock/toio-Racing-Lab/commit/84b8fc47b69a715a6a703a03df7aa368ce3eb498)), closes [#55](https://github.com/uchi-stock/toio-Racing-Lab/issues/55) [#141](https://github.com/uchi-stock/toio-Racing-Lab/issues/141)

## [1.17.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.17.0...v1.17.1) (2026-12-22)


### Bug Fixes

* **infra:** APIの入口をLambdaの関数URL、署名鍵をDynamoDBにして、デプロイ用ユーザーの権限で作れるようにする ([#151](https://github.com/uchi-stock/toio-Racing-Lab/issues/151)) ([38cd610](https://github.com/uchi-stock/toio-Racing-Lab/commit/38cd61009ae04b5d4c1dacd9b78821eb054d88df)), closes [#55](https://github.com/uchi-stock/toio-Racing-Lab/issues/55) [#141](https://github.com/uchi-stock/toio-Racing-Lab/issues/141)

# [1.17.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.16.0...v1.17.0) (2026-12-22)


### Features

* **infra:** ログイン用のAPIの土台（Lambda + HTTP API）をAWSに載せる ([#149](https://github.com/uchi-stock/toio-Racing-Lab/issues/149)) ([ad8339a](https://github.com/uchi-stock/toio-Racing-Lab/commit/ad8339a94344e2903301291cad71e315cfd6d6df)), closes [#55](https://github.com/uchi-stock/toio-Racing-Lab/issues/55) [#141](https://github.com/uchi-stock/toio-Racing-Lab/issues/141)

# [1.16.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.15.0...v1.16.0) (2026-12-22)


### Features

* **app:** 学習結果の一覧画面を追加する（成績の一覧とパラメータの確認） ([#147](https://github.com/uchi-stock/toio-Racing-Lab/issues/147)) ([c741570](https://github.com/uchi-stock/toio-Racing-Lab/commit/c74157098a3435044c584d929fe2faf64f7c3a6b)), closes [#140](https://github.com/uchi-stock/toio-Racing-Lab/issues/140)

# [1.15.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.14.0...v1.15.0) (2026-12-22)


### Features

* **api:** ログインの認証（Googleのトークン検証・セッション）のコードを追加する ([#145](https://github.com/uchi-stock/toio-Racing-Lab/issues/145)) ([c1c8dc9](https://github.com/uchi-stock/toio-Racing-Lab/commit/c1c8dc9b5f995a09c845e62d1cbf610c5cfa1bf9)), closes [#55](https://github.com/uchi-stock/toio-Racing-Lab/issues/55)

# [1.14.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.13.0...v1.14.0) (2026-12-22)


### Features

* **env:** コースアウトの再開の回数の上限をなくし、前進の評価を2倍にした学習結果を残す ([#135](https://github.com/uchi-stock/toio-Racing-Lab/issues/135)) ([12e8e11](https://github.com/uchi-stock/toio-Racing-Lab/commit/12e8e11a7eef3eaa995d3c6670a6b361956caa0d)), closes [#134](https://github.com/uchi-stock/toio-Racing-Lab/issues/134) [#133](https://github.com/uchi-stock/toio-Racing-Lab/issues/133) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57)

# [1.13.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.12.0...v1.13.0) (2026-12-22)


### Features

* **benchmark:** 制限時間をさらに1.5倍にし、富士風コースで続けて学習した結果を残す ([#130](https://github.com/uchi-stock/toio-Racing-Lab/issues/130)) ([321d588](https://github.com/uchi-stock/toio-Racing-Lab/commit/321d5889a203514f1ccae52fb900de3f48a625f4)), closes [#129](https://github.com/uchi-stock/toio-Racing-Lab/issues/129) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57) [#123](https://github.com/uchi-stock/toio-Racing-Lab/issues/123)

# [1.12.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.11.0...v1.12.0) (2026-12-22)


### Features

* **app:** モデル選択欄を、メイン（一番走れているPPOと基準）とアーカイブに分ける ([#127](https://github.com/uchi-stock/toio-Racing-Lab/issues/127)) ([4fc09b5](https://github.com/uchi-stock/toio-Racing-Lab/commit/4fc09b513158b95f4058da7125f7b485b5374258)), closes [#126](https://github.com/uchi-stock/toio-Racing-Lab/issues/126)

# [1.11.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.10.0...v1.11.0) (2026-12-22)


### Features

* **results:** 学習と同じ条件の、別シードのコースで検証し、結果に載せる ([#124](https://github.com/uchi-stock/toio-Racing-Lab/issues/124)) ([7e2c354](https://github.com/uchi-stock/toio-Racing-Lab/commit/7e2c354b12535fdd17f00119b08a5c11e6c31cb0)), closes [#123](https://github.com/uchi-stock/toio-Racing-Lab/issues/123)

# [1.10.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.9.0...v1.10.0) (2026-12-22)


### Features

* **simulator:** 富士を元に、一部変えた練習用コースを作る（shape=fuji_like） ([#118](https://github.com/uchi-stock/toio-Racing-Lab/issues/118)) ([b5f1c1a](https://github.com/uchi-stock/toio-Racing-Lab/commit/b5f1c1a9bcdb410a821a6f2fae044d2fbb5070fa)), closes [#117](https://github.com/uchi-stock/toio-Racing-Lab/issues/117)

# [1.9.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.8.0...v1.9.0) (2026-12-22)


### Features

* **benchmark:** 制限時間を1.5倍にし、全結果を計り直す ([#115](https://github.com/uchi-stock/toio-Racing-Lab/issues/115)) ([b63b249](https://github.com/uchi-stock/toio-Racing-Lab/commit/b63b249a3cafc7427a723970fbc5f730e5cef989)), closes [#112](https://github.com/uchi-stock/toio-Racing-Lab/issues/112)

# [1.8.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.7.0...v1.8.0) (2026-12-22)


### Features

* **reward:** 前に進まない旋回（ハンドルを切ってばかり）を損失にする ([#111](https://github.com/uchi-stock/toio-Racing-Lab/issues/111)) ([bd1b189](https://github.com/uchi-stock/toio-Racing-Lab/commit/bd1b1894d6d659ccd26622abfce54834433cd6a2)), closes [#108](https://github.com/uchi-stock/toio-Racing-Lab/issues/108)

# [1.7.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.6.0...v1.7.0) (2026-12-22)


### Features

* **simulator:** コースアウトは、その場でスピンしてから、道路中央へ移動する ([#109](https://github.com/uchi-stock/toio-Racing-Lab/issues/109)) ([a026c27](https://github.com/uchi-stock/toio-Racing-Lab/commit/a026c27633b5c8a7c4e9d8b030ffcff3723da058)), closes [#107](https://github.com/uchi-stock/toio-Racing-Lab/issues/107)

# [1.6.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.5.0...v1.6.0) (2026-12-22)


### Features

* **frontend:** 手動運転をReactの画面に移す ([#105](https://github.com/uchi-stock/toio-Racing-Lab/issues/105)) ([7ab2410](https://github.com/uchi-stock/toio-Racing-Lab/commit/7ab2410d09336484e3c013ecc1e26e24e2103f09)), closes [#51](https://github.com/uchi-stock/toio-Racing-Lab/issues/51)

# [1.5.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.4.0...v1.5.0) (2026-12-22)


### Features

* **frontend:** タイム表をReactの画面に移す ([#102](https://github.com/uchi-stock/toio-Racing-Lab/issues/102)) ([9edbf60](https://github.com/uchi-stock/toio-Racing-Lab/commit/9edbf60df9462976337b5c350f1e6457907fc4f9)), closes [#51](https://github.com/uchi-stock/toio-Racing-Lab/issues/51)

# [1.4.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.3.1...v1.4.0) (2026-12-22)


### Features

* **generator:** 学習用のコースに、曲がりの下限と、型を混ぜる指定を足す ([#100](https://github.com/uchi-stock/toio-Racing-Lab/issues/100)) ([396ad52](https://github.com/uchi-stock/toio-Racing-Lab/commit/396ad5212cea77a2ff0cb0c77291dfbaf1eddf41)), closes [#99](https://github.com/uchi-stock/toio-Racing-Lab/issues/99) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57)

## [1.3.1](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.3.0...v1.3.1) (2026-12-22)


### Bug Fixes

* **learning:** 報酬に時間の減点を足し、動かない方策に逃げないようにする ([#94](https://github.com/uchi-stock/toio-Racing-Lab/issues/94)) ([6a90c6f](https://github.com/uchi-stock/toio-Racing-Lab/commit/6a90c6fa620bca579e45d63f00596fba1af8e110)), closes [#91](https://github.com/uchi-stock/toio-Racing-Lab/issues/91) [#25](https://github.com/uchi-stock/toio-Racing-Lab/issues/25) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57) [#93](https://github.com/uchi-stock/toio-Racing-Lab/issues/93) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57) [#88](https://github.com/uchi-stock/toio-Racing-Lab/issues/88)

# [1.3.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.2.0...v1.3.0) (2026-12-22)


### Features

* **learning:** 学習・評価の既定を「スピンして再開」にし、再開を時間のロスで減点する ([#89](https://github.com/uchi-stock/toio-Racing-Lab/issues/89)) ([9b81f27](https://github.com/uchi-stock/toio-Racing-Lab/commit/9b81f277b03f71c26ade23b264b5e59812068d35)), closes [#88](https://github.com/uchi-stock/toio-Racing-Lab/issues/88) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57)

# [1.2.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.1.0...v1.2.0) (2026-12-22)


### Features

* **frontend:** PWAを標準の仕組み（更新の反映・通知・起動時の表示）にする ([#86](https://github.com/uchi-stock/toio-Racing-Lab/issues/86)) ([88b95d4](https://github.com/uchi-stock/toio-Racing-Lab/commit/88b95d44865d8774f73cfa5cd16b55bb412e2ce2)), closes [#52](https://github.com/uchi-stock/toio-Racing-Lab/issues/52)

# [1.1.0](https://github.com/uchi-stock/toio-Racing-Lab/compare/v1.0.0...v1.1.0) (2026-12-22)


### Features

* **benchmark:** アプリの計測・再生は、コースアウトでその場に1回転して再開し、制限時間を長くする ([#83](https://github.com/uchi-stock/toio-Racing-Lab/issues/83)) ([c8dd769](https://github.com/uchi-stock/toio-Racing-Lab/commit/c8dd76975b5fbd2d241482d77a7a493d217618d9)), closes [#82](https://github.com/uchi-stock/toio-Racing-Lab/issues/82) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57)

# 1.0.0 (2026-12-22)


### Bug Fixes

* **app:** マシンの表示を小さくし、実物の縮尺に近づける ([#24](https://github.com/uchi-stock/toio-Racing-Lab/issues/24)) ([9f8a8d8](https://github.com/uchi-stock/toio-Racing-Lab/commit/9f8a8d8f5ab151f53ac571e2fec25cbeb8736c7e)), closes [#22](https://github.com/uchi-stock/toio-Racing-Lab/issues/22)
* **ci:** AWSデプロイworkflowのYAMLの誤りを直し、構文テストを追加する ([#48](https://github.com/uchi-stock/toio-Racing-Lab/issues/48)) ([50f7388](https://github.com/uchi-stock/toio-Racing-Lab/commit/50f73888985e7934c74fafe475992dc63ca6f507)), closes [#4](https://github.com/uchi-stock/toio-Racing-Lab/issues/4)


### Features

* **actions:** 選択式の操作に、その場の45度旋回（左・右）を足す ([#77](https://github.com/uchi-stock/toio-Racing-Lab/issues/77)) ([c13ec73](https://github.com/uchi-stock/toio-Racing-Lab/commit/c13ec73a2823426d4b102eb70cc4500bb3570a5e)), closes [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57) [#76](https://github.com/uchi-stock/toio-Racing-Lab/issues/76) [#57](https://github.com/uchi-stock/toio-Racing-Lab/issues/57)
* **app:** プレビューと手動運転の枠を、印刷と同じA4横の比率にし、余白を減らす ([#70](https://github.com/uchi-stock/toio-Racing-Lab/issues/70)) ([038bb10](https://github.com/uchi-stock/toio-Racing-Lab/commit/038bb104866ee92bfc728bd16d696c276758f416)), closes [#69](https://github.com/uchi-stock/toio-Racing-Lab/issues/69)
* **app:** ホーム画面に追加でき、オフラインでも開けるようにする（PWA） ([#42](https://github.com/uchi-stock/toio-Racing-Lab/issues/42)) ([d6e233e](https://github.com/uchi-stock/toio-Racing-Lab/commit/d6e233e23842f4ac186517465f8d0c014a6b7f7c)), closes [#5](https://github.com/uchi-stock/toio-Racing-Lab/issues/5)
* **app:** 固定コースを3本に減らす（v4: オーバルなど・富士スピードウェイ・教習所） ([#64](https://github.com/uchi-stock/toio-Racing-Lab/issues/64)) ([79dd563](https://github.com/uchi-stock/toio-Racing-Lab/commit/79dd5638901c8311fb573cf7884e66bf4bc8abfa)), closes [#62](https://github.com/uchi-stock/toio-Racing-Lab/issues/62)
* **app:** 旧URL（GitHub Pages）を、新URLへのリンクだけの案内ページにする ([#60](https://github.com/uchi-stock/toio-Racing-Lab/issues/60)) ([3de0da5](https://github.com/uchi-stock/toio-Racing-Lab/commit/3de0da50c153a35fc151149f57859b12bdd453b9)), closes [#50](https://github.com/uchi-stock/toio-Racing-Lab/issues/50)
* **app:** 画面を、プレビュー・タイム表・手動運転の3つに分ける ([#45](https://github.com/uchi-stock/toio-Racing-Lab/issues/45)) ([a3fc99d](https://github.com/uchi-stock/toio-Racing-Lab/commit/a3fc99dbd00655b98bde9155373d15bf7c39e82e)), closes [#44](https://github.com/uchi-stock/toio-Racing-Lab/issues/44)
* **app:** 自分で走ってAIと勝負できる手動運転の画面を追加する ([#35](https://github.com/uchi-stock/toio-Racing-Lab/issues/35)) ([b7e8137](https://github.com/uchi-stock/toio-Racing-Lab/commit/b7e813745d7d5fa2d6c755263c45de7cc85a1714)), closes [#3](https://github.com/uchi-stock/toio-Racing-Lab/issues/3)
* **controller:** 選択式の基準を、数手先を試して選ぶ方式にし、v5の富士・教習所を完走できるようにする ([#71](https://github.com/uchi-stock/toio-Racing-Lab/issues/71)) ([4580d4f](https://github.com/uchi-stock/toio-Racing-Lab/commit/4580d4fc11de0edf33564fae1259a7b45a02bae1)), closes [#67](https://github.com/uchi-stock/toio-Racing-Lab/issues/67)
* **course:** 富士・教習所を提供されたSVGの形から作り直し(v5)、選択式の前進を20ユニットまでにする ([#68](https://github.com/uchi-stock/toio-Racing-Lab/issues/68)) ([567cc49](https://github.com/uchi-stock/toio-Racing-Lab/commit/567cc495e72857f21168ae7178191582e0d05544)), closes [#66](https://github.com/uchi-stock/toio-Racing-Lab/issues/66) [#65](https://github.com/uchi-stock/toio-Racing-Lab/issues/65) [#66](https://github.com/uchi-stock/toio-Racing-Lab/issues/66)
* **env:** AIの判断の速さを人間に近づける設定を追加する ([#30](https://github.com/uchi-stock/toio-Racing-Lab/issues/30)) ([87abe6b](https://github.com/uchi-stock/toio-Racing-Lab/commit/87abe6b4ad32087a433218b52bbe2c5f51a261f2)), closes [#29](https://github.com/uchi-stock/toio-Racing-Lab/issues/29)
* **env:** 実機に合わせた選択式の操作（11種類）を追加する ([#26](https://github.com/uchi-stock/toio-Racing-Lab/issues/26)) ([8edd12c](https://github.com/uchi-stock/toio-Racing-Lab/commit/8edd12c860b045817deb78bc630f332b4cf4bc67)), closes [#20](https://github.com/uchi-stock/toio-Racing-Lab/issues/20) [#25](https://github.com/uchi-stock/toio-Racing-Lab/issues/25)
* **frontend:** コースとモデルの情報を別画面に移し、トップにはバージョンと更新日時を残す ([#75](https://github.com/uchi-stock/toio-Racing-Lab/issues/75)) ([0f3b51a](https://github.com/uchi-stock/toio-Racing-Lab/commit/0f3b51a9d3f5baead60aa04bbb9889664e3cfcba)), closes [#73](https://github.com/uchi-stock/toio-Racing-Lab/issues/73) [#74](https://github.com/uchi-stock/toio-Racing-Lab/issues/74) [#51](https://github.com/uchi-stock/toio-Racing-Lab/issues/51)
* **frontend:** プレビュー画面をReact + TypeScriptへ移し、画面はビルドして配信する ([#72](https://github.com/uchi-stock/toio-Racing-Lab/issues/72)) ([b4e1773](https://github.com/uchi-stock/toio-Racing-Lab/commit/b4e1773c6a42a04354bf2080ce0efc7962c2be95)), closes [#play](https://github.com/uchi-stock/toio-Racing-Lab/issues/play) [#51](https://github.com/uchi-stock/toio-Racing-Lab/issues/51)
* **infra:** AWS学習基盤の土台（S3・DynamoDB・ECR・ECS）をCloudFormationで定義する ([#46](https://github.com/uchi-stock/toio-Racing-Lab/issues/46)) ([aaa3566](https://github.com/uchi-stock/toio-Racing-Lab/commit/aaa356623b2d077bd92db8c2ebb92c181c554923)), closes [#4](https://github.com/uchi-stock/toio-Racing-Lab/issues/4)
* **infra:** 画面の配信をS3 + CloudFrontに追加する（GitHub Pagesは残す） ([#58](https://github.com/uchi-stock/toio-Racing-Lab/issues/58)) ([587d32c](https://github.com/uchi-stock/toio-Racing-Lab/commit/587d32cd12bc906bc9546ec8a354ec48cafc4080)), closes [#50](https://github.com/uchi-stock/toio-Racing-Lab/issues/50)
* **jobs:** 学習ジョブの状態・費用見積もり・予算チェックと、学習イメージを追加する ([#39](https://github.com/uchi-stock/toio-Racing-Lab/issues/39)) ([abb033d](https://github.com/uchi-stock/toio-Racing-Lab/commit/abb033d246443ec9f8c98797afe4dc5217369909)), closes [#4](https://github.com/uchi-stock/toio-Racing-Lab/issues/4)
* Phase 1実装・最小CI・最速周回の再生アプリ ([#18](https://github.com/uchi-stock/toio-Racing-Lab/issues/18)) ([167210d](https://github.com/uchi-stock/toio-Racing-Lab/commit/167210dd935dd9d5ab8a7162e394bc0ca3bea84a)), closes [#2](https://github.com/uchi-stock/toio-Racing-Lab/issues/2) [#3](https://github.com/uchi-stock/toio-Racing-Lab/issues/3) [#13](https://github.com/uchi-stock/toio-Racing-Lab/issues/13) [#14](https://github.com/uchi-stock/toio-Racing-Lab/issues/14) [#15](https://github.com/uchi-stock/toio-Racing-Lab/issues/15)
* **print:** コースをA4 1枚に縮小して印刷できるようにする ([#38](https://github.com/uchi-stock/toio-Racing-Lab/issues/38)) ([cbbf43c](https://github.com/uchi-stock/toio-Racing-Lab/commit/cbbf43c078c36c2ba0e7ee34e586358cb8fe9935)), closes [#36](https://github.com/uchi-stock/toio-Racing-Lab/issues/36)
* **sim:** コースの型（楕円・S字・ヘアピン・シケイン）を指定して生成する ([#37](https://github.com/uchi-stock/toio-Racing-Lab/issues/37)) ([48283f6](https://github.com/uchi-stock/toio-Racing-Lab/commit/48283f6c49ff84c18a9641d44805b22fb5b700a3)), closes [#33](https://github.com/uchi-stock/toio-Racing-Lab/issues/33)
* toio本体・速さ・コースを実寸（A4に収まるv3）にし、印刷を1枚にする ([#56](https://github.com/uchi-stock/toio-Racing-Lab/issues/56)) ([9a71110](https://github.com/uchi-stock/toio-Racing-Lab/commit/9a71110721c53a1131db832bed2d2a54adcbade4)), closes [#47](https://github.com/uchi-stock/toio-Racing-Lab/issues/47)
* コースを実寸のPDF（A4）に印刷できるようにする ([#32](https://github.com/uchi-stock/toio-Racing-Lab/issues/32)) ([3f7306f](https://github.com/uchi-stock/toio-Racing-Lab/commit/3f7306f3cb6a20040befc069bb0c4382ef082b4a)), closes [#23](https://github.com/uchi-stock/toio-Racing-Lab/issues/23) [#31](https://github.com/uchi-stock/toio-Racing-Lab/issues/31)
* コース条件の調整と、コースアウト時のスピン再開を追加する ([#34](https://github.com/uchi-stock/toio-Racing-Lab/issues/34)) ([6f3f849](https://github.com/uchi-stock/toio-Racing-Lab/commit/6f3f849d9d6863abbf9982c1957458e7c61606c1)), closes [#10](https://github.com/uchi-stock/toio-Racing-Lab/issues/10) [#11](https://github.com/uchi-stock/toio-Racing-Lab/issues/11) [#12](https://github.com/uchi-stock/toio-Racing-Lab/issues/12)
* 固定コースの同条件計測・結果の保存と履歴画面・toio風マシン ([#21](https://github.com/uchi-stock/toio-Racing-Lab/issues/21)) ([49844ee](https://github.com/uchi-stock/toio-Racing-Lab/commit/49844eea4cc68836c34bd01c8ca006ff18505a81)), closes [#16](https://github.com/uchi-stock/toio-Racing-Lab/issues/16) [#17](https://github.com/uchi-stock/toio-Racing-Lab/issues/17) [#19](https://github.com/uchi-stock/toio-Racing-Lab/issues/19)
* 固定コースを公式プレイマットに合わせる（v2）と、A3マット版PDFを追加 ([#43](https://github.com/uchi-stock/toio-Racing-Lab/issues/43)) ([241aa4b](https://github.com/uchi-stock/toio-Racing-Lab/commit/241aa4b6ff46bd820f106374f7bf253be38953a3)), closes [#41](https://github.com/uchi-stock/toio-Racing-Lab/issues/41)
* 機能フラグと1日の学習回数の上限を追加する ([#28](https://github.com/uchi-stock/toio-Racing-Lab/issues/28)) ([0562a17](https://github.com/uchi-stock/toio-Racing-Lab/commit/0562a1792962328db4b80daac9c89bb2cba0e373)), closes [#27](https://github.com/uchi-stock/toio-Racing-Lab/issues/27)
