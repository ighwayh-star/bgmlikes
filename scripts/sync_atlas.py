"""Refresh subscribed users' public collections. No OAuth tokens or writes to Bangumi."""
import json
import logging
import sqlite3
import time
from contextlib import closing
from datetime import date
from pathlib import Path

from src.bangumi_api import BangumiAPI

DB = Path(__file__).resolve().parents[1] / "data/pilgrimage.personal.db"


def backup(path):
    folder = path.parent / "atlas-personal-backups"
    folder.mkdir(mode=0o700, exist_ok=True)
    target = folder / f"journal-{date.today()}.db"
    if target.exists():
        return
    temp = target.with_suffix(".tmp")
    with closing(sqlite3.connect(path.resolve(strict=True))) as src, closing(sqlite3.connect(temp)) as dst:
        src.backup(dst)
        if dst.execute("PRAGMA quick_check").fetchone() != ("ok",):
            raise RuntimeError("Invalid journal backup")
    temp.replace(target)
    for old in sorted(folder.glob("journal-????-??-??.db"))[:-14]:
        old.unlink()


def refresh(api, uid):
    user = api._request("GET", f"/user/{uid}", deadline=time.monotonic()+20)
    if int(user["id"]) != uid:
        raise ValueError("Account mismatch")
    result = {}
    for kind in (2, 1, 4, 6):
        entries = api.fetch_collections(user["username"], subject_type=kind, max_seconds=90)
        result[kind] = [dict(subject_id=e.subject_id, state=e.state) for e in entries
                        if e.state == "看过" or (kind == 2 and e.state == "在看")]
    return json.dumps(result, ensure_ascii=False)


def sync(path, api):
    errors = 0
    with closing(sqlite3.connect(path.resolve(strict=True))) as db:
        rows = db.execute("SELECT uid,updated,bgm FROM subscriptions WHERE enabled=1 AND updated<=? ORDER BY updated",
                          (time.time() - 86400,)).fetchall()
        for uid, stamp, bgm in rows:
            try:
                payload = refresh(api, bgm)
                with db:
                    db.execute("UPDATE subscriptions SET updated=?,payload=? WHERE uid=? AND updated=? AND bgm=? AND enabled=1",
                               (int(time.time()), payload, uid, stamp, bgm))
            except Exception as exc:
                logging.warning("Collection refresh failed (%s), retaining previous records", type(exc).__name__)
                errors += 1
    print(f"Collections due: {len(rows)}, failed: {errors}")
    return errors


if __name__ == "__main__":
    failures = sync(DB, BangumiAPI(""))
    backup(DB)
    raise SystemExit(bool(failures))
