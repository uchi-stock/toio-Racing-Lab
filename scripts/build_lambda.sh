#!/usr/bin/env bash
# APIのLambdaの配布物（build/api.zip）を作る（#55・#141）。AWSには接続しない。
# 入れるのは、scripts/lambda_files.txt のファイルと、依存（numpy・google-auth）。
# Lambdaは Linux x86_64・Python 3.12。numpy はコンパイル済みなので、その環境に合う物を入れる（--platform）。
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf build/lambda build/api.zip
mkdir -p build/lambda
pip install --quiet --no-compile --target build/lambda --platform manylinux2014_x86_64 --python-version 3.12 \
  --implementation cp --only-binary=:all: numpy google-auth requests
while IFS= read -r line; do
  case "$line" in ''|\#*) continue ;; esac
  mkdir -p "build/lambda/$(dirname "${line%/}")"
  if [[ "$line" == */ ]]; then cp -r "${line%/}" "build/lambda/$(dirname "${line%/}")/"; else cp "$line" "build/lambda/$line"; fi
done < scripts/lambda_files.txt
find build/lambda -name '__pycache__' -type d -prune -exec rm -rf {} +
# 同じ版のPythonなら、起動できることを、その場で確かめる（違う版では、numpyが読めないので、省く）
if [ "$(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])')" = "3.12" ]; then
  (cd build/lambda && python3 -I -c "import sys; sys.path.insert(0, '.'); import toio_racer.api.handler, toio_racer.jobs.runner; print('起動の確認: OK')")
fi
(cd build/lambda && python3 -m zipfile -c ../api.zip .)
echo "作成: build/api.zip ($(du -h build/api.zip | cut -f1))"
