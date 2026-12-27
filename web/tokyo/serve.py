"""Local static Tokyo trial. Only the public output is served."""
import asyncio
from collections import OrderedDict, defaultdict
from contextlib import asynccontextmanager
from hashlib import sha256
import argparse
import gzip
import math
import zipfile
import json
import shutil
from pathlib import Path
from urllib.request import urlopen

import httpx
import uvicorn
from assets import prepare_assets
from starlette.applications import Starlette
from starlette.responses import RedirectResponse, Response
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

here = Path(__file__).resolve().parent
base = here.parents[1] / 'data' / 'tokyo'
parser = argparse.ArgumentParser()
parser.add_argument('--japan', action='store_true')
nationwide = parser.parse_args().japan
public = base / ('japan' if nationwide else 'public')
public.mkdir(parents=True, exist_ok=True)
shutil.copy(here / ('japan.html' if nationwide else 'index.html'), public / 'index.html')
for name in ['map.js', 'style.js'] + (['japan.js'] if nationwide else []):
    shutil.copy(here / name, public / name)
prepare_assets(public)

snapshot = base.parent / ('japan-atlas.json' if nationwide else 'tokyo-atlas.json')
if not snapshot.exists():
    with urlopen('http://127.0.0.1:8793/v1/pilgrimage/atlas?full=true&compact=true',timeout=45) as response:
        snapshot.write_bytes(response.read())
if nationwide:
    cells = {tuple(pair) for pair in json.loads((public / 'coverage.json').read_bytes())}
    with zipfile.ZipFile(here.parents[1] / 'web/atlas-regions.zip') as archive:
        regions = json.loads(archive.read('index.json'))
        for region in regions:
            polygons = json.loads(archive.read(region['id']+'.json'))
            # Use the main island of each region for navigation (Tokyo includes remote islands).
            main = max(polygons, key=lambda poly: len(poly[0]))[0]
            x, y = zip(*main)
            region['bounds'] = [[min(x), min(y)], [max(x), max(y)]]
        (public / 'regions.json').write_text(json.dumps(regions,ensure_ascii=False),encoding='utf8')


def covered(lat, lon):
    if not nationwide:
        return 139.642 < lon < 139.805 and 35.635 < lat < 35.755
    if not (115 < lon < 162 and 15 < lat < 52):
        return False
    x = int((lon + 180) * 2048 / 360)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 1024)
    return (x, y) in cells


features = []
works = {}
images = []
for work in json.loads(snapshot.read_bytes())['works']:
    for point in work['points']:
        lat, lon = point['geo']
        if covered(lat, lon):
            image = point['image'] or ''
            if image.startswith('https://image.anitabi.cn/'):
                images.append(image.replace('plan=h160', 'plan=h360'))
                version = sha256(images[-1].encode()).hexdigest()[:16]
                image = f'/preview/{len(images)-1}?v={version}'
            else:
                image = ''
            if nationwide:
                works.setdefault(work['id'], dict(title=work['title'], original=work.get('original'),
                    color=work['color'] or '#dc356c', points=[]))['points'].append(
                        [lon, lat, point['cn'] or point['name'], image, point['ep']])
                continue
            features.append(dict(type='Feature',geometry=dict(type='Point',coordinates=[lon,lat]),
                properties=dict(title=work['title'],color=work['color'] or '#dc356c',
                    name=point['cn'] or point['name'],image=image,ep=point['ep'])))
if nationwide:
    payload = json.dumps(list(works.values()),ensure_ascii=False,separators=(',',':')).encode()
    compressed = gzip.compress(payload, compresslevel=3)
    print(len(works), 'works', sum(len(w['points']) for w in works.values()), 'Japan scenes')
else:
    (public / 'scenes.json').write_text(json.dumps(dict(type='FeatureCollection',features=features),
        ensure_ascii=False,separators=(',',':')), encoding='utf8')
    print(len(features), 'Tokyo scenes')


async def catalog(request):
    if 'gzip' in request.headers.get('accept-encoding',''):
        return Response(compressed,media_type='application/json',headers={'Content-Encoding':'gzip','Vary':'Accept-Encoding'})
    return Response(payload,media_type='application/json',headers={'Vary':'Accept-Encoding'})


@asynccontextmanager
async def lifespan(app):
    # Build the TLS context once, outside the request path.
    limits = httpx.Limits(max_connections=8, max_keepalive_connections=4, keepalive_expiry=60)
    async with httpx.AsyncClient(timeout=10, limits=limits) as client:
        app.state.client = client
        app.state.cache = OrderedDict()
        app.state.locks = defaultdict(asyncio.Lock)
        yield


async def preview(request):
    index = request.path_params['index']
    if index >= len(images):
        return Response(status_code=404)
    url = images[index]
    state = request.app.state
    cache = state.cache
    async with state.locks[url]:
        if url in cache:
            cache.move_to_end(url)
            content, mime = cache[url]
        else:
            try:
                result = await state.client.get(url)
                result.raise_for_status()
            except httpx.HTTPError:
                return Response(status_code=502)
            mime = result.headers.get('content-type', '').split(';')[0]
            if mime not in {'image/jpeg', 'image/webp', 'image/png', 'image/avif', 'image/gif'}:
                return Response(status_code=502)
            content = result.content
            # Cap retained image bytes at 32 MiB. Never cache errors.
            if 0 < len(content) <= 256 * 1024:
                cache[url] = content, mime
                if len(cache) > 128:
                    cache.popitem(last=False)
    return Response(content, media_type=mime, headers={'Cache-Control': 'private, max-age=300'})


async def full_atlas(request):
    # Use the main origin for account cookies and existing localStorage.
    return RedirectResponse('http://127.0.0.1:8793/atlas/japan', status_code=307)


routes = [Route('/', full_atlas), Route('/works.json', catalog)] if nationwide else []
routes.extend([Route('/preview/{index:int}', preview),
               Mount('/', app=StaticFiles(directory=public, html=True))])
app = Starlette(lifespan=lifespan, routes=routes)
uvicorn.run(app,host='127.0.0.1',port=8795 if nationwide else 8794,access_log=False)
