"""学習のコンテナの本体（#142）のテスト。AWSには接続せず、学習も実行しない（#25）。計測は、Pure Pursuitで、本物を動かす。"""

import json
from pathlib import Path

import pytest

from toio_racer.jobs.model import JobStatus, TrainingJob
from toio_racer.jobs.runner import FAILURE_MESSAGE, JobRequestError, SpotInterrupted
from toio_racer.jobs.store import LocalJobStore
from toio_racer.jobs.worker import ResultStorage, S3ResultStorage, measure_with_factory, run_worker


class FakeStorage(ResultStorage):
    def __init__(self, models=None):
        self.models, self.uploaded_models, self.laps = models or {}, {}, {}

    def download_model(self, training_id, dest):
        if training_id not in self.models:
            return False
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(self.models[training_id])
        return True

    def upload_model(self, training_id, path):
        self.uploaded_models[training_id] = Path(path).read_bytes()
        return f"s3://bucket/models/{training_id}/model.zip"

    def upload_laps(self, training_id, payload):
        self.laps[training_id] = payload


def _job(store, **kw):
    job = TrainingJob(training_id=kw.pop("training_id", "t1"), user_id="google:1", reward_config={},
                      training_config={"timesteps": 1000, "action_mode": "discrete", "reaction": "none", "seed": 0},
                      track_set={}, max_seconds=60.0, **kw)
    store.put(job)
    return job


def fake_train(*, stop=False, fail=None, steps=(250, 500, 750, 1000), calls=None):
    """学習の代わり。進み具合を通知して、モデルのファイルを置くだけ。"""
    def train(job, *, on_progress=None, on_checkpoint=None, out_dir="models", resolve_model=None):
        if calls is not None:
            calls.append({"parent": resolve_model(job.parent_model_id) if job.parent_model_id and resolve_model else None})
        for done in steps:
            if on_progress:
                on_progress(done, steps[-1])
        if fail:
            raise fail
        path = Path(out_dir) / job.training_id / "model.zip"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"model-bytes")
        return {"model_uri": str(path), "stopped_by_time_limit": stop, "train_seconds": 12.5, "timesteps_done": steps[-1]}
    return train


def fake_measure(model_path, job):
    return ({"fixed": {"completed": 3, "courses": 3, "total_time": 35.2, "lap_times": {"oval": 4.8}, "respawns": {"oval": 0}},
             "validation": {"episodes": 20, "wide": {"completion_rate": 0.5, "mean_lap_time": 9.5}}, "version": "v5"},
            {"dt": 0.2, "laps": {"oval": {"completed": True, "lap_time": 4.8, "respawns": 0, "frames": [[0, 0, 0]]}}})


def test_completed_job_uploads_model_and_laps_and_records_the_result(tmp_path):
    store, storage = LocalJobStore(tmp_path / "jobs"), FakeStorage()
    _job(store)
    job = run_worker(store, storage, "t1", tmp_path / "work", train=fake_train(), measure=fake_measure)
    assert job.status == JobStatus.COMPLETED and job.progress == 1.0
    assert storage.uploaded_models["t1"] == b"model-bytes" and storage.laps["t1"]["laps"]["oval"]["lap_time"] == 4.8
    saved = store.get("t1")
    assert saved.model_uri == "s3://bucket/models/t1/model.zip"
    ev = saved.evaluation_result
    assert ev["fixed"]["total_time"] == 35.2 and ev["validation"]["episodes"] == 20 and ev["has_laps"] is True
    assert ev["train_seconds"] == 12.5 and ev["timesteps_done"] == 1000
    assert not (tmp_path / "work").exists()  # 作業の場所は、片付ける


