"""Public collection reads, shared Anitabi cache and private map overrides."""
import gzip
import hashlib
import json
import math
import re
from zipfile import ZipFile
import sqlite3
import threading
import time
from contextlib import closing, nullcontext
from functools import lru_cache
from pathlib import Path
from typing import Literal

import httpx
import brotli
from fastapi import HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from .bangumi_api import BangumiAPI
from .config import load_optional
from .atlas_personal import register_personal
from .atlas_accounts import register_accounts
from .atlas_transit import register_transit
from .atlas_hybrid import register_hybrid

WEB = Path(__file__).resolve().parents[1] / "web"
TYPES = (2, 1, 4, 6)


class Preference(BaseModel):
    owner: int | None = None
    action: Literal["auto", "include", "exclude"]
    visible: bool


class PreferenceBatch(BaseModel):
    owner: int
    changes: dict[int, Preference] = Field(min_length=1, max_length=10000)


class Landmarks:
    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        self.next_request = 0
        self.client = httpx.Client(base_url="https://api.anitabi.cn/bangumi/", timeout=8,
                                   headers={"User-Agent": "bgmLikes/1.0 (https://bgmhiway.asia)"})
        with closing(sqlite3.connect(path)) as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS works(id INTEGER PRIMARY KEY, expires REAL, payload TEXT);
                CREATE TABLE IF NOT EXISTS snapshot(id INTEGER PRIMARY KEY, version INTEGER, payload TEXT);
                CREATE TABLE IF NOT EXISTS atlas_history(id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS prefs(uid INTEGER, sid INTEGER, action TEXT, visible INTEGER,
                    PRIMARY KEY(uid,sid));
            """)

    def fetch(self, sid, route):
        time.sleep(max(0, self.next_request - time.monotonic()))
        self.next_request = time.monotonic() + .5
        response = self.client.get(f"{sid}/{route}")
        if response.status_code == 404 and route == "lite":
            return None
        return response.raise_for_status().json()

    def local(self, ids, connection=None):
        with (nullcontext(connection) if connection else closing(sqlite3.connect(self.path))) as db:
            result = {}
            for sid in ids:
                row = db.execute("SELECT payload FROM snapshot WHERE id=?", (sid,)).fetchone()
                # Keep supplemental IDs alongside a snapshot even after the HTTP TTL.
                cached = db.execute("SELECT payload FROM works WHERE id=? AND (expires>? OR ?)",
                                    (sid, time.time(), bool(row))).fetchone()
                extra = json.loads(cached[0]) if cached else None
                retired = set()
                if extra:
                    history = db.execute("SELECT payload FROM atlas_history WHERE id=?", (sid,)).fetchone()
                    if history:
                        retired = {p["id"] for p in json.loads(history[0])["points"]}
                        extra["points"] = [p for p in extra["points"] if p.get("id") not in retired]
                if row:
                    work = json.loads(row[0])
                    if extra:
                        points = {p["id"]: p for p in work["points"]}
                        for p in extra["points"]:
                            if p.get("id") and p.get("geo"):
                                points.setdefault(p["id"], p)
                        work["points"] = list(points.values())
                    result[sid] = work
                elif extra and extra["points"]:
                    result[sid] = extra
            return result

    def lookup(self, sid):
        local = self.local([sid])
        if sid in local:
            return local[sid]
        with closing(sqlite3.connect(self.path)) as db:
            def cached():
                return db.execute("SELECT expires,payload FROM works WHERE id=?", (sid,)).fetchone()

            row = cached()
            if row and row[0] > time.time():
                return json.loads(row[1])
            with self.lock:
                row = cached()
                if row and row[0] > time.time():
                    return json.loads(row[1])
                try:
                    info = self.fetch(sid, "lite")
                    result = None
                    if info is not None:
                        points = self.fetch(sid, "points/detail")
                        if not isinstance(points, list):
                            raise ValueError()
                        result = dict(id=sid, title=info.get("cn") or info["title"],
                                      city=info.get("city"), color=info.get("color"),
                                      center=info.get("geo"), zoom=info.get("zoom"),
                                      cover=info.get("cover"), points=points)
                except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
                    self.next_request = time.monotonic() + 3
                    if row and row[1] != "null":
                        return json.loads(row[1])
                    raise HTTPException(503, "巡礼服务暂不可用，请稍后重试")
                with db:
                    db.execute("REPLACE INTO works VALUES(?,?,?)",
                               (sid, time.time() + 86400 * (7 if result else 14), json.dumps(result)))
                return result


def overview_points(works):
    """Match updateDots at desktop zoom 7, before personal marker overrides."""
    cells = {}
    scale = 512 * 2**7 / 13
    for work in works:
        for point in work["points"]:
            lat, lng = point["geo"]
            phi = math.radians(max(-85.051129, min(85.051129, lat)))
            # Keep a representative per work so "my works" can filter first.
            cell = (work["id"], math.floor((lng / 360 + .5) * scale),
                    math.floor((.5 - math.asinh(math.tan(phi)) / math.tau) * scale))
            rank = point.get("priority") or 0
            if cell not in cells or rank > cells[cell][0]:
                cells[cell] = (rank, [f"{work['id']}/{point['id']}", lat, lng,
                                      work.get("color"), point.get("cn") or point.get("name") or work["title"], rank])
    return [row for _, row in cells.values()]


def pack_work(work):
    """Wire format v1. History keeps its original point objects and notes."""
    sid = work["id"]
    rows = []
    for p in work["points"]:
        pid = p["id"]
        image = p.get("image")
        if image:
            for kind, prefix in enumerate((f"https://image.anitabi.cn/points/{sid}/{pid}",
                                           f"https://image.anitabi.cn/user/0/bangumi/{sid}/points/{pid}")):
                if image.startswith(prefix) and image.endswith(".jpg?plan=h160"):
                    image = [kind, image[len(prefix):-len(".jpg?plan=h160")]]
                    break
        row = [pid, *p["geo"], p.get("priority"), p.get("name"), p.get("cn"), image,
               p.get("ep"), p.get("s"), p.get("folder"), p.get("origin"), bool(p.get("mark"))]
        origin = p.get("originURL")
        if origin != f"https://www.anitabi.cn/map?bangumiId={sid}&pid={pid}":
            row.append(origin)
        rows.append(row)
    return {**work, "points": rows}


@lru_cache(maxsize=32)
def _encoded_asset(path, revision, encoding):
    raw = path.read_bytes()
    body = (brotli.compress(raw, quality=6) if encoding == "br"
            else gzip.compress(raw, compresslevel=6, mtime=0))
    return body, '"' + hashlib.sha256(body).hexdigest() + '"'


def atlas_asset(request, path):
    """Only for allowlisted static text files. PMTiles requires original byte offsets."""
    accepted = {v.strip().lower() for v in request.headers.get("accept-encoding", "").split(",")}
    encoding = next((e for e in ("br", "gzip") if e in accepted), None)
    if not encoding or "range" in request.headers:
        return FileResponse(path, headers={"Vary": "Accept-Encoding"})
    stat = path.stat()
    body, etag = _encoded_asset(path, (stat.st_mtime_ns, stat.st_size, stat.st_ino), encoding)
    headers = {"Vary": "Accept-Encoding", "ETag": etag, "Cache-Control": "public, no-cache"}
    if path.name in {"maplibre-gl.css", "maplibre-gl.js", "pmtiles.js"}:
        headers["Cache-Control"] = "public, max-age=86400"
    if any(v.strip().removeprefix("W/") in ("*", etag)
           for v in request.headers.get("if-none-match", "").split(",")):
        return Response(status_code=304, headers=headers)
    headers["Content-Encoding"] = encoding
    types = {".js":"text/javascript", ".css":"text/css", ".html":"text/html", ".json":"application/json"}
    return Response(body, media_type=types[path.suffix], headers=headers)


def register_map(app, path, session, blocked):
    cache = Landmarks(path)
    private = path.with_suffix(".personal.db")
    # Include manual additions and visibility overrides in the daily account backup.
    with closing(sqlite3.connect(private)) as db, db:
        db.execute("ATTACH DATABASE ? AS atlas", (str(path),))
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM main.sqlite_master WHERE name='prefs'").fetchone():
            db.execute("""CREATE TABLE main.prefs(uid INTEGER, sid INTEGER, action TEXT,
                          visible INTEGER, PRIMARY KEY(uid,sid))""")
            db.execute("INSERT INTO main.prefs SELECT * FROM atlas.prefs")
    session, legacy = register_accounts(app, private, session)
    register_personal(app, private, session, blocked)
    register_transit(app, private, session)
    register_hybrid(app)

    @app.get("/atlas-planner.js")
    def planner(request: Request):
        return atlas_asset(request, WEB / "atlas-planner.js")

    @app.get("/atlas-planner.css")
    def planner_style(request: Request):
        return atlas_asset(request, WEB / "atlas-planner.css")

    public = BangumiAPI("")  # Never expose private collections via the site token.

    @app.get("/map")
    def page():
        return FileResponse(WEB / "map.html")

    @app.get("/atlas/japan")
    @app.get("/atlas")
    def atlas_page(request: Request):
        return atlas_asset(request, WEB / "atlas.html")

    @app.get("/atlas-parts/{name}")
    def public_part(name: str, request: Request):
        if not re.fullmatch(r"(?:index|[a-f0-9]{32})\.json", name):
            raise HTTPException(404)
        file = path.parent / "atlas-parts" / name
        if not file.is_file():
            raise HTTPException(404)
        response = atlas_asset(request, file)
        if name != "index.json":
            response.headers["Cache-Control"] = "public, max-age=604800, immutable"
        return response

    @app.get("/atlas-walk-data/{name}")
    def walk_graph(name: str, request: Request):
        if not re.fullmatch(r"[a-z0-9-]+[.]json", name):
            raise HTTPException(404)
        path = WEB / "walk-data" / name
        if not path.is_file():
            raise HTTPException(404)
        return atlas_asset(request, path)

    @app.get("/atlas-japan/{name}")
    def japan_asset(name: str, request: Request):
        if name in {"atlas-japan.js", "style.js", "atlas-walk.js", "vector-reader.js", "summer-rail.js"}:
            return atlas_asset(request, WEB / "tokyo" / name)
        directory = WEB.parent / "data" / "tokyo" / "japan"
        if name not in {"japan.pmtiles", "coverage.json", "pmtiles.js", "maplibre-gl.js", "maplibre-gl.css"} or not (directory / name).is_file():
            raise HTTPException(404, "全国地图资源尚未生成")
        if name == "japan.pmtiles":
            return FileResponse(directory / name)
        return atlas_asset(request, directory / name)

    @app.get("/atlas-library.js")
    def atlas_library(request: Request):
        return atlas_asset(request, WEB / "atlas-library.js")

    @app.get("/atlas-personal.js")
    def atlas_personal(request: Request):
        return atlas_asset(request, WEB / "atlas-personal.js")

    @app.get("/atlas-google.js")
    def atlas_google(request: Request):
        return atlas_asset(request, WEB / "atlas-google.js")

    @app.get("/atlas-regions.js")
    def atlas_regions(request: Request):
        return atlas_asset(request, WEB / "atlas-regions.js")

    @app.get("/atlas-batch.js")
    def atlas_batch(request: Request):
        return atlas_asset(request, WEB / "atlas-batch.js")

    @app.get("/atlas-regions/{code}.json")
    def region_shape(code: str):
        if not re.fullmatch(r"index|[0-9]{2}(?:[0-9]{3}|c[0-9]+)?", code):
            raise HTTPException(404)
        try:
            with ZipFile(WEB / "atlas-regions.zip") as archive:
                body = archive.read(code + ".json")
        except (FileNotFoundError, KeyError):
            raise HTTPException(404)
        return Response(body, media_type="application/json",
                        headers={"Cache-Control": "public, max-age=86400"})

    @app.get("/v1/pilgrimage/map-config")
    def map_config(response: Response):
        # Only use the generic vault variable when explicitly designated for browser use.
        key = load_optional("GOOGLE_MAPS_BROWSER_KEY")
        if not key and load_optional("ATLAS_USE_GOOGLE_API_KEY") == "1":
            key = load_optional("GOOGLE_API_KEY")
        response.headers["Cache-Control"] = "no-store"
        return {
            "key": key,
            "mapId": load_optional("GOOGLE_MAPS_MAP_ID"),
            "minimalMapId": load_optional("GOOGLE_MAPS_MINIMAL_MAP_ID"),
            "detailedMapId": load_optional("GOOGLE_MAPS_DETAILED_MAP_ID"),
        }

    atlas_lock = threading.Lock()
    atlas_cache = {}

    @app.get("/v1/pilgrimage/atlas/notes/{sid}")
    def atlas_notes(sid: int):
        if not 0 < sid < 2**31 or sid in blocked:
            raise HTTPException(404)
        work = cache.local([sid]).get(sid)
        if not work:
            raise HTTPException(404)
        return {p["id"]: p["mark"] for p in work["points"] if p.get("mark")}

    @app.get("/v1/pilgrimage/atlas")
    def atlas(request: Request, full: bool = False, compact: bool = False, overview: bool = False,
              packed: bool = False):
        # One compressed public dataset per database revision, no user preferences.
        packed = packed and full and compact and not overview
        if overview:
            full, compact = False, True
        accepted = {item.strip().lower() for item in request.headers.get("accept-encoding", "").split(",")}
        encoding = "br" if compact and "br" in accepted else "gzip"
        variant = (full, compact, encoding, overview, packed)
        with atlas_lock:
            stamp = path.stat().st_mtime_ns
            if stamp not in atlas_cache:
                atlas_cache.clear()
                atlas_cache[stamp] = {}
            if variant not in atlas_cache[stamp]:
                with closing(sqlite3.connect(path)) as db:
                    db.execute("BEGIN")
                    ids = [sid for sid, in db.execute(
                        "SELECT id FROM snapshot UNION SELECT id FROM works WHERE payload!='null'"
                    ) if sid not in blocked]
                    data = list(cache.local(ids, db).values())
                    history = [] if not full else [json.loads(raw) for sid, raw in db.execute(
                        "SELECT id,payload FROM atlas_history") if sid not in blocked]
                    version = db.execute("SELECT max(version) FROM snapshot").fetchone()[0]
                if compact and not overview:
                    for work in history if packed else data + history:
                        for point in work["points"]:
                            for field in ("originLink", "uid", "density", "isFolder", "fid", "mid"):
                                point.pop(field, None)
                payload = {"works": data, "history": history, "modified": version} if full else data
                if overview:
                    payload = overview_points(data)
                elif packed:
                    payload["works"] = [pack_work(w) for w in data]
                    payload["format"] = 1
                encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
                body = (brotli.compress(encoded, quality=5) if encoding == "br"
                        else gzip.compress(encoded, compresslevel=5, mtime=0))
                etag = 'W/"' + hashlib.sha256(encoded).hexdigest() + '"'
                atlas_cache[stamp][variant] = body, etag
            body, etag = atlas_cache[stamp][variant]
        headers = {"Vary": "Accept-Encoding", "Cache-Control": "private, no-cache", "ETag": etag}
        validators = request.headers.get("if-none-match", "").split(",")
        if any(v.strip().removeprefix("W/") in ("*", etag[2:]) for v in validators):
            return Response(status_code=304, headers=headers)
        if encoding in accepted:
            headers["Content-Encoding"] = encoding
        else:
            body = gzip.decompress(body)
        return Response(body, media_type="application/json", headers=headers)

    @app.get("/v1/pilgrimage/me")
    def me(request: Request, response: Response):
        response.headers["Cache-Control"] = "private, no-store"
        user = session(request)
        if not user:
            old = legacy(request)
            return {"legacy": {"uid":old.user_id, "username":old.username}} if old else {}
        with closing(sqlite3.connect(private)) as db:
            row = db.execute("SELECT source FROM subscriptions WHERE uid=?", (user.user_id,)).fetchone()
            rows = db.execute("SELECT sid,action,visible FROM prefs WHERE uid=?", (user.user_id,))
            linked = db.execute("SELECT username FROM atlas_bangumi WHERE account=?", (user.id,)).fetchone()
            return dict(username=user.username, uid=user.user_id, accountId=user.id,
                        bangumi=linked[0] if linked else None, source=row[0] if row else "",
                        prefs={sid: dict(action=a, visible=bool(v)) for sid, a, v in rows})

    @app.put("/v1/pilgrimage/preferences/batch")
    def save_batch(request: Request, body: PreferenceBatch):
        user = session(request)
        if not user:
            raise HTTPException(401, "请重新登录")
        if body.owner != user.user_id:
            raise HTTPException(409, "账号已切换，请刷新页面")
        if any(not 0 < sid < 2**31 for sid in body.changes):
            raise HTTPException(400)
        with closing(sqlite3.connect(private)) as db, db:
            db.executemany("REPLACE INTO prefs VALUES(?,?,?,?)",
                           [(user.user_id, sid, pref.action, pref.visible)
                            for sid, pref in body.changes.items()])
        return {"ok": True}

    @app.put("/v1/pilgrimage/preferences/{sid}")
    def save(request: Request, sid: int, body: Preference):
        user = session(request)
        if not user:
            raise HTTPException(401, "请重新登录")
        if body.owner is not None and body.owner != user.user_id:
            raise HTTPException(409, "账号已切换，请刷新页面")
        if not 0 < sid < 2**31:
            raise HTTPException(400)
        with closing(sqlite3.connect(private)) as db, db:
            db.execute("REPLACE INTO prefs VALUES(?,?,?,?)",
                       (user.user_id, sid, body.action, body.visible))
        return {"ok": True}

    @app.get("/v1/pilgrimage/profile")
    def profile(username: str = Query(pattern=r"^[a-zA-Z0-9_\-]{1,64}$")):
        try:
            # v0 treats a numeric path as a username even when a custom handle exists.
            route = f"/user/{username}" if username.isdigit() else f"/v0/users/{username}"
            result = public._request("GET", route, deadline=time.monotonic()+12)
            return {"uid": int(result["id"]), "username": result["username"]}
        except (httpx.HTTPError, RuntimeError, ValueError, KeyError):
            raise HTTPException(502, "无法读取 Bangumi 用户，请检查用户名或 UID")

    @app.get("/v1/pilgrimage/collections")
    def collections(username: str = Query(pattern=r"^[a-zA-Z0-9_\-]{1,64}$"), kind: int = 2,
                    details: bool = False):
        if kind not in TYPES:
            raise HTTPException(400)
        try:
            entries = public.fetch_collections(username, subject_type=kind, max_seconds=45)
        except (httpx.HTTPError, RuntimeError, ValueError, KeyError):
            raise HTTPException(502, "读取公开收藏失败，请检查用户名或稍后重试")
        return [dict(subject_id=e.subject_id, subject_type=kind, state=e.state) if details else e.subject_id
                for e in entries if e.subject_id not in blocked and
                (e.state == "看过" or (kind == 2 and e.state == "在看"))]

    @app.get("/v1/pilgrimage/search")
    def search(q: str = Query(min_length=1, max_length=100)):
        try:
            items = public.search_subjects(q, subject_types=TYPES, deadline=time.monotonic()+15)["data"]
        except (httpx.HTTPError, RuntimeError, ValueError, KeyError):
            raise HTTPException(502, "Bangumi 搜索失败，可直接输入条目 ID")
        return [dict(id=i["subject_id"], title=i["name_cn"] or i["name"], date=i["date"])
                for i in items if i["subject_id"] not in blocked]

    @app.get("/v1/pilgrimage/index")
    def index():
        with closing(sqlite3.connect(path)) as db:
            version = db.execute("SELECT version FROM snapshot LIMIT 1").fetchone()
            rows = db.execute("SELECT id FROM snapshot UNION SELECT id FROM works WHERE expires>? AND payload!='null'",
                              (time.time(),))
            return dict(version=version[0] if version else None, ids=[r[0] for r in rows if r[0] not in blocked])

    @app.get("/v1/pilgrimage/local")
    def local(ids: list[int] = Query()):
        if len(ids) > 40 or any(not 0 < sid < 2**31 for sid in ids):
            raise HTTPException(400)
        return cache.local(dict.fromkeys(sid for sid in ids if sid not in blocked))

    @app.get("/v1/pilgrimage/works/{sid}")
    def work(sid: int):
        if not 0 < sid < 2**31 or sid in blocked:
            raise HTTPException(404)
        return cache.lookup(sid)
