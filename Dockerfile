# 学習ジョブ用のイメージ（CPUのみ・ヘッドレス）。AWS Batch / Fargate で動かす想定（#4）。
#   docker build -t toio-racer-train .
#   docker run --rm toio-racer-train estimate --mode standard
#   docker run --rm -v "$PWD/work:/work" toio-racer-train run --request /work/request.json --store-dir /work/jobs --out-dir /work/models
# クラウド（ECS Fargate）では、`worker --training-id <ID>` で起動する（環境変数 JOB_TABLE・MODEL_BUCKET。#142）
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
WORKDIR /app

# PyTorch は、GPU用の巨大なファイルを含まない CPU 版を入れる
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch

COPY pyproject.toml ./
COPY toio_racer ./toio_racer
# 固定コースのデータ（計測に使う）。toio_racer/benchmark.py が、パッケージの隣の app/results から読む（#165）
COPY app/results/benchmark_*.json ./app/results/
COPY flags.json ./
# pygame（描画）と reportlab（印刷）は、学習に要らないので入れない。
# flags.json をパッケージの隣から読むため、通常ではなく編集可能（-e）でインストールする
RUN pip install -e ".[aws]"

# 学習のフラグ（flags.json）は、ジョブの実行時に有効にする。1日の回数の上限は、コンテナごとに数える
ENV TOIO_FLAG_TRAINING=on
RUN useradd --create-home runner
USER runner
ENTRYPOINT ["python", "-m", "toio_racer.jobs"]
CMD ["estimate", "--mode", "standard"]
