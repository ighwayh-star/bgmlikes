"""Extract central Tokyo from a clustered Protomaps daily build using HTTP ranges."""
import math
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import cache
from pathlib import Path
from pmtiles.reader import Reader
from pmtiles.writer import write
from pmtiles.tile import zxy_to_tileid

date = sys.argv[1]
url = f'https://build.protomaps.com/{date}.pmtiles'
folder = Path(date)
folder.mkdir(exist_ok=True)
west, south, east, north = 139.642, 35.635, 139.805, 35.755

@cache
def fetch(offset, size):
    path = folder / f'{offset}-{size}'
    if not path.exists() or path.stat().st_size != size:
        subprocess.run(['curl.exe','-fsSL','--max-time','75','--retry','3',
                        '--max-filesize',str(size),'-r',f'{offset}-{offset+size-1}',
                        url,'-o',str(path)],check=True)
    data = path.read_bytes()
    assert len(data) == size
    return data

def tile(lon,lat,z):
    return int((lon+180)/360*2**z),int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*2**(z-1))

header = Reader(fetch).header()
assert header['clustered']
def index(pos,length):
    if header['tile_data_offset'] <= pos < header['tile_data_offset']+header['tile_data_length']:
        return pos,length
    return fetch(pos,length)

reader = Reader(index)
tiles = []
for z in range(10,header['max_zoom']+1):
    x0,y0 = tile(west,north,z)
    x1,y1 = tile(east,south,z)
    for x in range(x0,x1+1):
        for y in range(y0,y1+1):
            tiles.append((*reader.get(z,x,y),zxy_to_tileid(z,x,y)))
groups = []
for p,n,t in sorted(tiles):
    if not groups or p > groups[-1][-1][0]+groups[-1][-1][1]+16384 or p-groups[-1][0][0]>2000000:
        groups.append([])
    groups[-1].append((p,n,t))
print(len(tiles),len(groups),sum(n for p,n,t in tiles),flush=True)
def read_group(g):
    start = g[0][0]
    data = fetch(start,g[-1][0]+g[-1][1]-start)
    return [(t,data[p-start:p-start+n]) for p,n,t in g]

header.update(min_lon_e7=int(west*1e7),min_lat_e7=int(south*1e7),max_lon_e7=int(east*1e7),
              max_lat_e7=int(north*1e7),center_lon_e7=1397000000,center_lat_e7=356900000,center_zoom=13)
with ThreadPoolExecutor(5) as pool, write('public/tokyo.pmtiles') as out:
    for group in pool.map(read_group,groups):
        for t,data in group:
            out.write_tile(t,data)
    out.finalize(header,Reader(fetch).metadata())
