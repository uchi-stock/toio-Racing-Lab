"""``python -m toio_racer.urban``: 画面の再生用のデータ（app/results/urban_u1.json）を書き出す。"""

import json

from .drive import PATH, build

PATH.parent.mkdir(parents=True, exist_ok=True)
PATH.write_text(json.dumps(build(), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"wrote {PATH}")