def test_progress_never_reaches_100_percent_before_the_result_is_ready(tmp_path):
    store, seen = LocalJobStore(tmp_path / "jobs"), []
    _job(store)

    class Spy(LocalJobStore):
        def put(self, job):
            seen.append((job.status.value, job.progress))
            super().put(job)

    spy = Spy(tmp_path / "jobs")
    run_worker(spy, FakeStorage(), "t1", tmp_path / "work", train=fake_train(steps=tuple(range(100, 1001, 100))), measure=fake_measure)
    running = [p for s, p in seen if s == "RUNNING"]
    assert running and max(running) <= 0.95  # 学習が終わっても、計測が終わるまで、100%にはしない
    assert seen[-1] == ("COMPLETED", 1.0)


def test_time_limit_stop_records_budget_exceeded_and_uploads_no_laps(tmp_path):
    store, storage = LocalJobStore(tmp_path / "jobs"), FakeStorage()
    _job(store)
    job = run_worker(store, storage, "t1", tmp_path / "work", train=fake_train(stop=True), measure=fake_measure)
    assert job.status == JobStatus.BUDGET_EXCEEDED and "上限" in job.error
    assert storage.laps == {} and storage.uploaded_models == {}


def test_training_failure_is_recorded_not_raised(tmp_path):
    store = LocalJobStore(tmp_path / "jobs")
    _job(store)
    job = run_worker(store, FakeStorage(), "t1", tmp_path / "work", train=fake_train(fail=RuntimeError("壊れた")), measure=fake_measure)
    assert job.status == JobStatus.FAILED and "壊れた" not in job.error  # 詳細は、利用者へ出さない（ログへ）
    assert job.error == FAILURE_MESSAGE


def test_spot_interruption_ends_as_failed_with_a_friendly_message_instead_of_waiting_forever(tmp_path):
    store, storage = LocalJobStore(tmp_path / "jobs"), FakeStorage()
    _job(store)
    stop = {"now": False}

    def train(job, *, on_progress=None, **kw):
        on_progress(100, 1000)
        stop["now"] = True  # SIGTERMが来た
        on_progress(200, 1000)  # 次の進み具合の通知で、止まる
        raise AssertionError("ここには、来ない")

    job = run_worker(store, storage, "t1", tmp_path / "work", train=train, measure=fake_measure, interrupted=lambda: stop["now"])
    assert job.status == JobStatus.FAILED and "もう一度" in job.error and storage.laps == {}  # 再実行する仕組みが無いので、QUEUEDのままにしない
    assert isinstance(SpotInterrupted("x"), RuntimeError)


def test_parent_model_is_downloaded_and_missing_parent_is_reported(tmp_path):
    store, calls = LocalJobStore(tmp_path / "jobs"), []
    storage = FakeStorage(models={"parent1": b"old-model"})
    _job(store, training_id="t2", parent_model_id="parent1")
    run_worker(store, storage, "t2", tmp_path / "work", train=fake_train(calls=calls), measure=fake_measure)
    assert calls[0]["parent"].endswith("parent/parent1/model.zip")  # 元のモデルが、作業の場所に置かれる

    def train_requires_parent(job, *, resolve_model=None, **kw):
        if resolve_model(job.parent_model_id) is None:
            raise JobRequestError(f"元のモデルが見つかりません: {job.parent_model_id}")
        raise AssertionError("ここには、来ない")

    _job(store, training_id="t3", parent_model_id="nothing")
    job = run_worker(store, FakeStorage(), "t3", tmp_path / "work", train=train_requires_parent, measure=fake_measure)
    assert job.status == JobStatus.FAILED and "元のモデルが見つかりません" in job.error


def test_only_queued_jobs_can_run(tmp_path):
    store = LocalJobStore(tmp_path / "jobs")
    job = _job(store)
    job.transition(JobStatus.CANCELLED)
    store.put(job)
    with pytest.raises(JobRequestError):
        run_worker(store, FakeStorage(), "t1", tmp_path / "work", train=fake_train(), measure=fake_measure)


