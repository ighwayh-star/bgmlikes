"""Build from MLIT N03-20260101.shp. Install pyshp, shapely>=2.1 and opencc-python-reimplemented."""
import json
import sys
from zipfile import ZIP_DEFLATED, ZipFile
from collections import defaultdict
from pathlib import Path

import shapefile
import shapely as geo
from opencc import OpenCC
from shapely.geometry import shape

source = shapefile.Reader(sys.argv[1])
out = Path(sys.argv[2])
out.mkdir(exist_ok=True, parents=True)
convert = OpenCC("t2s").convert
index = []
names = {}
ids = defaultdict(list)
for i, record in enumerate(source.iterRecords()):
    pref, _, _, city, ward, code = record
    ids[code].append(i)
    names[code] = (pref, city, ward)


def write(key, name, parent, geom, tolerance):
    simple = geom.simplify(tolerance)
    simple = geo.set_precision(simple, 0.00001)
    coords = json.loads(geo.to_geojson(simple))["coordinates"]
    if simple.geom_type == "Polygon":
        coords = [coords]
    assert simple.geom_type in ("MultiPolygon", "Polygon") and coords
    (out / (key + ".json")).write_text(json.dumps(coords, separators=(",", ":")))
    cn = convert(name.translate(str.maketrans("渋沢県駅広浜竜塩桜豊縄児徳騨関仏辺楽気栄黒国ヶ", "涩泽县站广滨龙盐樱丰绳儿德驒关佛边乐气荣黑国ヶ")))
    index.append(dict(id=key, name=name, cn=cn, parent=parent))


for number in range(1, 48):
    prefix = f"{number:02}"
    parts = []
    cities = defaultdict(list)
    for code in sorted(k for k in ids if k.startswith(prefix)):
        pref, city, ward = names[code]
        shapes = [shape(source.shape(i).__geo_interface__) for i in ids[code]]
        g = geo.union_all([p if p.is_valid else p.buffer(0) for p in shapes])
        parts.append(g)
        if ward:
            cities[city].append(g)
        if not code.endswith("000"):
            write(code, ward or city, pref + (city if ward else ""), g, 0.00012)
    for n, (city, wards) in enumerate(cities.items()):
        write(prefix+"c"+str(n), city, pref, geo.union_all(wards), 0.00022)
    # Dissolve municipal boundaries before simplifying the prefecture.
    write(prefix, pref, "日本", geo.union_all(parts), 0.00075)
    print(prefix, pref, len(index), flush=True)

(out / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf8")

with ZipFile(out.with_suffix(".zip"), "w", ZIP_DEFLATED) as archive:
    for row in index:
        archive.write(out / (row["id"]+".json"), row["id"]+".json")
    archive.write(out / "index.json", "index.json")
