"""Publish a small position index and content-addressed regional detail files."""
import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import brotli


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode()


def partition(snapshot):
    # Keep multi-city works intact. Neighbouring works share one download.
    def area(w):
        lat, lng = w.get("center") or (w["points"][0][1:3] if w["points"] else (0, 0))
        return math.floor(lng * 4), math.floor(lat * 4)

    catalog = {**snapshot, "format": 2, "works": []}
    chunks = {}
    group = {}
    count = 0

    def finish():
        if not group:
            return
        raw = encode(group)
        key = hashlib.sha256(raw).hexdigest()[:32]
        chunks[key] = raw
        for sid in group:
            parts[sid] = key
        group.clear()

    parts = {}
    for work in sorted(snapshot["works"], key=area):
        if count >= 1800:
            finish()
            count = 0
        group[work["id"]] = [row[4:] for row in work["points"]]
        count += len(work["points"])
    finish()
    for work in snapshot["works"]:
        catalog["works"].append({**work, "part": parts[work["id"]],
                                 "points": [row[:4] for row in work["points"]]})
    return encode(catalog), chunks


def publish(directory, name, data):
    # Replace each encoding atomically. Publish the index last.
    for suffix, body in [(".br", brotli.compress(data, quality=6)),
                         (".gz", gzip.compress(data, compresslevel=6, mtime=0)), ("", data)]:
        temp = directory / (name + suffix + ".tmp")
        temp.write_bytes(body)
        temp.replace(directory / (name + suffix))


def build(site, directory):
    directory.mkdir(parents=True, exist_ok=True)
    marker = directory.parent / "atlas-parts.etag"
    headers = {"Accept-Encoding": "br"}
    if marker.exists() and (directory / "index.json").exists():
        headers["If-None-Match"] = marker.read_text()
    route = "/v1/pilgrimage/atlas?full=true&compact=true&packed=true"
    try:
        with urlopen(Request(site + route, headers=headers), timeout=90) as response:
            data = response.read()
            tag = response.headers["ETag"]
            if response.headers["Content-Encoding"] == "br":
                data = brotli.decompress(data)
    except HTTPError as exc:
        if exc.code == 304:
            return
        raise
    snapshot = json.loads(data)
    if snapshot.get("format") != 1 or not snapshot["works"]:
        raise ValueError("Unexpected or empty source snapshot")
    index, chunks = partition(snapshot)
    for key, raw in chunks.items():
        if not (directory / (key + ".json")).exists():
            publish(directory, key + ".json", raw)
    publish(directory, "index.json", index)
    marker.write_text(tag or "")
    # Leave old URLs available to tabs with an earlier catalog.
    for file in directory.glob("?" * 32 + ".json*"):
        if file.name[:32] not in chunks and file.stat().st_mtime < time.time() - 7 * 86400:
            file.unlink()
    print(len(chunks), "parts;", (directory / "index.json.br").stat().st_size, "index bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", default="http://127.0.0.1:8793")
    parser.add_argument("--output", type=Path, default=Path("data/atlas-parts"))
    args = parser.parse_args()
    build(args.site, args.output)
