"""Optional local, non-commercial MLIT N09 historical reference; requires pyshp."""
from pathlib import Path
import io
import json
import zipfile
import urllib.request
import shapefile

folder = Path(__file__).resolve().parents[1] / "data" / "jp-deploy"
folder.mkdir(parents=True,exist_ok=True)
source=folder/"N09-12_GML.zip"
if not source.exists():
    urllib.request.urlretrieve("https://nlftp.mlit.go.jp/ksj/gml/data/N09/N09-12/N09-12_GML.zip",source)
with zipfile.ZipFile(source) as archive:
    def layer(suffix):
        return shapefile.Reader(**{ext:io.BytesIO(archive.read(f"N09-12_{suffix}.{ext}"))
                                    for ext in ("shp","dbf")},encoding="cp932")
    ports = {}
    for feature in layer("p").iterShapeRecords():
        code,_,island,name=feature.record
        lon,lat=feature.shape.points[0]
        ports[code]=[round(lat,6),round(lon,6),name+"港",island]
    routes=[]
    for feature in layer("l").iterShapeRecords():
        row=feature.record
        a,b=row[6],row[9]
        duration=row[20] if row[20]>0 else row[19]
        if a not in ports or b not in ports or a==b or duration<=0:
            continue
        for start,end,count in ((a,b,row[17]),(b,a,row[18])):
            if count<=0: continue
            routes.append([start,end,row[4],row[2],duration])
    payload=dict(ports=ports,routes=routes)
    (folder/"ferry-reference.json").write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":")),encoding="utf8")
    print(len(ports),len(routes))
