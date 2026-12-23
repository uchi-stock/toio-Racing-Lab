"""学習ジョブの管理のテスト（#4）。学習は実行しない。偽のtrainerで、状態・費用・予算・実行制御を確かめる。"""

import json

import pytest

from toio_racer.jobs import cost
from toio_racer.jobs.__main__ import main as cli_main
from toio_racer.jobs.model import TERMINAL, TRANSITIONS, InvalidTransition, JobStatus, TrainingJob
from toio_racer.jobs.runner import (
    FAILURE_MESSAGE,
    JobRequestError,
    SpotInterrupted,
    cancel_job,
    conditions_from_track_set,
    run_job,
    submit_job,
    validate_request,
)
from toio_racer.jobs.store import JobNotFound, LocalJobStore
from toio_racer.learning.train import JobCallback

S = JobStatus


@pytest.fixture
def store(tmp_path):
    return LocalJobStore(tmp_path / "jobs")


def submit(store, **over):
    kw = dict(user_id="u1", training_config={"mode": "quick"})
    kw.update(over)
    return submit_job(store, new_id=lambda: "job1", **kw)


# ---- 状態遷移 ----
def test_all_statuses_are_defined_in_the_transition_table():
    assert set(TRANSITIONS) == set(JobStatus)
    assert {s.value for s in JobStatus} == {
        "QUEUED", "RUNNING", "CHECKPOINTING", "EVALUATING", "COMPLETED", "FAILED", "CANCELLED", "BUDGET_EXCEEDED"}
    assert all(not TRANSITIONS[s] for s in TERMINAL)


def test_invalid_transitions_are_rejected():
    job = TrainingJob("j", "u", {}, {}, {})
    with pytest.raises(InvalidTransition):
        job.transition(S.COMPLETED)  # QUEUED から、いきなり完了にはできない
    job.transition(S.RUNNING)
    job.transition(S.CANCELLED)
    assert job.completed_at is not None
    with pytest.raises(InvalidTransition):
        job.transition(S.RUNNING)  # 終わったジョブは、動かせない


def test_job_roundtrips_through_dict():
    job = TrainingJob("j", "u", {"speed": 0.5}, {"timesteps": 1000}, {"shape": "oval"}, parent_model_id="p")
    job.transition(S.RUNNING)
    assert TrainingJob.from_dict(json.loads(json.dumps(job.to_dict()))) == job


# ---- 保存 ----
def test_local_store_put_get_list(store):
    a = submit(store)
    assert store.get("job1") == a
    assert [j.training_id for j in store.list(user_id="u1")] == ["job1"]
    assert store.list(user_id="other") == [] and store.list(status=S.COMPLETED) == []
    with pytest.raises(JobNotFound):
        store.get("none")
    with pytest.raises(ValueError):
        store.get("../etc")


# ---- 依頼の検証 ----
def test_modes_set_default_timesteps():
    for mode, steps in cost.MODES.items():
        tc, _, _ = validate_request({"mode": mode}, None, None)
        assert tc["timesteps"] == steps and tc["action_mode"] == "continuous" and tc["reaction"] == "none"


@pytest.mark.parametrize("tc", [
    {"timesteps": 10}, {"timesteps": 10**9}, {"timesteps": "many"}, {"timesteps": 5000, "action_mode": "warp"},
    {"timesteps": 5000, "reaction": "instant"}, {"mode": "huge"}, {"timesteps": 5000, "gpu": True},
])
def test_invalid_training_config_is_rejected(tc):
    with pytest.raises(JobRequestError):
        validate_request(tc, None, None)


def test_invalid_reward_and_track_set_are_rejected():
    with pytest.raises(JobRequestError):
        validate_request({"timesteps": 5000}, {"bogus": 1}, None)
    with pytest.raises(JobRequestError):
        validate_request({"timesteps": 5000}, None, {"shape": "zigzag"})
    with pytest.raises(JobRequestError):
        validate_request({"timesteps": 5000}, None, {"width": (130, 140)})  # 走行不能な条件
    with pytest.raises(JobRequestError):
        validate_request({"timesteps": 5000}, None, {"colour": "red"})


