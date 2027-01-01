"""学習結果のLLM解説（#168）のテスト。LLMは差し替えて、AWS・Bedrockへは接続しない。"""

import json

import pytest

from toio_racer.api.auth import issue_session
from toio_racer.api.explanation import REWARD_MEANINGS, BedrockExplainer, ExplanationLimits, ExplanationUnavailable, build_prompt
from toio_racer.api.handler import Config, handle
from toio_racer.api.trainings import TrainingService
from toio_racer.jobs.model import JobStatus, TrainingJob
from toio_racer.jobs.runner import REWARD_RANGES
from toio_racer.jobs.store import LocalJobStore

SECRET = "test-secret-for-explanation"  # noqa: S105 テスト用
NOW = "2026-12-26T03:00:00Z"  # 日本時間 12:00


def completed(store, training_id="done1", user_id="google:1", status=JobStatus.COMPLETED, track_set=None, **kw):
    job = TrainingJob(
        training_id=training_id, user_id=user_id,
        reward_config={"speed": 0.5, "progress": 1.0, "racing_line": 0.5, "edge_start": 0.6},
        training_config={"timesteps": 200000, "action_mode": "discrete", "reaction": "none", "seed": 0},
        track_set=track_set or {"difficulty": "normal"},
        status=status,
        created_at="2026-12-25T03:00:00Z",
        evaluation_result={
            "fixed": {"completed": 3, "courses": 4, "total_time": 42.5,
                      "lap_times": {"oval": 10.1, "fuji": None}, "respawns": {"oval": 0, "fuji": 2}},
            "validation": {"episodes": 20, "wide": {"completion_rate": 0.8, "mean_lap_time": 11.0}},
            "version": "v8",
        },
        **kw,
    )
    store.put(job)
    return job


class FakeExplainer:
    def __init__(self, text="結果は、まずまずです。", fail=False):
        self.text, self.fail, self.prompts = text, fail, []

    def __call__(self, prompt):
        self.prompts.append(prompt)
        if self.fail:
            raise ExplanationUnavailable("使えません")
        return self.text


@pytest.fixture
def store(tmp_path):
    return LocalJobStore(tmp_path)


def service(store, explainer, limits=ExplanationLimits()):
    return TrainingService(store, None, now=lambda: NOW, explainer=explainer, explanation_limits=limits)


def test_explanation_is_created_on_request_saved_and_reused(store):
    completed(store)
    fake = FakeExplainer()
    svc = service(store, fake)
    status, body = svc.explain("google:1", "done1")
    assert status == 200 and body["explanation"]["cached"] is False
    assert body["limits"] == {"per_user_daily": 10, "global_daily": 50, "used_today": 1, "remaining_today": 9}
    status, body = svc.explain("google:1", "done1")
    assert status == 200 and body["explanation"]["cached"] is True and body["limits"]["used_today"] == 1
    assert len(fake.prompts) == 1  # 2回目は、LLMを呼ばない
    assert store.get("done1").explanation_text == "結果は、まずまずです。"


def test_only_own_completed_trainings_can_be_explained(store):
    completed(store)
    completed(store, "running1", status=JobStatus.RUNNING)
    svc = service(store, FakeExplainer())
    assert svc.explain("google:2", "done1")[0] == 404  # 他人のものは、無いのと同じ
    assert svc.explain("google:1", "nothing")[0] == 404
    assert svc.explain("google:1", "running1")[0] == 409  # 完了していない


def test_unconfigured_or_unavailable_llm_is_preparing_and_not_counted(store):
    completed(store)
    status, body = service(store, None).explain("google:1", "done1")
    assert status == 503 and "準備中" in body["error"]
    status, body = service(store, FakeExplainer(fail=True)).explain("google:1", "done1")
    assert status == 503 and "準備中" in body["error"] and body["limits"]["used_today"] == 0
    assert store.get("done1").explanation_text is None  # 学習の機能へ影響しない（保存もしない）


def test_daily_limits_are_enforced_on_the_server(store):
    for i in range(3):
        completed(store, f"done{i}")
    fake = FakeExplainer()
    svc = service(store, fake, ExplanationLimits(per_user_daily=2, global_daily=50))
    assert svc.explain("google:1", "done0")[0] == 200
    assert svc.explain("google:1", "done1")[0] == 200
    status, body = svc.explain("google:1", "done2")
    assert status == 429 and "上限（2回）" in body["error"] and len(fake.prompts) == 2  # 上限後は呼ばない
    assert svc.explain("google:1", "done0")[0] == 200  # 保存済みは、上限後も見られる


