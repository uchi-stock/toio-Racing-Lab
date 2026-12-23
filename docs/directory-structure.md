# ディレクトリ構成

READMEから移した内容である（#306）。内容は、移しただけで、書き換えていない。

実装済みの部分と、予定の部分を分けて示す。

```text
toio-Racing-Lab/
├── toio_racer/
│   ├── simulator/     [済] track / generator / vehicle / renderer
│   ├── environment/   [済] racing_env / observation / reward
│   ├── learning/      [済] train / evaluate
│   ├── controller/    [済] pure_pursuit    （予定: policy / safety）
│   ├── customization/ （予定）presets / reward_editor
│   ├── garage/        （予定）model_registry / versioning
│   ├── competition/   （予定）time_attack / leaderboard
│   └── hardware/      （予定）interface / toio_ble
├── tests/             [済]
├── docs/              [済] simulator / benchmark-phase1 / aws-infra / toio-specs / hosting / frontend / login / tech-stack / testing / training-api / adaptive-pure-pursuit
├── frontend/          [一部] 画面（React + Vite + TypeScript）。プレビューを移した（docs/frontend.md）
├── app/               [済] 結果のデータ・印刷PDF・アイコン・まだ移していない画面（タイム表・手動運転）
├── api/               （予定）Lambda（学習ジョブ受付・予算検証）
├── infra/             （予定）AWS構成
├── docker/            （予定）学習用イメージ
├── .github/workflows/ （予定）CI/CD
├── pyproject.toml
└── requirements.txt
```
