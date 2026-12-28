"""Rebuild the Japan rail pack and prefecture bus shards (MLIT, CC BY 4.0)."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

from build_kanto import WEB, build, save, ferry

OUT = WEB / "japan-transit"


def write(path, blob):
    temp = path.with_suffix(".part")
    temp.write_bytes(blob)
    temp.replace(path)


def generate(directory):
    OUT.mkdir(exist_ok=True)
    rail = build(directory, True, national=True)
    rail["id"] = "japanrail"
    save(rail)
    zones = {}
    for code in range(1, 48):
        data = build(directory, False, codes=[code])
        if code == 12:
            kanaya = data["stops"]
        if code == 14:
            save(ferry(dict(data, stops=kanaya + data["stops"])))
        data["id"] = "japanbus"
        name = f"jp{code:02}"
        raw = json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()
        blob = gzip.compress(raw,compresslevel=6,mtime=0)
        version = hashlib.sha256(raw).hexdigest()[:20]
        write(OUT / f"{name}.json.gz", blob)
        # 0.2 degree occupied cells, not administrative bounding rectangles.
        cells = sorted({int(lat*5)*1000+int(lon*5) for lat,lon,_ in data["stops"]})
        zones[name] = dict(version=version,size=len(blob),cells=cells,stops=len(data["stops"]),
                           routes=len(data["routes"]),links=len(data["edges"]))
        print(name,len(data["stops"]),len(blob),flush=True)
    if not all(z["links"] for z in zones.values()):
        raise ValueError("Empty prefecture bus graph")
    write(OUT / "index.json",json.dumps(zones,separators=(",",":")).encode())
    print({k:sum(z[k] for z in zones.values()) for k in ("stops","routes","links","size")})


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory",type=Path,default=WEB.parent/"data/jp-deploy")
    generate(parser.parse_args().directory)
