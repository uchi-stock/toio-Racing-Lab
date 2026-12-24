"""学習画面の「学習に使うコース」の三択（#338）。画面とサーバーの選択肢・「ふつう」の混ぜ方・カードの絵の選び方。学習は実行しない。"""

import importlib.util
import json
import re
from pathlib import Path

import numpy as np
import pytest

from toio_racer.jobs.runner import COURSES, JobRequestError, conditions_from_track_set, validate_request
from toio_racer.simulator.generator import A4_TIGHT, NORMAL_MIX, PRESETS, CourseConditions, generate_track
from toio_racer.simulator.track import Track

ROOT = Path(__file__).resolve().parents[1]
_SPEC = importlib.util.spec_from_file_location("gen_course_shapes", ROOT / "scripts" / "gen_course_shapes.py")
G = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(G)


def _ui_choices(name: str) -> dict[str, dict]:
    """training.ts の選択肢の一覧（id → track_set）。"""
    text = (ROOT / "frontend" / "src" / "lib" / "training.ts").read_text(encoding="utf-8")
    block = re.search(rf"export const {name}: .*? = \[\n(.*?)\n\]", text, re.S)[1]
    found = re.findall(r"\{ id: '([\w-]+)'.*?track_set: (\{.*?\}) \}", block)
    return {cid: json.loads(re.sub(r"(\w+):", r'"\1":', ts).replace("'", '"')) for cid, ts in found}


# ---- 画面とサーバーの選択肢 ----
def test_screen_choices_are_accepted_by_the_server():
    choices = _ui_choices("COURSE_CHOICES")
    assert tuple(choices) == COURSES == ("normal", "hard", "expert")
    for cid, track_set in choices.items():
        _, _, ts = validate_request({"mode": "quick"}, {}, track_set)
        assert conditions_from_track_set(ts) == PRESETS[cid]


def test_old_choices_are_still_accepted_with_the_same_conditions():
    """以前の選択肢（易しい・標準・A4に収まる細い道）の依頼は、これまでと同じ条件で受け付ける。"""
    old = _ui_choices("OLD_COURSE_CHOICES")
    assert set(old) == {"easy", "standard", "a4-tight"}
    got = {cid: conditions_from_track_set(validate_request({"mode": "quick"}, {}, ts)[2]) for cid, ts in old.items()}
    assert got == {
        "easy": CourseConditions(width=(56.0, 70.0), size=(120.0, 150.0), complexity=(0.05, 0.25)),
        "standard": CourseConditions(width=(48.0, 62.0), size=(100.0, 140.0), complexity=(0.3, 0.6)),
        "a4-tight": CourseConditions(width=(48.0, 62.0), size=(100.0, 140.0), complexity=(0.3, 0.6), fit_a4=True, min_radius_ratio=0.4),
    }


# ---- 「ふつう」の混ぜ方 ----
def test_normal_mixes_the_three_old_conditions_by_seed():
    assert NORMAL_MIX == (PRESETS["easy"], PRESETS["standard"], A4_TIGHT)
    for seed in range(9):
        t = generate_track(seed, conditions=PRESETS["normal"])
        same = generate_track(seed, conditions=NORMAL_MIX[seed % 3])
        assert np.array_equal(t.points, same.points) and t.width == same.width


def test_normal_conditions_survive_saving_and_loading():
    """学習後の検証（同じ条件）は、保存した条件から、コースを作り直す。"""
    normal = PRESETS["normal"]
    assert CourseConditions.from_dict(json.loads(json.dumps(normal.to_dict()))) == normal


def test_normal_rejects_detailed_conditions_instead_of_ignoring_them():
    with pytest.raises(JobRequestError) as e:
        validate_request({"mode": "quick"}, {}, {"difficulty": "normal", "width": [50, 60]})
    assert "ふつう" in str(e.value)


# ---- カードの絵 ----
def test_normal_card_examples_are_picked_by_farthest_point_sampling():
    picked = G.normal_examples()
    assert [(name, seed) for name, seed, _ in picked] == [("easy", 2), ("easy", 7), ("standard", 1), ("a4-tight", 1)]
    rows = [G.features(t) for _, _, t in picked]
    assert max(r[3] for r in rows) > 0.7 and min(r[3] for r in rows) < 0.1  # 急カーブの多い形も、少ない形も、入る


def test_pick_diverse_starts_near_the_mean_and_adds_the_farthest():
    # 平均に近い2番から始め、いちばん遠い4番、次に遠い0番を足す。標準化するので、単位の違う列も、同じ重みになる
    rows = [[0.0, 0.0], [4.0, 400.0], [5.0, 500.0], [6.0, 600.0], [11.0, 1100.0]]
    assert G.pick_diverse(rows, 3) == [0, 2, 4]


def test_hard_card_shows_hairpins_on_both_sides_and_the_tightest_bend():
    """「難しい」の絵は、左右どちらのヘアピンもある候補のうち、最小半径比がいちばん小さい形（#336）。"""
    seed, track = G.hard_example()
    assert seed == 4
    assert min(G.sharpest_turns(track)) >= 180.0
    others = [generate_track(s, conditions=PRESETS["hard"]) for s in G.HARD_SEEDS]
    both = [t for t in others if min(G.sharpest_turns(t)) >= 180.0]
    assert len(both) > 1  # 選ぶ余地がある（たまたま1本だけ、ではない）
    assert G.features(track)[1] == min(G.features(t)[1] for t in both)


def test_normal_cards_have_no_hairpins_on_both_sides():
    """「ふつう」の絵には、左右のヘアピンが無い。「難しい」の絵と、見分けられる（#336）。"""
    assert all(min(G.sharpest_turns(t)) < 90.0 for _, _, t in G.normal_examples())


def test_sharpest_turns_measures_left_and_right_separately():
    """円は、片側だけに曲がる。8の字は、左右とも曲がる。"""
    a = np.linspace(0.0, 2.0 * np.pi, 400, endpoint=False)
    circle = Track(np.stack([100 * np.cos(a), 100 * np.sin(a)], axis=1), 20.0, closed=True, spacing=5.0)
    left, right = G.sharpest_turns(circle)  # 道幅の5倍 = 100 の区間で、1ラジアン（約57度）
    assert left == pytest.approx(57.3, abs=3.0) and right == pytest.approx(0.0, abs=1.0)
    eight = Track(np.stack([100 * np.sin(a), 50 * np.sin(2 * a)], axis=1), 20.0, closed=True, spacing=5.0)
    left, right = G.sharpest_turns(eight)
    assert left > 90.0 and right == pytest.approx(left, abs=10.0)


def test_card_pictures_match_the_generator():
    """絵のデータが、今の生成器の出力と同じ（条件を変えたら、scripts/gen_course_shapes.py を実行し直す）。"""
    assert G.OUT.read_text(encoding="utf-8") == G.render()
