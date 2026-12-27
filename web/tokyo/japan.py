"""Extract all Japan from the Protomaps v4 daily build. Run from data/tokyo."""
import gzip
import json
import math
import shutil
import subprocess
import sys
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import shapely as shp
from pmtiles.reader import Reader
from pmtiles.tile import deserialize_directory, find_tile, zxy_to_tileid
from pmtiles.writer import write

date = sys.argv[1]
assert len(date)==8 and date.isdigit()
url = f'https://build.protomaps.com/{date}.pmtiles'
folder = Path('jp-'+date)
folder.mkdir(exist_ok=True)
tempfile.tempdir = str(folder.resolve())
target = Path('japan')
target.mkdir(exist_ok=True)


def fetch(pair):
    start, size = pair
    path = folder / f'{start}-{size}'
    if path.exists() and path.stat().st_size == size:
        return path
    tmp = path.with_suffix('.tmp')
    subprocess.run(['curl.exe','-fsSL','--max-time','150','--retry','4','--retry-all-errors',
                    '--max-filesize',str(size),'-r',f'{start}-{start+size-1}',
                    url,'-o',str(tmp)],check=True)
    if tmp.stat().st_size != size:
        raise ValueError(pair)
    tmp.replace(path)
    return path


def get(pos,n):
    return fetch((pos,n)).read_bytes()


def coverage():
    # Retain entire z11 cells touching any island plus a coastal margin.
    path = folder/'cells.json'
    if path.exists():
        return json.loads(path.read_text())
    cells=set()
    bounds=Path(__file__).resolve().parents[1]/'atlas-regions.zip'
    with zipfile.ZipFile(bounds) as z:
        for i in range(1,48):
            for poly in json.loads(z.read(f'{i:02}.json')):
                ring=np.asarray(poly[0])
                x=(ring[:,0]+180)*2048/360
                y=(1-np.arcsinh(np.tan(np.radians(ring[:,1])))/np.pi)*1024
                a,b,c,d=int(x.min()),int(y.min()),int(x.max()),int(y.max())
                if a==c and b==d:
                    cells.add((a,b))
                    continue
                shape=shp.Polygon(np.column_stack((x,y)))
                shp.prepare(shape)
                xx,yy=np.mgrid[a:c+1,b:d+1]
                inside=shp.intersects(shape,shp.box(xx,yy,xx+1,yy+1))
                cells.update(zip(xx[inside].tolist(), yy[inside].tolist()))
    path.write_text(json.dumps(sorted(cells)))
    return sorted(cells)


def ids(cells):
    for z in range(3,16):
        if z<9:
            # Broad context for small-scale maps.
            x0=int(295*2**z/360)
            x1=int(342*2**z/360)
            y0=int((1-math.asinh(math.tan(math.radians(52)))/math.pi)*2**(z-1))
            y1=int((1-math.asinh(math.tan(math.radians(15)))/math.pi)*2**(z-1))
            coords={(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)}
        elif z<=11:
            coords={(x//2**(11-z)+dx,y//2**(11-z)+dy) for x,y in cells
                    for dx in (-1,0,1) for dy in (-1,0,1)}
        else:
            # Descendants form contiguous Hilbert ranges.
            span=4**(z-11)
            for x,y in cells:
                first=(4**z-1)//3 + (zxy_to_tileid(11,x,y)-(4**11-1)//3)*span
                yield from range(first,first+span)
            continue
        for x,y in coords:
            yield zxy_to_tileid(z,x,y)


reader=Reader(get)
h=reader.header()
assert h['clustered'] and h['max_zoom']==15
root=deserialize_directory(get(h['root_offset'],h['root_length']))
cells=coverage()
tiles=sorted(ids(cells))
leaves={find_tile(root,t).offset:find_tile(root,t).length for t in tiles}
print('cells,tiles,leaves',len(cells),len(tiles),len(leaves),flush=True)
with ThreadPoolExecutor(8) as pool:
    files=list(pool.map(fetch,[(h['leaf_directory_offset']+o,n) for o,n in leaves.items()]))
directories=dict(zip(leaves,files))
last=None
items=[]
for t in tiles:
    off=find_tile(root,t).offset
    if off!=last:
        directory=deserialize_directory(directories[off].read_bytes())
        last=off
    e=find_tile(directory,t)
    items.append((h['tile_data_offset']+e.offset,e.length,t))
groups=[]
for pos,size,t in sorted(items):
    if not groups or pos>groups[-1][1]+50000 or pos-groups[-1][0]>8000000:
        groups.append([pos,pos+size,[]])
    groups[-1][1]=max(groups[-1][1],pos+size)
    groups[-1][2].append((pos,size,t))
total=sum(b-a for a,b,_ in groups)
print('groups, transfer, tile bytes',len(groups),total,sum(n for _,n,_ in items),flush=True)
if '--estimate' in sys.argv:
    sys.exit()
if shutil.disk_usage(folder).free<total*3+2**31:
    raise RuntimeError('Not enough space')
with ThreadPoolExecutor(8) as pool:
    jobs=[pool.submit(fetch,(a,b-a)) for a,b,_ in groups]
    for job in jobs:
        job.result()
print('Assembling',flush=True)
h.update(min_lon_e7=1150000000,min_lat_e7=150000000,max_lon_e7=1620000000,max_lat_e7=520000000,
         center_lon_e7=1370000000,center_lat_e7=360000000,center_zoom=5)
with write(str(target/'japan.tmp')) as out:
    for a,b,group in groups:
        data=get(a,b-a)
        for p,n,t in group:
            tile=data[p-a:p-a+n]
            gzip.decompress(tile)
            out.write_tile(t,tile)
    out.finalize(h,reader.metadata())
(target/'japan.tmp').replace(target/'japan.pmtiles')
shutil.copyfile(folder/'cells.json',target/'coverage.json')
print('Done',flush=True)
