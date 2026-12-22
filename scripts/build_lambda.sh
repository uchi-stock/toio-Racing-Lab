#!/usr/bin/env bash
# APIのLambdaの配布物（build/api.zip）を作る（#55）。AWSには接続しない。
# 入れるのは、toio_racer/api と、Googleのトークンの検証に要る google-auth だけ（どれも純Python。どこで作っても動く）。
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf build/lambda build/api.zip
mkdir -p build/lambda/toio_racer
pip install --quiet --no-compile --target build/lambda google-auth requests
cp toio_racer/__init__.py build/lambda/toio_racer/
cp -r toio_racer/api build/lambda/toio_racer/
find build/lambda -name '__pycache__' -type d -prune -exec rm -rf {} +
(cd build/lambda && python3 -m zipfile -c ../api.zip .)
echo "作成: build/api.zip ($(du -h build/api.zip | cut -f1))"