def test_track_set_to_conditions():
    assert conditions_from_track_set({}) is None
    c = conditions_from_track_set({"difficulty": "hard", "shape": "oval", "width": (50, 60)})
    assert c.shape == "oval" and c.width == (50.0, 60.0)


def test_user_id_required(store):
    with pytest.raises(JobRequestError):
        submit(store, user_id="")


# ---- 費用と予算 ----
def test_estimate_matches_measured_benchmark():
    # 連続値20万ステップは、1 vCPUで約91秒（実寸の物理での実測。docs/benchmark-phase1.md）
    est = cost.estimate(200_000, "continuous", "none")
    assert est.seconds == pytest.approx(91.3, abs=1.0)
    assert 0 < est.cost < 0.01  # 目標の1回 $0.10 より、2桁ほど小さい


def test_spot_is_cheaper_than_on_demand():
    spot = cost.estimate(200_000, "discrete", res=cost.Resources(spot=True))
    full = cost.estimate(200_000, "discrete", res=cost.Resources(spot=False))
    assert spot.cost == pytest.approx(full.cost * cost.SPOT_FACTOR)


def test_every_mode_fits_the_default_budget():
    for steps in cost.MODES.values():
        for (am, rx) in cost.STEPS_PER_SECOND:
            ok, _ = cost.check_budget(cost.estimate(steps, am, rx, cost.Resources(spot=False)))
            assert ok, (steps, am, rx)


def test_max_seconds_is_consistent_with_budget():
    res = cost.Resources()
    assert cost.actual_cost(cost.max_seconds_for_budget(0.1, res), res) == pytest.approx(0.1)


def test_over_budget_job_is_not_started(store):
    job = submit(store, training_config={"timesteps": 1_000_000, "action_mode": "discrete"}, budget=0.001)
    assert job.status == S.BUDGET_EXCEEDED and "予算" in job.error
    assert store.get("job1").status == S.BUDGET_EXCEEDED
    with pytest.raises(JobRequestError):
        run_job(store, "job1", lambda j, **k: {})  # 開始させない


