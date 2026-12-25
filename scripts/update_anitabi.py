"""Refresh the atlas snapshot, retaining historical scene IDs for saved trips."""
import argparse
import json
import logging
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import httpx

from scripts.import_pilgrimage import DEFAULT_DB, normalize
from scripts.stage_anitabi import assemble


def revision(db):
    return db.execute("SELECT coalesce(max(version),0) FROM snapshot").fetchone()[0]


def download(client, current):
    index = client.get("g.json").raise_for_status().json()
    if index[2] <= current:
        return None

    def read(name):
        if name == "g.json":
            return index
        time.sleep(1)
        return client.get(name).raise_for_status().json()

    return assemble(read)["data"]


def apply_update(path, data):
    version = data["modified"]
    if type(version) is not int or version <= 0:
        raise ValueError("Invalid version")
    incoming = {}
    for row in data["bangumis"]:
        w = normalize(row)
        if w["id"] in incoming or not isinstance(w["title"], str) or not w["title"]:
            raise ValueError("Duplicate or invalid subject")
        incoming[w["id"]] = w
    if not incoming:
        raise ValueError("Empty snapshot")
    total = sum(len(w["points"]) for w in incoming.values())
    with closing(sqlite3.connect(path, timeout=30)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        previous = revision(db)
        if version <= previous:
            return None
        old = {sid: json.loads(raw) for sid, raw in db.execute("SELECT id,payload FROM snapshot")}
        old_count = sum(len(w["points"]) for w in old.values())
        if len(incoming) < .9 * len(old) or total < .9 * old_count:
            raise ValueError("Unexpected snapshot shrinkage; current database retained")
        directory = path.parent / "anitabi-backups"
        directory.mkdir(exist_ok=True)
        backup = directory / f"{path.stem}-{previous}-{time.time_ns()}.db"
        # A second read connection copies the committed state under the writer lock.
        with closing(sqlite3.connect(path)) as src, closing(sqlite3.connect(backup)) as dest:
            src.backup(dest)
            if dest.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise ValueError("Backup verification failed")
        db.execute("CREATE TABLE IF NOT EXISTS atlas_history(id INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
        history = {sid: json.loads(raw) for sid, raw in db.execute("SELECT id,payload FROM atlas_history")}
        archived = changed = 0
        for sid in old.keys() | history.keys() | incoming.keys():
            active = incoming.get(sid)
            active_ids = {p["id"] for p in active["points"]} if active else set()
            retired = {}
            for source in (history.get(sid), old.get(sid)):
                if source:
                    retired.update((p["id"], p) for p in source["points"] if p["id"] not in active_ids)
            if retired:
                archived += len(retired)
                record = dict(old.get(sid) or history[sid], points=list(retired.values()))
                db.execute("REPLACE INTO atlas_history VALUES(?,?)",
                           (sid, json.dumps(record, ensure_ascii=False, allow_nan=False)))
            elif sid in history:
                db.execute("DELETE FROM atlas_history WHERE id=?", (sid,))
            if active == old.get(sid):
                continue
            changed += 1
            if active:
                db.execute("REPLACE INTO snapshot VALUES(?,?,?)",
                           (sid, version, json.dumps(active, ensure_ascii=False, allow_nan=False)))
            else:
                db.execute("DELETE FROM snapshot WHERE id=?", (sid,))
        # Record a new upstream revision even for metadata-only updates.
        if revision(db) != version:
            db.execute("UPDATE snapshot SET version=? WHERE id=?", (version, min(incoming)))
    return dict(version=version, works=len(incoming), points=total, changed=changed,
                archived=archived, backup=str(backup))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    parser.add_argument("--source", type=Path, help="Previously validated local snapshot")
    args = parser.parse_args()
    path = args.db.resolve(strict=True)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s",
                        handlers=[logging.StreamHandler(), logging.FileHandler(
                            path.parent / "anitabi-update.log", encoding="utf-8")])
    try:
        with closing(sqlite3.connect(path)) as db:
            current = revision(db)
        if args.source:
            data = json.loads(args.source.read_bytes())["data"]
        else:
            with httpx.Client(base_url="https://www.anitabi.cn/d/", timeout=45) as client:
                data = download(client, current)
        result = apply_update(path, data) if data else None
        if result:
            logging.info("Updated: %s", result)
        else:
            logging.info("No update (revision %s)", current)
    except Exception:
        logging.exception("Anitabi update failed")
        raise


if __name__ == "__main__":
    main()
