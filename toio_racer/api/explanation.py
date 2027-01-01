"""学習結果のLLM解説（#168）。AWSに依存しない部分と、Amazon Bedrockの呼び出し。

既決事項（2026-12-25）: ボタンを押したときだけ作る・利用者10回/日・全体50回/日・最初は文章だけ。
新しいAPI鍵は登録せず、AWS上のAmazon Bedrockを使う（同日の決定の記録）。モデルが未設定・
利用許可が無い・権限が無いときは ``ExplanationUnavailable`` にして、呼び出し側が「準備中」を返す。
LLMへ渡すのは、設定と結果の数値・選択肢だけ。利用者のID・メールなどは渡さない。
自動テストでは、呼び出し（``explainer``）を差し替えて、LLMを呼ばない。
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass

from toio_racer.jobs.model import TrainingJob
from toio_racer.jobs.runner import HYPERPARAMETERS, REWARD_RANGES

# 報酬の重みの意味（画面の説明 frontend/src/lib/training.ts の REWARD_FIELDS と同じ趣旨）
REWARD_MEANINGS = {
    "progress": "前に進むことを、どれだけ重く見るか",
    "speed": "速く走ることを、どれだけ重く見るか",
    "lateral": "道の真ん中から外れないことを、どれだけ重く見るか",
    "heading": "進行方向を合わせることを、どれだけ重く見るか",
    "smoothness": "急な操作を減らすことを、どれだけ重く見るか",
    "time_cost": "のんびり走ることへの損の大きさ",
    "idle_turn": "進まずにその場で回り続けることへの損の大きさ",
    "edge_proximity": "道の端に近づくことへの損の大きさ（コースアウトとは別）",
    "inner_proximity": "カーブで内側に寄りすぎることへの損の大きさ",
    "racing_line": "アウト・イン・アウトの理想ラインを、どれだけ重く見るか（0は道の真ん中）",
    "edge_start": "道の端の損が始まる位置（大きいほど、端の近くまで寄っても罰せられない）",
}

TRAINING_KEYS = ("timesteps", "action_mode", "reaction", "seed", *HYPERPARAMETERS)
TRACK_KEYS = ("difficulty", "shape", "width", "size", "complexity", "aspect", "fit_a4", "min_radius_ratio")

Explainer = Callable[[str], str]  # プロンプトを受け取り、解説の文章を返す。使えないときは ExplanationUnavailable


class ExplanationUnavailable(Exception):
    """解説を作れない（モデル未設定・利用許可なし・権限なしなど）。利用者へは「準備中」と出す。"""


@dataclass(frozen=True)
class ExplanationLimits:
    per_user_daily: int = 10  # 利用者ごとの、1日の解説の作成回数（#168の既決事項）
    global_daily: int = 50  # 全体の、1日の解説の作成回数（費用の上限として）


def _numbers(d: dict | None, keys) -> dict:
    """辞書から、決まった項目の数値・真偽・短い文字列だけを取り出す（自由な文章や個人情報を渡さない）。"""
    out = {}
    for key in keys:
        value = (d or {}).get(key)
        if isinstance(value, bool) or isinstance(value, (int, float)):
            out[key] = value
        elif isinstance(value, str) and len(value) <= 32:
            out[key] = value
        elif isinstance(value, (list, tuple)) and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value):
            out[key] = list(value)
    return out


def _evaluation(result: dict | None) -> dict:
    """結果から、解説に使う数値だけを取り出す。"""
    result = result or {}
    fixed = result.get("fixed") or {}
    out: dict = {}
    if fixed:
        out["fixed_courses"] = {
            **_numbers(fixed, ("completed", "courses", "total_time")),
            "lap_times": _numbers(fixed.get("lap_times"), (fixed.get("lap_times") or {}).keys()),
            "course_outs": _numbers(fixed.get("respawns"), (fixed.get("respawns") or {}).keys()),
        }
    validation = result.get("validation") or {}
    if validation:
        out["validation"] = {"episodes": validation.get("episodes")}
        for name in ("wide", "same"):
            if isinstance(validation.get(name), dict):
                out["validation"][name] = _numbers(validation[name], ("completion_rate", "mean_lap_time"))
    out.update(_numbers(result, ("version", "timesteps_done", "train_seconds")))
    return out


def summarize(job: TrainingJob) -> dict:
    """1件の学習の設定と結果（LLMへ渡してよい項目だけ）。利用者のIDなどは含めない。"""
    return {
        "training_config": _numbers(job.training_config, TRAINING_KEYS),
        "reward_config": _numbers(job.reward_config, REWARD_MEANINGS.keys()),
        "track_set": _numbers(job.track_set, TRACK_KEYS),
        "evaluation_result": _evaluation(job.evaluation_result),
    }


def build_prompt(job: TrainingJob, parent: TrainingJob | None = None, past: list[TrainingJob] | None = None) -> str:
    """解説を作るための指示と材料。比べる材料は、続きの元の学習と、同じコースの過去の自分の結果。"""
    data = {"今回の学習": summarize(job)}
    if parent is not None:
        data["続きの元の学習"] = summarize(parent)
    if past:
        data["同じコースの過去の自分の学習（新しい順）"] = [summarize(j) for j in past]
    ranges = {k: list(v) for k, v in REWARD_RANGES.items()}
    return (
        "あなたは、小さなロボットカーのAI学習の結果を、初めての人にも分かるように解説する人です。\n"
        "下のJSONは、1回の学習の設定と結果です。次の3つの見出しで、日本語の短い文で解説してください。\n"
        "1. 「結果」: 今回の結果はどうだったか（良かった点・悪かった点）。固定コースの完走数・合計タイム・"
        "コースごとのタイムとコースアウト回数、検証の完走率に触れる。比べる材料があれば、違いにも触れる。\n"
        "2. 「効いたと考えられる設定」: その結果は、どの設定がどう効いたと考えられるか。\n"
        "3. 「次の提案」: 次に何をどう変えるとよいか、具体的な提案を1〜3個。報酬の重みを変える提案は、"
        f"変えられる範囲（{json.dumps(ranges, ensure_ascii=False)}）の中の数値を示す。\n"
        "守ること: 専門用語は使わず、使うときは一言で説明する。スマホで読める短さ（全体で600字以内）にする。"
        "データにない原因を断定せず、「考えられます」のように書く。JSONにない数値や事実を作らない。"
        "設定の項目名は、そのまま出さず、意味で書く（例: speed は「速さの重み」）。\n"
        f"報酬の重みの意味: {json.dumps(REWARD_MEANINGS, ensure_ascii=False)}\n"
        f"材料: {json.dumps(data, ensure_ascii=False)}"
    )


class BedrockExplainer:
    """Amazon Bedrock（Converse API）で解説を作る。鍵は使わず、Lambdaの実行ロールの権限で呼ぶ。

    モデルIDが空・利用許可が無い・権限が無い・応答が空のときは ``ExplanationUnavailable``。
    テストでは、偽の ``client`` を渡す（AWSへ接続しない）。
    """

    def __init__(self, model_id: str, client=None, *, max_tokens: int = 2000):
        self.model_id = (model_id or "").strip()
        self._client = client
        self.max_tokens = max_tokens

    def _bedrock(self):
        if self._client is None:
            import boto3  # noqa: PLC0415 Lambdaには、標準で入っている

            self._client = boto3.client("bedrock-runtime")
        return self._client

    def __call__(self, prompt: str) -> str:
        if not self.model_id:
            raise ExplanationUnavailable("モデルが未設定です")
        try:
            res = self._bedrock().converse(
                modelId=self.model_id,
                messages=[{"role": "user", "content": [{"text": prompt}]}],
                # temperatureなどは渡さない（今のモデルは400で断る）。上限には、考える分のトークンも含まれる
                inferenceConfig={"maxTokens": self.max_tokens},
            )
        except ExplanationUnavailable:
            raise
        except Exception as e:  # noqa: BLE001 利用許可・権限・リージョンの問題は、全て「準備中」にする（詳細は、ログへ）
            print(f"解説の作成に失敗: {type(e).__name__}: {e}")
            raise ExplanationUnavailable("Bedrockを呼べませんでした") from None
        blocks = (((res.get("output") or {}).get("message") or {}).get("content")) or []
        text = "".join(b.get("text", "") for b in blocks if isinstance(b, dict)).strip()
        if not text:
            raise ExplanationUnavailable("解説の文章が空でした")
        return text
