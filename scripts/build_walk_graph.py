"""Build independent pedestrian graphs from Overpass way[highway] 'out geom' files."""
import argparse
import json
import time
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

REGIONS = {
    "izu": [34.936,138.816,34.988,138.862], "uji": [34.91,135.839,34.951,135.895],
    "fuji": [35.32,138.715,35.411,138.816], "minobu": [35.36,138.40,35.41,138.442],
    "taki": [35.94,139.08,35.99,139.13], "hakodate": [41.785,140.69,41.804,140.732],
    "kamioka": [36.33,137.28,36.365,137.32], "funakoshi": [34.217,133.09,34.26,133.15],
    "morozaki": [34.69,136.96,34.72,137.012], "yama": [35.27,139.89,35.3,139.94],
    "tagiri": [35.66,137.92,35.70,138.0], "kani": [34.641,137.78,34.68,137.82],
    "tsugu": [35.16,137.58,35.20,137.63],
}
LICENSE = "© OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright"
ALLOWED = set("footway steps sidewalk crossing pedestrian living_street path track residential unclassified service tertiary secondary primary tertiary_link secondary_link primary_link".split())


def build(data):
    if data.get("remark") or not data.get("elements"):
        raise ValueError("Incomplete extract")
    ids, points, ways = {}, [], []
    for way in data["elements"]:
        tags = way["tags"]
        kind = tags["highway"]
        if kind not in ALLOWED or tags.get("area") == "yes" or "foot:conditional" in tags:
            continue
        if tags.get("foot", tags.get("access", "yes")) not in {"yes", "designated", "permissive", "official"}:
            continue
        sequence = [dict(steps=1.45, service=1.2, primary=1.35, secondary=1.35).get(kind, 1)]
        for key, pt in zip(way["nodes"], way["geometry"], strict=True):
            if key not in ids:
                ids[key] = len(points)
                points.append([round(pt["lat"]*1e7), round(pt["lon"]*1e7)])
            sequence.append(ids[key])
        ways.append(sequence)
    return dict(license=LICENSE, date=data["osm3s"]["timestamp_osm_base"], points=points, ways=ways)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path("route-reports"))
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    out = Path(__file__).resolve().parents[1]/"web"/"walk-data"
    out.mkdir(exist_ok=True)
    index = []
    for name, bounds in REGIONS.items():
        source = args.cache/(name+".osm.json")
        target = out/(name+".json")
        if args.download and not source.exists():
            query = "[out:json][timeout:60];way[highway]("+",".join(map(str,bounds))+");out geom;"
            request = Request("https://overpass-api.de/api/interpreter?data="+quote(query),
                              headers={"User-Agent":"BGMLikes/1.0 (+https://bgmhiway.asia/)"})
            with urlopen(request, timeout=75) as response:
                raw = response.read()
            build(json.loads(raw))
            source.write_bytes(raw)
            time.sleep(4)
        if source.exists():
            graph = build(json.loads(source.read_bytes()))
            target.write_text(json.dumps(graph, separators=(",",":")), encoding="utf8")
        if target.exists():
            index.append([name,bounds])
    (out/"index.json").write_text(json.dumps(dict(license=LICENSE, regions=index)), encoding="utf8")
    print(len(index), "regions")


if __name__ == "__main__":
    main()