def test_measure_runs_the_fixed_and_validation_courses_for_real_with_pure_pursuit(monkeypatch, tmp_path):
    """計測そのもの（学習は、しない）。固定コースの成績と走行データが、画面の再生に使える形で出る。"""
    from toio_racer.learning import results
    from toio_racer.learning.evaluate import pure_pursuit_factory

    monkeypatch.setattr(results, "VALIDATION_EPISODES", 2)  # テストを短くする
    job = TrainingJob(training_id="t1", user_id="u", reward_config={}, track_set={"difficulty": "easy"},
                      training_config={"timesteps": 1000, "action_mode": "discrete", "reaction": "none", "seed": 0})
    evaluation, laps = measure_with_factory(pure_pursuit_factory, job)
    fixed = evaluation["fixed"]
    assert fixed["courses"] == 6 and set(fixed["lap_times"]) == {"oval", "fuji", "suzuka-circuit", "suzuka-south", "tsukuba-circuit", "mobility-resort-motegi"} and fixed["completed"] >= 1
    assert evaluation["validation"]["episodes"] == 2 and "wide" in evaluation["validation"] and "same" in evaluation["validation"]
    assert evaluation["version"] == "v9"
    assert laps["dt"] > 0 and set(laps["laps"]) == set(fixed["lap_times"])
    frames = laps["laps"]["tsukuba-circuit"]["frames"]  # 学習結果のシミュレーターで再生する筑波サーキット（#607）
    assert len(frames) > 10 and len(frames[0]) == 3  # [x, y, 向き]。トップページの再生と同じ形
    motegi = laps["laps"]["mobility-resort-motegi"]["frames"]  # もてぎも計測して保存する（#614）
    assert len(motegi) > 10 and len(motegi[0]) == 3
    json.dumps(laps)  # そのまま、JSONにできる


class FakeS3:
    class ClientError(Exception):
        def __init__(self, code):
            self.response = {"Error": {"Code": code}}

    def __init__(self):
        self.files, self.objects = {}, {}

    def upload_file(self, path, bucket, key):
        self.files[(bucket, key)] = Path(path).read_bytes()

    def put_object(self, Bucket, Key, ContentType, Body):
        self.objects[(Bucket, Key)] = (ContentType, Body)

    def download_file(self, bucket, key, dest):
        if (bucket, key) not in self.files:
            raise self.ClientError("404")
        Path(dest).write_bytes(self.files[(bucket, key)])


def test_s3_storage_keys_match_what_the_api_reads(tmp_path):
    s3 = FakeS3()
    storage = S3ResultStorage("bucket", client=s3)
    model = tmp_path / "model.zip"
    model.write_bytes(b"abc")
    assert storage.upload_model("t1", model) == "s3://bucket/models/t1/model.zip"
    storage.upload_laps("t1", {"dt": 0.2, "laps": {}})
    (ctype, body) = s3.objects[("bucket", "results/t1/laps.json")]  # APIの S3LapsReader が読むキー
    assert ctype == "application/json" and json.loads(body) == {"dt": 0.2, "laps": {}}
    assert storage.download_model("t1", tmp_path / "x" / "model.zip") is True and (tmp_path / "x" / "model.zip").read_bytes() == b"abc"
    assert storage.download_model("nothing", tmp_path / "y" / "model.zip") is False
    with pytest.raises(ValueError):
        S3ResultStorage("", client=s3)


def test_s3_storage_does_not_hide_other_errors(tmp_path):
    class Broken(FakeS3):
        def download_file(self, bucket, key, dest):
            raise self.ClientError("403")

    with pytest.raises(FakeS3.ClientError):
        S3ResultStorage("bucket", client=Broken()).download_model("t1", tmp_path / "m.zip")  # 権限の問題などは、隠さない


