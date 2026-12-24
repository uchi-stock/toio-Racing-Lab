"""``python -m toio_racer.urban``: 画面の再生用のデータ（app/results/urban_u1.json・urban_x1.json）を書き出す。"""

import json

from . import crossroad
from .drive import PATH, build

for path, data in ((PATH, build()), (crossroad.PATH, crossroad.build())):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {path}")
