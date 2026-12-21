import numpy as np
import pytest

from toio_racer.simulator.track import Track


def circle(r=100.0, n=200):
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    return np.stack([r * np.cos(t), r * np.sin(t)], axis=1)


def test_length_of_circle():
    tr = Track(circle(100), 40)
    assert tr.length == pytest.approx(2 * np.pi * 100, rel=0.01)


def test_project_signed_lateral():
    tr = Track(circle(100), 40)
    s, lat, _, _ = tr.project([110.0, 0.0])  # 外側 = 反時計回りの進行方向の右
    assert lat == pytest.approx(-10.0, abs=0.5)
    _, lat, _, _ = tr.project([90.0, 0.0])
    assert lat == pytest.approx(10.0, abs=0.5)


def test_progress_delta_wraps():
    tr = Track(circle(100), 40)
    assert tr.progress_delta(tr.length - 1.0, 2.0) == pytest.approx(3.0)
    assert tr.progress_delta(2.0, tr.length - 1.0) == pytest.approx(-3.0)


def test_hint_matches_global_search():
    tr = Track(circle(100), 40)
    pos = [60.0, 80.0]
    full = tr.project(pos)
    hinted = tr.project(pos, hint=full[3] - 2)
    assert hinted[0] == pytest.approx(full[0])


def test_open_track_and_json_roundtrip(tmp_path):
    d = {
        "track_id": "track_001",
        "name": "Basic Circuit",
        "width": 60,
        "centerline": [[100, 100], [120, 100], [140, 105], [160, 115], [180, 130]],
    }
    tr = Track.from_dict(d)
    assert not tr.closed and tr.length > 80
    p = tmp_path / "t.json"
    tr.save(str(p))
    again = Track.load(str(p))
    assert again.length == pytest.approx(tr.length, rel=0.01)


def test_invalid_inputs():
    with pytest.raises(ValueError):
        Track([[0, 0], [1, 1]], 10)
    with pytest.raises(ValueError):
        Track(circle(), 0)
