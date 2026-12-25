"""Run python -m scripts.import_pilgrimage data/anitabi-20260807.json."""
import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path

DEFAULT_DB = Path(__file__).resolve().parents[1] / "data" / "pilgrimage.db"


def image(path):
    if path and path.startswith("/images/"):
        return "https://image.anitabi.cn/" + path[8:] + "?plan=h160"
    return path


def normalize(work):
    sid = work["id"]
    if not isinstance(sid, int) or not 0 < sid < 2**31:
        raise ValueError(f"Invalid subject {sid}")
    points = {}
    for raw in work["points"]:
        pid = raw["id"]
        lat, lng = raw["geo"]
        if not pid or pid in points or not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == lng == 0):
            raise ValueError(f"Invalid point {sid}/{pid}")
        p = dict(raw, image=image(raw.get("image")))
        if not p.get("originURL"):
            p["originURL"] = f"https://www.anitabi.cn/map?bangumiId={sid}&pid={pid}"
        points[pid] = p
    if not points:
        raise ValueError(f"No points for {sid}")
    icon = work.get("icon") or ""
    return dict(id=sid, title=work.get("cn") or work["title"], city=work.get("city"),
                icon="https://image.anitabi.cn/" + icon[8:] if icon.startswith("/images/") else None,
                original=work.get("title"), abbr=work.get("abbr"), priority=work.get("priority", 0),
                center=work.get("geo"), zoom=work.get("zoom"), color=work.get("color"),
                cover=image(work.get("cover")), points=list(points.values()))


def import_snapshot(source, path=DEFAULT_DB):
    data = json.loads(Path(source).read_bytes())["data"]
    version = int(data["modified"])
    rows = []
    count = 0
    for item in data["bangumis"]:
        work = normalize(item)
        rows.append((work["id"], version, json.dumps(work, ensure_ascii=False, allow_nan=False)))
        count += len(work["points"])
    if not rows:
        raise ValueError("Empty snapshot")
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS snapshot(id INTEGER PRIMARY KEY, version INTEGER, payload TEXT)")
        db.execute("DELETE FROM snapshot")
        db.executemany("INSERT INTO snapshot VALUES(?,?,?)", rows)
    return len(rows), count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    args = parser.parse_args()
    print("Imported subjects, points:", import_snapshot(args.source, args.db))