def test_global_daily_limit_protects_the_total_cost(store):
    completed(store, "mine")
    completed(store, "other", user_id="google:2",
              explanation_text="済み", explanation_created_at=NOW)
    svc = service(store, FakeExplainer(), ExplanationLimits(per_user_daily=10, global_daily=1))
    status, body = svc.explain("google:1", "mine")
    assert status == 429 and "全体" in body["error"]


def test_prompt_carries_settings_results_and_comparisons_without_personal_data(store):
    parent = completed(store, "parent1")
    past = completed(store, "past1")
    job = completed(store, "done1", parent_model_id="parent1")
    prompt = build_prompt(job, parent, [past])
    assert "google:1" not in prompt and "done1" not in prompt  # 利用者ID・学習IDは渡さない
    assert "42.5" in prompt and '"speed": 0.5' in prompt  # 結果と設定
    assert "続きの元の学習" in prompt and "同じコースの過去" in prompt  # 比べる材料
    assert "断定せず" in prompt and "次の提案" in prompt
    assert '"racing_line": 0.5' in prompt and '"edge_start": 0.6' in prompt  # #561で足した報酬も渡す
    assert set(REWARD_MEANINGS) == set(REWARD_RANGES)  # 画面で変えられる報酬と、意味の説明がずれない


def test_comparisons_use_own_past_trainings_on_the_same_course(store):
    completed(store, "past-normal")
    completed(store, "past-hard", track_set={"difficulty": "hard"})
    completed(store, "past-other", user_id="google:2")
    job = completed(store, "done1")
    fake = FakeExplainer()
    assert service(store, fake).explain("google:1", "done1")[0] == 200
    assert fake.prompts[0].count("42.5") == 2  # 今回と、同じコースの自分の過去1件だけ


class FakeBedrock:
    def __init__(self, fail=False):
        self.fail, self.calls = fail, []

    def converse(self, **kw):
        self.calls.append(kw)
        if self.fail:
            raise RuntimeError("AccessDeniedException: 内部の詳細")
        return {"output": {"message": {"content": [{"text": "解説です。"}]}}}


def test_bedrock_explainer_uses_converse_and_hides_failures():
    client = FakeBedrock()
    assert BedrockExplainer("model-x", client)("材料") == "解説です。"
    assert client.calls[0]["modelId"] == "model-x"
    # 今のモデルは、temperatureなどの指定を400で断る。出力の上限（考える分も含む）だけを渡す
    assert client.calls[0]["inferenceConfig"] == {"maxTokens": 2000}
    with pytest.raises(ExplanationUnavailable):
        BedrockExplainer("", client)("材料")  # モデル未設定は、呼ばずに準備中
    assert len(client.calls) == 1
    with pytest.raises(ExplanationUnavailable) as e:
        BedrockExplainer("model-x", FakeBedrock(fail=True))("材料")
    assert "内部の詳細" not in str(e.value)


def test_bedrock_explainer_returns_only_the_answer_not_the_thinking():
    class Thinking(FakeBedrock):
        def converse(self, **kw):
            content = [{"reasoningContent": {"reasoningText": {"text": "考え中"}}}, {"text": "解説です。"}]
            return {"output": {"message": {"content": content}}}

    assert BedrockExplainer("model-x", Thinking())("材料") == "解説です。"


def test_explanation_api_requires_login_and_works_through_the_handler(store):
    completed(store)
    token, _ = issue_session("google:1", SECRET)
    config = Config(session_secret=SECRET, verify_google=lambda t: {},
                    trainings=service(store, FakeExplainer()))

    def call(method, path, tok=None):
        headers = {"Authorization": f"Bearer {tok}"} if tok else {}
        event = {"requestContext": {"http": {"method": method, "path": path}}, "rawPath": path, "headers": headers}
        res = handle(event, config)
        return res["statusCode"], json.loads(res["body"])

    assert call("POST", "/trainings/done1/explanation")[0] == 401
    status, body = call("POST", "/trainings/done1/explanation", token)
    assert status == 200 and body["explanation"]["text"] == "結果は、まずまずです。"
    assert call("GET", "/trainings/done1/explanation", token)[0] == 404  # ボタン（POST）だけ