def test_train_image_workflow_pushes_to_the_repository_the_task_definition_uses_and_hides_the_account():
    """イメージの登録のworkflowは、土台のタスク定義が読むECR（latest）へ置き、アカウントIDを出さない。"""
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    wf = (root / ".github/workflows/train-image.yml").read_text(encoding="utf-8")
    foundation = (root / "infra/foundation.yml").read_text(encoding="utf-8")
    assert 'RepositoryName: !Sub "${Prefix}-train"' in foundation and "Default: toio-lab" in foundation  # 土台のECR名は、toio-lab-train
    assert "REPOSITORY: toio-lab-train" in wf
    assert ":latest" in foundation and ":latest" in wf  # タスク定義は、latestを読む
    assert "::add-mask::$ACCOUNT" in wf
    assert "worker --help" in wf  # 登録する前に、入口が動くことを確かめる
    dockerfile = (root / "Dockerfile").read_text(encoding="utf-8")
    assert '".[aws]"' in dockerfile and "boto3" in (root / "pyproject.toml").read_text(encoding="utf-8")


def test_image_contains_only_the_fixed_course_data_from_app_and_the_ci_checks_it():
    """イメージには、固定コースのデータ（計測に使う）だけを入れる。無いと、学習のあとの計測で失敗する（#165）。"""
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    ignore = (root / ".dockerignore").read_text(encoding="utf-8").splitlines()
    dockerfile = (root / "Dockerfile").read_text(encoding="utf-8")
    assert "app/*" in ignore and "!app/results/benchmark_*.json" in ignore and "app" not in ignore  # appごとは外さない
    assert ignore.index("app/*") < ignore.index("!app/results") < ignore.index("app/results/*") < ignore.index("!app/results/benchmark_*.json")
    assert "COPY app/results/benchmark_*.json ./app/results/" in dockerfile
    assert list((root / "app/results").glob("benchmark_*.json"))  # 入れるファイルが、実際にある
    docker_ci = (root / ".github/workflows/docker.yml").read_text(encoding="utf-8")
    assert "benchmark.load()" in docker_ci  # CIが、イメージの中で、読めることを確かめる


def test_worker_failure_shows_users_only_the_friendly_message_and_logs_the_detail(tmp_path, capsys):
    """内部の情報（パス・バケット名など）を含みうる例外の文面は、画面へ出さず、ログへ出す（#165）。"""
    store = LocalJobStore(tmp_path / "jobs")
    _job(store)

    def measure(model_path, job):
        raise FileNotFoundError("/app/app/results/benchmark_v5.json")

    job = run_worker(store, FakeStorage(), "t1", tmp_path / "work", train=fake_train(), measure=measure)
    assert job.status == JobStatus.FAILED and job.error == FAILURE_MESSAGE and "/app/" not in job.error
    assert "FileNotFoundError" in capsys.readouterr().out  # 詳細は、ログ（標準出力）へ


def test_a_resume_with_a_different_action_mode_is_refused_with_a_reason(monkeypatch, tmp_path):
    """続きのモデルと、操作のしかたが違うと、SB3が「Action spaces do not match」で落ちる（#178）。理由つきで断る（学習は実行しない）。"""
    from toio_racer.jobs.runner import submit_job, train_with_pipeline
    from toio_racer.learning import train as train_module

    def boom(**kwargs):
        raise ValueError("Action spaces do not match: Discrete(13) != Box(-1.0, 1.0, (2,), float32)")

    monkeypatch.setattr(train_module, "train", boom)
    store = LocalJobStore(tmp_path / "jobs")
    job = submit_job(store, user_id="google:1", training_config={"timesteps": 1000}, parent_model_id="parent1")
    model = tmp_path / "parent.zip"
    model.write_bytes(b"x")
    with pytest.raises(JobRequestError, match="操作のしかた"):
        train_with_pipeline(job, out_dir=str(tmp_path / "out"), resolve_model=lambda _id: str(model))

    def other(**kwargs):  # 別のエラーは、そのまま（理由を変えない）
        raise ValueError("something else")

    monkeypatch.setattr(train_module, "train", other)
    with pytest.raises(ValueError, match="something else"):
        train_with_pipeline(job, out_dir=str(tmp_path / "out"), resolve_model=lambda _id: str(model))
