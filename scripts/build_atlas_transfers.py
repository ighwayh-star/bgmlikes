"""Compile bounded station footpaths from shared OSM nodes, offline."""
import gzip
import heapq
import json
import math
from collections import defaultdict
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"
DATA = WEB / "walk-data"


def build(name, bounds, stops):
    south, west, north, east = bounds
    graph = json.loads((DATA / (name+".json")).read_bytes())
    scale = 111195 * math.cos(math.radians((south+north)/2))
    points = [(x/1e7, y/1e7) for x,y in graph["points"]]

    def distance(a,b):
        return math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*scale)

    grid, roads = defaultdict(list), defaultdict(list)
    for i,(lat,lon) in enumerate(points):
        grid[int(lat*1000),int(lon*1000)].append(i)
    for _, *line in graph["ways"]:
        for a,b in zip(line,line[1:]):
            d = distance(points[a],points[b])
            roads[a].append((b,d))
            roads[b].append((a,d))
    anchors = defaultdict(list)
    for p in stops:
        if not (south<=p[0]<=north and west<=p[1]<=east):
            continue
        x,y = (int(v*1000) for v in p)
        d,i = min(((distance(points[i],p),i) for u in range(x-1,x+2)
                   for v in range(y-1,y+2) for i in grid.get((u,v),())),default=(math.inf,None))
        if d<=65:
            anchors[i].append((p,d))
    for start, locations in anchors.items():
        queue = [(0,start)]
        best = {start:0}
        while queue:
            d,i = heapq.heappop(queue)
            if d!=best[i]:
                continue
            for a,x in locations:
                for b,y in anchors.get(i,()):
                    meters = math.ceil(d+x+y)
                    if a<b and meters<=1200:
                        yield a,b,meters
            for j,w in roads[i]:
                if d+w<best.get(j,1201):
                    best[j]=d+w
                    heapq.heappush(queue,(d+w,j))


def main():
    index=json.loads((DATA/"index.json").read_bytes())
    stops=set()
    for filename in [WEB/"japanrail.gtfs.json",*sorted((WEB/"japan-transit").glob("jp*.gz"))]:
        raw=filename.read_bytes()
        feed=json.loads(gzip.decompress(raw) if filename.suffix==".gz" else raw)
        stops.update(tuple(p[:2]) for p in feed["stops"])
    links={}
    for name,bounds in index["regions"]:
        for a,b,d in build(name,bounds,stops):
            links[a,b]=min(links.get((a,b),math.inf),d)
    out=dict(license=index["license"],source="MLIT / OpenStreetMap",links=sorted([a,b,d] for (a,b),d in links.items()))
    (DATA/"transfers.json").write_text(json.dumps(out,separators=(",",":")),encoding="utf8")
    print(len(links),"station pairs")


if __name__=="__main__":
    main()
