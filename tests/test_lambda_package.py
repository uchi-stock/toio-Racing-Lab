"""APIのLambdaの配布物（scripts/lambda_files.txt）が、それだけで読み込めること（#141）。

一覧に足りないファイルがあると、Lambdaが起動できない（デプロイしてから分かると、直すのに時間がかかる）。
一覧のファイルだけを、空のディレクトリへ写し、別のPythonで、ハンドラーを読み込む。
別のPythonは、環境変数（PYTHONPATHなど）だけを無視する（``-E``）。隔離モード（``-I``）は、ユーザー用のsite-packages
（CIでは、numpyがそこに入る）も読まないので、使わない。
"""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = [l.strip() for l in (ROOT / "scripts" / "lambda_files.txt").read_text(encoding="utf-8").splitlines()
         if l.strip() and not l.strip().startswith("#")]


def _copy(dst: Path):
    for entry in FILES:
        src = ROOT / entry.rstrip("/")
        out = dst / entry.rstrip("/")
        out.parent.mkdir(parents=True, exist_ok=True)
        if entry.endswith("/"):
            shutil.copytree(src, out, ignore=shutil.ignore_patterns("__pycache__"))
        else:
            shutil.copy(src, out)


def test_every_listed_file_exists():
    for entry in FILES:
        assert (ROOT / entry.rstrip("/")).exists(), entry


def test_handler_and_job_validation_load_from_the_list_alone(tmp_path):
    _copy(tmp_path)
    code = (
        f"import sys; sys.path.insert(0, {str(tmp_path)!r}); "
        "import toio_racer.api.handler as h, toio_racer.jobs.runner as r; "
        f"assert h.__file__.startswith({str(tmp_path)!r}) and r.__file__.startswith({str(tmp_path)!r}); "
        "print(sorted(m for m in sys.modules if m in ('gymnasium', 'torch', 'pygame', 'stable_baselines3')))"
    )
    res = subprocess.run([sys.executable, "-E", "-c", code], capture_output=True, text=True, cwd=tmp_path, timeout=60)
    assert res.returncode == 0, res.stderr
    assert res.stdout.strip() == "[]"  # 学習・描画の重い部品は、読み込まない（Lambdaに入れていない）


def test_build_script_reads_the_same_list_and_installs_numpy_for_lambda():
    script = (ROOT / "scripts" / "build_lambda.sh").read_text(encoding="utf-8")
    assert "scripts/lambda_files.txt" in script and "numpy" in script and "manylinux2014_x86_64" in script
