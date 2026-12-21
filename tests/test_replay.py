import json

from toio_racer.learning.replay import export


def test_export_best_lap_pure_pursuit(tmp_path):
    out = tmp_path / "best_lap.json"
    data = export(str(out), [10000, 10001, 10002])
    loaded = json.loads(out.read_text(encoding="utf-8"))
    assert loaded == data and loaded["version"] == 1
    lap = loaded["laps"][0]
    assert lap["label"] == "Pure Pursuit" and lap["lap_time"] > 0
    assert len(lap["frames"]) == round(lap["lap_time"] / loaded["dt"]) + 1
    assert lap["track"]["closed"] and len(lap["track"]["centerline"]) > 50
