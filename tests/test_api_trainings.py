"""学習の依頼API（#141）のテスト。AWSには接続せず、学習も実行しない（#25）。"""

import json

import pytest

from toio_racer.api.auth import issue_session
from toio_racer.api.handler import Config, handle
from toio_racer.api.launcher import LaunchError
from toio_racer.api.trainings import Limits, TrainingService, jst_date
from toio_racer.jobs.model import JobStatus
from toio_racer.jobs.store import LocalJobStore

SECRET = "test-secret-not-real"
NOW = "2026-12-22T10:00:00Z"  # 日本時間 19:00


class FakeLauncher:
    def __init__(self, fail=False):
        self.fail, self.started = fail, []

    def start(self, job):
        if self.fail:
            raise LaunchError("capacity: 空きがありません（内部の詳細）")
        self.started.append(job.training_id)
        return "arn:fake"


@pytest.fixture
def parts(tmp_path):
    store = LocalJobStore(tmp_path)
    launcher = FakeLauncher()
    svc = TrainingService(store, launcher, limits=Limits(per_user_daily=3, global_daily=5), now=lambda: NOW,
                          read_laps=lambda i: {"dt": 0.2, "laps": {"oval": {"frames": [[0, 0, 0]]}}} if i == "done1" else None)
    return store, launcher, svc


SMALL = {"training_config": {"timesteps": 1000}}
BIG = {"training_config": {"timesteps": 200_000, "action_mode": "discrete"}}  # 概算 約$0.001（Spot）。予算を絞ったサービスで、断られる側にする


def tight(store, launcher):
    """予算を、極端に絞ったサービス（今の料金の概算では、上限の100万ステップでも、$0.10には届かないため）。"""
    return TrainingService(store, launcher, budget=0.0001, now=lambda: NOW)


def test_create_accepts_and_launches_and_reports_remaining(parts):
    store, launcher, svc = parts
    status, body = svc.create("google:1", SMALL)
    assert status == 202
    job = body["training"]
    assert job["status"] == "QUEUED" and launcher.started == [job["training_id"]]
    assert body["limits"] == {"per_user_daily": 3, "used_today": 1, "remaining_today": 2}
    assert "user_id" not in job and "model_uri" not in job and "checkpoint_uri" not in job  # 内部の情報は返さない


def test_per_user_daily_limit_is_enforced_on_the_server(parts):
    _, launcher, svc = parts
    for _ in range(3):
        assert svc.create("google:1", SMALL)[0] == 202
    status, body = svc.create("google:1", SMALL)
    assert status == 429 and "上限（3回）" in body["error"] and body["limits"]["remaining_today"] == 0
    assert len(launcher.started) == 3  # 4回目は、起動していない
    assert svc.create("google:2", SMALL)[0] == 202  # 別の利用者は、まだできる


def test_global_daily_limit_protects_the_total_cost(parts):
    _, launcher, svc = parts
    for user in ("a", "b"):
        for _ in range(3 if user == "a" else 2):
            assert svc.create(f"google:{user}", SMALL)[0] == 202
    status, body = svc.create("google:c", SMALL)  # 全体で5回に達した
    assert status == 429 and "全体" in body["error"] and len(launcher.started) == 5


@pytest.mark.parametrize("users, message", [(["a"] * 3, "上限（3回）"), (["a", "a", "b", "b", "c"], "全体")])
def test_negative_saved_values_cannot_exceed_the_daily_limits(parts, users, message):
    """上限は、保存した依頼の件数で数える。保存値の数が負でも、利用者ごと・全体の上限を超えられない（#382）。"""
    store, launcher, svc = parts
    for user in users:
        assert svc.create(f"google:{user}", SMALL)[0] == 202
    for job in store.list():
        job.attempts, job.progress, job.actual_cost_estimate = -5, -5.0, -5.0
        store.put(job)
    status, body = svc.create("google:a", SMALL)
    assert status == 429 and message in body["error"] and body["limits"]["remaining_today"] == 0
    assert len(launcher.started) == len(users)  # 上限の後は、起動していない


