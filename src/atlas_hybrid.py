"""Versioned public GTFS snapshots and bounded fallback for browser routing."""
from dataclasses import dataclass
from functools import lru_cache
import atexit
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time

from fastapi import HTTPException, Request, Response
from fastapi.responses import FileResponse

from .atlas_transit import Journey, JST

WEB = Path(__file__).resolve().parents[1] / "web"
# Only reviewed redistribution licences belong here. Keep commercial keys and
# restricted feeds in their server-side providers.
PACKS = {
    "tama": ("多摩西部 · 立川、国立、昭岛", ("tachikawa", "kunikko", "aoyagikko", "akishima")),
    "tokyo": ("东京 · 都营轨道及巴士", ("toei","arakawa","katsushika","toeibus","railguide","tachikawa","kunikko","aoyagikko","akishima")),
    "japan": ("日本全国 · 铁路与巴士估算", ("japanrail","kantoferry")),
    "kanto": ("关东铁路、巴士与渡轮（估算）", ("kantorail", "kantobus", "kantoferry")),
}
SHARDS = WEB / "japan-transit"
NODE = shutil.which("node")
SLOTS = threading.BoundedSemaphore(2)
LOCK = threading.Lock()
LIMITS = {}


@dataclass(frozen=True)
class Snapshot:
    meta: dict
    raw: bytes
    compressed: bytes


@lru_cache(maxsize=4)
def snapshot(region, modified):
    title, _ = PACKS[region]
    feeds, sources = [], []
    for path, _ in modified:
        if path.name == "index.json":
            zones = json.loads(path.read_bytes())
            continue
        feeds.append(path.read_bytes())
        data = json.loads(feeds[-1])
        lat, lng, _ = zip(*data["stops"])
        info = {k: data[k] for k in ("id","publisher","title","credit","license","start","end")}
        info["bounds"] = [min(lat)-.015, min(lng)-.018, max(lat)+.015, max(lng)+.018]
        sources.append(info)
        for key in ("geometryCredit", "brtCredit", "ferryCredit"):
            if data.get(key):
                info[key] = data[key]
        del data
    raw = b'{"schema":2,"feeds":[' + b','.join(feeds) + b']}'
    compressed = gzip.compress(raw, compresslevel=3, mtime=0)
    meta = dict(id=region, name=title, sources=sources,
                start=min(f["start"] for f in sources), end=max(f["end"] for f in sources if f["id"]!="railguide") if any(f["id"]!="railguide" for f in sources) else None,
                version=hashlib.sha256(raw).hexdigest()[:20], size=len(compressed))
    if region == "japan":
        bus = dict(sources[0],id="japanbus",title="全国巴士站点与线路 2022",
                   credit="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P11-2022.html",
                   geometryCredit="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N07-2022.html",
                   brtCredit="https://tokyo-brt.co.jp/bus-stops/")
        # Remote islands may have bus service without rail.
        bus["bounds"] = [24,122,46,146]
        sources.append(bus)
        meta["zones"] = zones
        meta["version"] = hashlib.sha256(raw + json.dumps(zones).encode()).hexdigest()[:20]
    return Snapshot(meta,raw,compressed)


def files(region):
    paths = [WEB / f"{key}.gtfs.json" for key in PACKS[region][1]]
    if region=="japan":
        paths.append(SHARDS/"index.json")
        if not all(p.is_file() for p in paths):
            return []
    return paths


def local_zones(zones, points):
    cells = {x*1000+y for lat,lon in points
             for x in range(int((lat-.065)*5),int((lat+.065)*5)+1)
             for y in range(int((lon-.085)*5),int((lon+.085)*5)+1)}
    return [name for name,entry in zones.items() if not cells.isdisjoint(entry["cells"])]


def shard(name, version):
    zones = get_pack("japan").meta["zones"]
    if name not in zones or zones[name]["version"] != version:
        raise HTTPException(409,"巴士数据已更新，请重新规划")
    return (SHARDS / (name+".json.gz")).read_bytes()


def get_pack(region):
    if region in PACKS:
        modified = tuple((p, p.stat().st_mtime_ns) for p in files(region) if p.is_file())
        if modified:
            return snapshot(region, modified)
    raise HTTPException(404,"该区域尚无公共交通数据")


class RouteWorker:
    """Reuse one immutable public network, with exclusive access per request."""

    def __init__(self):
        self.lock = threading.Lock()
        self.proc = self.key = self.idle = None

    def stop(self):
        if self.idle:
            self.idle.cancel()
            self.idle = None
        if self.proc:
            self.proc.kill()
            self.proc.wait()
            self.proc.stdin.close()
            self.proc.stdout.close()
            self.proc = self.key = None

    def expire(self):
        with self.lock:
            if self.idle is threading.current_thread():
                self.stop()

    def run(self, key, pack, query):
        if self.idle:
            self.idle.cancel()
            self.idle = None
        prefix = b'{'
        if self.proc is None or self.key != key or self.proc.poll() is not None:
            self.stop()
            raw = pack.raw
            if key[2]:
                extra = b",".join(gzip.decompress(shard(k, version)) for k, version in key[2])
                raw = raw[:-2] + b"," + extra + b"]}"
            # Feed JSON may contain line breaks. Send a compact single frame.
            prefix += b'"feed":' + raw.replace(b"\n", b" ").replace(b"\r", b" ") + b','
            self.proc = subprocess.Popen(
                [NODE, "--max-old-space-size=160", str(WEB / "atlas-bus.js"), "--worker"],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                env={k: os.environ[k] for k in ("SystemRoot", "TEMP", "TMP") if k in os.environ})
            self.key = key
        timer = threading.Timer(8, self.proc.kill)
        timer.daemon = True
        timer.start()
        try:
            self.proc.stdin.write(prefix + b'"query":' + query.model_dump_json().encode() + b'}\n')
            self.proc.stdin.flush()
            result = json.loads(self.proc.stdout.readline())
        except (OSError, ValueError):
            self.stop()
            raise
        finally:
            timer.cancel()
        self.idle = threading.Timer(60, self.expire)
        self.idle.daemon = True
        self.idle.start()
        return result


