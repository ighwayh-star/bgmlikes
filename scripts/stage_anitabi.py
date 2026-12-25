"""Build a candidate Anitabi snapshot without modifying the running atlas."""
import argparse
import json
import time
from pathlib import Path

import httpx

from scripts.import_pilgrimage import normalize


def assemble(read):
    # Layout documented at https://boiboif.github.io/anitabi-app/anitabi-api
    index, size, version = read("g.json")
    if not index or not isinstance(size, int) or size <= 0 or not isinstance(version, int):
        raise ValueError("Invalid Anitabi index")
    works = {}
    for start in range(0, len(index), size):
        chunk = read(f"g{start // size}.json")
        for row, detail in zip(index[start:start + size], chunk, strict=True):
            (sid, cn, en, title, city, color, cover, fade, cat, lat, lng, zoom,
             coords, abbr, tags, priority, icon, short_title) = row
            subject, _, points, modified = detail
            if subject != sid or sid in works or modified > version:
                raise ValueError(f"Inconsistent subject/version: {sid}")
            locations = {}
            for i in range(0, len(coords), 4):
                pid, y, x, rank = coords[i:i + 4]
                if not isinstance(pid, str) or pid in locations:
                    raise ValueError(f"Invalid coordinate ID: {sid}/{pid}")
                locations[pid] = ([y, x], rank)
            result = []
            for point in points:
                (pid, name, label, folder_flag, mid, uid, image, fid, ep, seconds,
                 mark, origin, link, folder, density) = point
                geo, rank = locations.pop(pid)
                result.append(dict(
                    id=pid, geo=geo, priority=rank, name=name or "", cn=label or "",
                    isFolder=bool(folder_flag), mid=mid or None, uid=uid, image=image or None,
                    fid=fid or None, ep=ep, s=seconds, mark=mark or "", origin=origin or "",
                    originLink=link or "", folder=folder or "", density=density,
                ))
            if locations:
                raise ValueError(f"Missing point details: {sid}")
            work = dict(id=sid, cn=cn or "", en=en or "", title=title or cn,
                        city=city or "", color=color or None, cover=cover or None,
                        fade=fade, cat=cat, geo=[lat, lng] if lat or lng else None,
                        zoom=zoom, abbr=abbr or "", tags=tags or [], priority=priority or 0,
                        icon=icon or None, tAbbr=short_title or "", modified=modified,
                        points=result)
            normalize(work)  # Apply the same validation as the database importer.
            works[sid] = work
    return {"data": {"modified": version, "bangumis": list(works.values())}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", type=Path, help="Directory containing g.json, g0.json, ...")
    parser.add_argument("--output", type=Path, default=Path("data"))
    args = parser.parse_args()
    if args.offline:
        snapshot = assemble(lambda name: json.loads((args.offline / name).read_bytes()))
    else:
        with httpx.Client(base_url="https://www.anitabi.cn/d/", timeout=45) as client:
            def fetch(name):
                if name != "g.json":
                    time.sleep(1)
                return client.get(name).raise_for_status().json()

            snapshot = assemble(fetch)
    data = snapshot["data"]
    args.output.mkdir(parents=True, exist_ok=True)
    target = args.output / f"anitabi-{data['modified']}.json"
    payload = json.dumps(snapshot, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    if target.exists():
        if target.read_text(encoding="utf-8") != payload:
            raise ValueError("Different data already exists for this version")
    else:
        with target.open("x", encoding="utf-8") as out:
            out.write(payload)
    print(target, len(data["bangumis"]), "works,", sum(len(w["points"]) for w in data["bangumis"]), "points")


if __name__ == "__main__":
    main()