def test_day_boundary_is_japan_time_and_rejected_runs_are_not_counted(parts, tmp_path):
    assert jst_date("2026-12-22T14:59:59Z") == "2026-12-22" and jst_date("2026-12-22T15:00:00Z") == "2026-12-23"
    store, launcher, svc = parts
    assert tight(store, launcher).create("google:1", BIG)[0] == 422
    assert svc.create("google:1", {"training_config": {"timesteps": 10}})[0] == 400  # 範囲外
    assert svc.list("google:1")[1]["limits"]["used_today"] == 0  # 断った依頼は、数えない
    later = TrainingService(store, launcher, limits=Limits(3, 5), now=lambda: "2026-12-22T15:00:00Z")  # 日本時間で、翌日
    assert svc.create("google:1", SMALL)[0] == 202 and later.list("google:1")[1]["limits"]["used_today"] == 0


def test_budget_exceeded_is_refused_with_a_reason_and_not_launched(parts):
    store, launcher, svc = parts
    assert svc.create("google:1", BIG)[0] == 202  # 通常の予算（$0.10）なら、通る
    launcher.started.clear()
    status, body = tight(store, launcher).create("google:1", BIG)
    assert status == 422 and "予算" in body["error"] and body["budget"] == 0.0001
    assert launcher.started == []  # 起動していない


def test_launch_failure_is_reported_simply_and_not_counted(tmp_path):
    store = LocalJobStore(tmp_path)
    svc = TrainingService(store, FakeLauncher(fail=True), now=lambda: NOW)
    status, body = svc.create("google:1", SMALL)
    assert status == 503 and "もう一度" in body["error"] and "内部の詳細" not in json.dumps(body, ensure_ascii=False)
    [job] = store.list()
    assert job.status == JobStatus.FAILED and "内部の詳細" not in job.error  # 内部の詳細は、利用者へ見せない
    assert svc.list("google:1")[1]["limits"]["used_today"] == 0


def test_bad_requests_are_400(parts):
    _, _, svc = parts
    assert svc.create("google:1", {"nope": 1})[0] == 400
    assert svc.create("google:1", {"training_config": {"timesteps": 5000, "action_mode": "x"}})[0] == 400
    assert svc.create("google:1", {"training_config": {"timesteps": 5000}, "reward_config": {"unknown": 1}})[0] == 400
    assert svc.create("google:1", {"training_config": {"timesteps": 5000}, "track_set": {"shape": "none"}})[0] == 400


def test_parent_model_must_have_the_same_action_mode(parts):
    """選択式のモデルを、なめらか（連続）で続けると、モデルを読み込めず、学習が失敗する（#178）。依頼の時点で断る。"""
    store, launcher, svc = parts
    disc = {"training_config": {"timesteps": 1000, "action_mode": "discrete"}}
    pid = svc.create("google:1", disc)[1]["training"]["training_id"]
    job = store.get(pid)
    job.transition(JobStatus.RUNNING); job.transition(JobStatus.EVALUATING); job.transition(JobStatus.COMPLETED)
    store.put(job)
    started = len(launcher.started)
    status, body = svc.create("google:1", {"training_config": {"timesteps": 1000, "action_mode": "continuous"}, "parent_model_id": pid})
    assert status == 400 and "操作のしかた" in body["error"]
    assert len(launcher.started) == started  # 起動もしない（費用がかからない）
    # 既定（連続）で続けようとしても、同じ。選択式なら、通る
    assert svc.create("google:1", {**SMALL, "parent_model_id": pid})[0] == 400
    assert svc.create("google:1", {**disc, "parent_model_id": pid})[0] == 202


def test_parent_model_must_be_own_completed_training(parts):
    store, _, svc = parts
    mine = svc.create("google:1", SMALL)[1]["training"]["training_id"]
    other = svc.create("google:2", SMALL)[1]["training"]["training_id"]
    for pid in (mine, other, "nothing"):  # 完了していない・他人の・存在しない
        assert svc.create("google:1", {**SMALL, "parent_model_id": pid})[0] == 400
    job = store.get(mine)
    job.transition(JobStatus.RUNNING)
    job.transition(JobStatus.EVALUATING)
    job.transition(JobStatus.COMPLETED)
    store.put(job)
    status, body = svc.create("google:1", {**SMALL, "parent_model_id": mine})
    assert status == 202 and body["training"]["parent_model_id"] == mine
    assert svc.create("google:2", {**SMALL, "parent_model_id": mine})[0] == 400  # 他人のモデルは使えない