WORKERS = [RouteWorker(), RouteWorker()]
for worker in WORKERS:
    atexit.register(worker.stop)


def register_hybrid(app):
    @app.get("/v1/pilgrimage/ferry-reference")
    def ferry_reference(request: Request):
        path = WEB.parent / "data/jp-deploy/ferry-reference.json"
        if not request.client or request.client.host not in ("127.0.0.1", "::1") or not path.is_file():
            raise HTTPException(404)
        return FileResponse(path, media_type="application/json", headers={"Cache-Control": "no-store"})

    @app.get("/atlas-kanto.js")
    def kanto_worker():
        return FileResponse(WEB / "atlas-kanto.js", media_type="text/javascript")

    @app.get("/atlas-bus.js")
    def bus_worker():
        return FileResponse(WEB / "atlas-bus.js",media_type="text/javascript")

    @app.get("/atlas-hybrid.js")
    def hybrid_client():
        return FileResponse(WEB / "atlas-hybrid.js",media_type="text/javascript")

    @app.get("/v1/pilgrimage/bus")
    def manifest(response: Response):
        response.headers["Cache-Control"]="no-store"
        return {"server":bool(NODE), "regions":[get_pack(k).meta for k in PACKS if any(p.is_file() for p in files(k))]}

    @app.get("/v1/pilgrimage/bus/{region}/{version}")
    def download(region: str, version: str):
        if region.startswith("jp"):
            payload=shard(region,version)
        else:
            pack=get_pack(region)
            if pack.meta["version"]!=version:
                raise HTTPException(409,"数据已更新，请重新规划")
            payload=pack.compressed
        return Response(payload,media_type="application/json",
                        headers={"Content-Encoding":"gzip","Cache-Control":"public, max-age=31536000, immutable"})

    @app.post("/v1/pilgrimage/bus/{region}/{version}")
    def calculate(request: Request, response: Response, region: str, version: str, query: Journey):
        response.headers["Cache-Control"]="private, no-store"
        if request.headers.get("x-atlas")!="1" or request.headers.get("sec-fetch-site","same-origin")!="same-origin":
            raise HTTPException(403)
        if not NODE:
            raise HTTPException(503,"服务器未安装 Node.js")
        pack=get_pack(region)
        if pack.meta["version"]!=version:
            raise HTTPException(409,"数据已更新，请重新规划")
        if not query.departure.tzinfo:
            raise HTTPException(400,"请指定时区")
        date=query.departure.astimezone(JST).date().isoformat()
        valid = [f["bounds"] for f in pack.meta["sources"] if f["start"] <= date <= f["end"]]
        if not valid:
            raise HTTPException(400,"日期超出时刻表范围")
        if any(not any(s<=a<=n and w<=b<=e for s,w,n,e in valid)
               for a,b in (query.origin,query.destination)):
            return {"routes":[]}
        with LOCK:
            now=time.monotonic()
            ip=request.client.host if request.client else "unknown"
            if len(LIMITS)>1024:
                for host,(expiry,_) in list(LIMITS.items()):
                    if expiry<=now:
                        del LIMITS[host]
            expiry,count=LIMITS.get(ip,(0,0))
            if expiry<=now:
                expiry,count=now+60,0
            if count>=120:
                raise HTTPException(429,"服务器查询频繁，请使用本机计算")
            LIMITS[ip]=(expiry,count+1)
        if not SLOTS.acquire(timeout=.25):
            raise HTTPException(503,"服务器繁忙，请稍后重试")
        try:
            zones = pack.meta.get("zones", {})
            keys = local_zones(zones, (query.origin, query.destination))
            key = (region, version, tuple((k, zones[k]["version"]) for k in keys))
            # Prefer a warm graph, then an empty slot. Never queue behind
            # another journey when the second slot is free.
            for worker in sorted(WORKERS, key=lambda w: (w.key != key, w.key is not None)):
                if worker.lock.acquire(blocking=False):
                    try:
                        result = worker.run(key, pack, query)
                        return result if isinstance(result, dict) else {"routes": result}
                    finally:
                        worker.lock.release()
            raise HTTPException(503, "服务器繁忙，请稍后重试")
        except (OSError,subprocess.SubprocessError,ValueError):
            raise HTTPException(503,"服务器公共交通计算暂不可用") from None
        finally:
            SLOTS.release()