# ---- 実行 ----
def fake_trainer(job, on_progress, on_checkpoint, **result):
    for done in range(0, job.training_config["timesteps"] + 1, job.training_config["timesteps"] // 10):
        on_progress(done, job.training_config["timesteps"])
        if done == job.training_config["timesteps"] // 2:
            on_checkpoint("/ckpt/checkpoint.zip", done)
    return {"model_uri": "/models/m.zip", "validation": {"ppo": {"completion_rate": 1.0}}, **result}


def test_successful_run_goes_through_the_states(store):
    submit(store)
    seen = []
    orig = store.put
    store.put = lambda j: (seen.append(j.status), orig(j))[1]
    job = run_job(store, "job1", fake_trainer, clock=iter([0.0, 120.0]).__next__)
    assert job.status == S.COMPLETED and job.progress == 1.0 and job.attempts == 1
    assert job.model_uri == "/models/m.zip" and job.checkpoint_uri == "/ckpt/checkpoint.zip"
    assert job.evaluation_result == {"ppo": {"completion_rate": 1.0}}
    assert job.started_at and job.completed_at
    assert job.actual_cost_estimate == pytest.approx(cost.actual_cost(120.0), abs=1e-6)
    for s in (S.RUNNING, S.CHECKPOINTING, S.EVALUATING, S.COMPLETED):
        assert s in seen
    assert store.get("job1") == job


def test_time_limit_stops_job_but_keeps_checkpoint(store):
    submit(store)
    job = run_job(store, "job1", lambda j, **k: fake_trainer(j, **k, stopped_by_time_limit=True))
    assert job.status == S.BUDGET_EXCEEDED and "上限" in job.error
    assert job.checkpoint_uri == "/ckpt/checkpoint.zip"


def test_failure_is_recorded(store):
    submit(store)

    def boom(job, **kw):
        raise RuntimeError("メモリ不足")

    job = run_job(store, "job1", boom)
    assert job.status == S.FAILED and job.error == FAILURE_MESSAGE
    assert "メモリ不足" not in job.error  # 例外の文面（内部の情報を含みうる）は、利用者へ出さない（#165）


def test_spot_interruption_requeues_then_resumes_from_checkpoint(store):
    submit(store)
    calls = []

    def flaky(job, on_progress, on_checkpoint):
        calls.append(job.checkpoint_uri)
        if len(calls) == 1:
            on_checkpoint("/ckpt/checkpoint.zip", 100)
            raise SpotInterrupted("Spotが回収されました")
        return {"model_uri": "/m.zip", "validation": {}}

    job = run_job(store, "job1", flaky)
    assert job.status == S.QUEUED and job.attempts == 1 and job.checkpoint_uri == "/ckpt/checkpoint.zip"
    job = run_job(store, "job1", flaky)  # 再実行は、チェックポイントを引き継ぐ
    assert calls == [None, "/ckpt/checkpoint.zip"]
    assert job.status == S.COMPLETED and job.attempts == 2


def test_repeated_interruptions_end_in_failure(store):
    submit(store)

    def always(job, **kw):
        raise SpotInterrupted("回収")

    for _ in range(3):
        job = run_job(store, "job1", always)
    assert job.status == S.FAILED and job.attempts == 3


def test_cancel(store):
    submit(store)
    assert cancel_job(store, "job1").status == S.CANCELLED
    with pytest.raises(JobRequestError):
        run_job(store, "job1", lambda j, **k: {})


# ---- 学習のコールバック（学習は実行しない。模型で確かめる）----
class StubModel:
    def __init__(self):
        self.num_timesteps, self.saved = 0, []

    def save(self, path):
        self.saved.append((path, self.num_timesteps))


def make_cb(model, **kw):
    t = [0.0]
    cb = JobCallback(total=1000, clock=lambda: t[0], **kw)
    cb.init_callback(model)
    cb.on_training_start({}, {})
    return cb, t


def test_callback_saves_checkpoints_and_reports_progress():
    m, prog, ckpt = StubModel(), [], []
    cb, _ = make_cb(m, checkpoint_every=300, checkpoint_path="c.zip",
                    on_progress=lambda d, t: prog.append(d), on_checkpoint=lambda p, d: ckpt.append(d))
    for n in range(100, 1001, 100):
        m.num_timesteps = n
        assert cb.on_step() is True
    assert prog[0] == 100 and prog[-1] == 1000
    assert ckpt == [300, 600, 900] and [s for _, s in m.saved] == [300, 600, 900]


def test_callback_stops_at_time_limit_after_saving():
    m, ckpt = StubModel(), []
    cb, t = make_cb(m, max_seconds=60, checkpoint_path="c.zip", on_checkpoint=lambda p, d: ckpt.append(d))
    m.num_timesteps = 100
    assert cb.on_step() is True
    t[0], m.num_timesteps = 61.0, 200
    assert cb.on_step() is False
    assert cb.stopped_by_time_limit and ckpt == [200] and m.saved == [("c.zip", 200)]


# ---- CLI ----
def test_cli_estimate(capsys):
    assert cli_main(["estimate", "--mode", "standard"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["allowed"] and out["timesteps"] == 200_000
    assert cli_main(["estimate", "--timesteps", "1000000", "--budget", "0.001"]) == 3
    assert cli_main(["estimate", "--timesteps", "5"]) == 2


@pytest.mark.parametrize("mode", ["lookahead", "lookahead_speed", "lookahead_speed_residual"])
def test_lookahead_modes_are_accepted_with_no_reaction_and_have_a_cost_estimate(mode):
    """先読み方式（#287）は、受け付ける。費用の見積もりも出る。"""
    tc, _, _ = validate_request({"mode": "quick", "action_mode": mode}, None, None)
    assert tc["action_mode"] == mode and tc["reaction"] == "none"
    est = cost.estimate(tc["timesteps"], tc["action_mode"], tc["reaction"], cost.Resources())
    assert est.seconds > 0 and est.cost > 0


@pytest.mark.parametrize("mode", ["lookahead", "lookahead_speed", "lookahead_speed_residual"])
@pytest.mark.parametrize("reaction", ["fast", "human"])
def test_lookahead_modes_reject_a_reaction_delay(mode, reaction):
    """先読み方式は、反応の遅れを、まだ指定できない。"""
    with pytest.raises(JobRequestError, match="反応の遅れ"):
        validate_request({"mode": "quick", "action_mode": mode, "reaction": reaction}, None, None)