def test_list_and_get_show_only_own_trainings_newest_first(parts):
    store, _, svc = parts
    a = svc.create("google:1", SMALL)[1]["training"]["training_id"]
    b = svc.create("google:1", SMALL)[1]["training"]["training_id"]
    other = svc.create("google:2", SMALL)[1]["training"]["training_id"]
    ids = [t["training_id"] for t in svc.list("google:1")[1]["trainings"]]
    assert set(ids) == {a, b} and other not in ids
    assert svc.get("google:1", a)[0] == 200
    assert svc.get("google:1", other)[0] == 404 and svc.get("google:1", "nothing")[0] == 404  # 他人のものは、無いのと同じ


def test_laps_only_for_own_completed_trainings(parts):
    store, _, svc = parts
    tid = svc.create("google:1", SMALL)[1]["training"]["training_id"]
    assert svc.laps("google:1", tid)[0] == 404  # まだ完了していない
    job = store.get(tid)
    job.training_id = "done1"
    job.transition(JobStatus.RUNNING); job.transition(JobStatus.EVALUATING); job.transition(JobStatus.COMPLETED)
    store.put(job)
    status, body = svc.laps("google:1", "done1")
    assert status == 200 and body["dt"] == 0.2
    assert svc.laps("google:2", "done1")[0] == 404


def test_options_and_estimate_give_the_screen_its_defaults(parts):
    _, _, svc = parts
    status, opt = svc.options("google:1")
    assert opt["courses"] == ["normal", "hard", "expert"]  # 学習に使うコースの三択（#338）
    assert status == 200 and opt["modes"]["standard"] == 200_000 and opt["reward_defaults"]["progress"] == 1.0
    # アウト・イン・アウト（#561）の項目も、初期値・範囲・検証がそろっていること（#581）
    assert opt["reward_defaults"]["racing_line"] == 0.0 and opt["reward_defaults"]["edge_start"] == 0.6
    assert opt["reward_ranges"]["racing_line"] == [0.0, 1.0] and opt["reward_ranges"]["edge_start"] == [0.3, 0.95]
    status, est = svc.estimate({"training_config": {"mode": "quick"},
                                "reward_config": {"racing_line": 0.5, "edge_start": 0.85}})
    assert status == 200 and est["allowed"] is True
    assert opt["budget"] == 0.10 and opt["limits"]["remaining_today"] == 3 and "discrete" in opt["action_modes"] and {"lookahead", "lookahead_speed"} <= set(opt["action_modes"])
    status, est = svc.estimate({"training_config": {"mode": "quick", "action_mode": "discrete"}})
    assert status == 200 and est["allowed"] is True and 0 < est["estimated_cost"] < 0.10
    status, est = tight(parts[0], parts[1]).estimate(BIG)
    assert status == 200 and est["allowed"] is False and "予算" in est["reason"]
    assert svc.estimate({"training_config": {"timesteps": 3}})[0] == 400


