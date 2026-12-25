"""Refresh the seeded Bangumi user corpus in place, with resumable checkpoints.

Run as the database owner from the repository root:
    python -m scripts.recrawl_corpus
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import time
from pathlib import Path

from src.bangumi_api import BangumiAPI
from src.config import load_token

DB = Path("data/collections.db")
SEED = Path("data/seed_users.txt")
PROGRESS = Path("data/recrawl_progress.json")
STATES = ("看过", "在看")


def main() -> None:
    users = [x.strip() for x in SEED.read_text(encoding="utf-8").splitlines() if x.strip()]
    progress = json.loads(PROGRESS.read_text(encoding="utf-8")) if PROGRESS.exists() else {"done": []}
    done = set(progress.get("done", []))
    api = BangumiAPI(load_token())
    conn = sqlite3.connect(DB, timeout=60)
    conn.execute("PRAGMA busy_timeout=60000")
    started = time.monotonic()
    failed = 0
    for n, username in enumerate(users, 1):
        if username in done:
            continue
        try:
            entries = []
            for state in STATES:
                entries.extend(api.fetch_collections(username, state=state))
            uh = hashlib.sha256(username.encode("utf-8")).hexdigest()
            rows = [(uh, e.subject_id, e.state, e.rate,
                     json.dumps(e.tags, ensure_ascii=False), e.comment, e.updated_at)
                    for e in entries]
            conn.execute("BEGIN IMMEDIATE")
            conn.execute("DELETE FROM collections WHERE user_hash=?", (uh,))
            conn.executemany(
                "INSERT INTO collections (user_hash,subject_id,state,rate,tags,comment,updated_at) "
                "VALUES (?,?,?,?,?,?,?)", rows,
            )
            conn.commit()
            done.add(username)
        except Exception as exc:  # noqa: BLE001 - continue and retry failures on the next run
            conn.rollback()
            failed += 1
            print(f"FAIL {n}/{len(users)} {username}: {type(exc).__name__}: {str(exc)[:160]}", flush=True)
        if n % 10 == 0 or n == len(users):
            tmp = PROGRESS.with_suffix(".tmp")
            tmp.write_text(json.dumps({"done": sorted(done)}, ensure_ascii=False), encoding="utf-8")
            tmp.replace(PROGRESS)
            elapsed = time.monotonic() - started
            print(f"PROGRESS {n}/{len(users)} done={len(done)} failed={failed} elapsed={elapsed/3600:.2f}h", flush=True)
    conn.close()
    print(f"COMPLETE done={len(done)}/{len(users)} failed={failed}", flush=True)


if __name__ == "__main__":
    main()