# ---- ハンドラー経由（ログイン・パス・本文） ----
def _call(config, method, path, body=None, token=None, raw=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    event = {"requestContext": {"http": {"method": method, "path": path}}, "rawPath": path, "headers": headers}
    if body is not None or raw is not None:
        event["body"] = raw if raw is not None else json.dumps(body)
    res = handle(event, config)
    return res["statusCode"], json.loads(res["body"])


@pytest.fixture
def api(parts):
    token, _ = issue_session("google:1", SECRET)
    return Config(session_secret=SECRET, verify_google=lambda t: {}, trainings=parts[2]), token


def test_trainings_api_requires_login(api):
    config, _ = api
    for method, path in (("GET", "/trainings"), ("POST", "/trainings"), ("GET", "/trainings/x"), ("GET", "/trainings/options"),
                         ("POST", "/trainings/estimate"), ("GET", "/trainings/x/laps")):
        assert _call(config, method, path)[0] == 401
    assert _call(config, "GET", "/trainings", token="bad")[0] == 401


def test_trainings_api_end_to_end_through_the_handler(api):
    config, token = api
    status, body = _call(config, "POST", "/trainings", SMALL, token)
    assert status == 202
    tid = body["training"]["training_id"]
    assert _call(config, "GET", "//trainings/", token=token)[1]["trainings"][0]["training_id"] == tid  # 二重・末尾のスラッシュ
    assert _call(config, "GET", f"/trainings/{tid}", token=token)[0] == 200
    assert _call(config, "GET", "/trainings/options", token=token)[0] == 200
    assert _call(config, "POST", "/trainings/estimate", SMALL, token)[0] == 200
    assert _call(config, "GET", "/trainings/nothing", token=token)[0] == 404
    assert _call(config, "DELETE", f"/trainings/{tid}", token=token)[0] == 404  # 未対応の操作


def test_invalid_json_body_is_400_and_unconfigured_service_is_503(api):
    config, token = api
    assert _call(config, "POST", "/trainings", token=token, raw="{not json")[0] == 400
    assert _call(config, "POST", "/trainings", token=token, raw="[1,2]")[0] == 400
    assert _call(config, "POST", "/trainings", token=token, raw="")[0] == 400  # 空の本文は、学習回数が無いので、断る
    off = Config(session_secret=SECRET, verify_google=lambda t: {}, trainings=None)
    assert _call(off, "GET", "/trainings", token=token)[0] == 503
    assert _call(off, "GET", "/me", token=token)[0] == 200  # ログインのAPIは、影響を受けない


def test_training_start_is_off_until_the_runtime_exists(tmp_path):
    """学習の実行基盤（コンテナ）ができるまでは、依頼を受け付けず、保存もしない（#142で、オンにする）。"""
    store = LocalJobStore(tmp_path)
    svc = TrainingService(store, None, now=lambda: NOW)
    status, body = svc.create("google:1", SMALL)
    assert status == 503 and "準備中" in body["error"] and store.list() == []
    assert svc.options("google:1")[0] == 200 and svc.estimate(SMALL)[0] == 200  # 設定の取得と概算は、使える


def test_env_builds_the_service_and_start_is_off_by_default():
    from toio_racer.api.handler import _trainings_from_env

    class _NoAws:
        pass

    env = {"JOB_TABLE": "jobs", "CLUSTER_NAME": "c", "TASK_FAMILY": "f", "SUBNET_IDS": "s1, s2", "SECURITY_GROUP_IDS": "g1",
           "DAILY_LIMIT_PER_USER": "7", "DAILY_LIMIT_ALL": "9"}
    import toio_racer.jobs.dynamo_store as ds

    original = ds.DynamoJobStore.__init__
    ds.DynamoJobStore.__init__ = lambda self, table, client=None: (setattr(self, "table", table), setattr(self, "client", _NoAws()))[0]
    try:
        svc = _trainings_from_env(env)
        assert svc.launcher is None and svc.limits.per_user_daily == 7 and svc.limits.global_daily == 9  # 既定は、オフ
        assert _trainings_from_env({}) is None  # テーブルが無ければ、学習のAPI自体を使わない
    finally:
        ds.DynamoJobStore.__init__ = original


def test_track_set_accepts_a4_fit_and_sharp_curves_for_the_screen_preset_and_rejects_bad_shapes():
    """学習画面の「A4に収まる細い道」の選択肢（fit_a4・min_radius_ratio）を受け付ける。形が違う指定は、理由つきで断る。"""
    from toio_racer.jobs.runner import JobRequestError, conditions_from_track_set, validate_request

    ok = {"difficulty": "standard", "fit_a4": True, "min_radius_ratio": 0.4}
    _, _, ts = validate_request({"mode": "quick"}, {}, ok)
    cond = conditions_from_track_set(ts)
    assert cond.fit_a4 is True and cond.min_radius_ratio == 0.4
    for bad in ({"fit_a4": "maybe"}, {"min_radius_ratio": "x"}, {"width": 5}, {"width": [1]}, {"unknown": 1}):
        with pytest.raises(JobRequestError):
            validate_request({"mode": "quick"}, {}, bad)


def test_training_request_is_recorded_with_the_user_id_only(api):
    """学習の依頼を、誰がしたか、サーバー側の利用記録に残す（#273）。名前・メールは、ここには書かない。"""
    config, token = api
    records = []
    config.usage_log = lambda event, user_id, **fields: records.append((event, user_id, fields))
    assert _call(config, "POST", "/trainings", SMALL, token)[0] == 202
    assert records == [("training_create", "google:1", {"status": "202"})]
    assert _call(config, "GET", "/trainings", token=token)[0] == 200
    assert len(records) == 1  # 読むだけの操作は、記録しない
