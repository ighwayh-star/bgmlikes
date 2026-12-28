"""Account-scoped travel records, independent of the replaceable public atlas."""
import json
import sqlite3
import time
import httpx
from .bangumi_api import BangumiAPI
from scripts.sync_atlas import refresh
from contextlib import closing
from typing import Annotated

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, Field

Point = Annotated[str, Field(pattern=r"^[0-9]{1,12}/[a-zA-Z0-9_-]{1,96}$")]
Points = Annotated[list[Point], Field(max_length=80000)]


class Lodging(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    geo: tuple[Annotated[float, Field(ge=-90, le=90)], Annotated[float, Field(ge=-180, le=180)]]


class TravelDay(BaseModel):
    ids: Annotated[list[Point], Field(max_length=500)]
    hotel: Lodging | None = None


class Schedule(BaseModel):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    days: list[TravelDay] = Field(min_length=1, max_length=31)


class Plan(BaseModel):
    name: str = Field(max_length=100)
    ids: Points
    schedule: Schedule | None = None


class Visit(BaseModel):
    date: str = Field(pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    note: str = Field(max_length=1000)


class Journal(BaseModel):
    heart: Points
    check: Points
    plans: list[Plan] = Field(min_length=1, max_length=500)
    visits: dict[Point, Visit] = Field(default_factory=dict)


class Update(BaseModel):
    owner: int
    revision: int = Field(ge=0)
    data: Journal


def register_personal(app, path, session, blocked):
    with closing(sqlite3.connect(path)) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS journals(
                uid INTEGER PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS subscriptions(
                uid INTEGER PRIMARY KEY, updated INTEGER DEFAULT 0, payload TEXT DEFAULT '{}');
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            columns = {r[1] for r in db.execute("PRAGMA table_info(subscriptions)")}
            if "source" not in columns:
                db.execute("ALTER TABLE subscriptions ADD COLUMN source TEXT DEFAULT ''")
                db.execute("ALTER TABLE subscriptions ADD COLUMN bgm INTEGER")
                db.execute("ALTER TABLE subscriptions ADD COLUMN enabled INTEGER DEFAULT 1")
                db.execute("UPDATE subscriptions SET bgm=uid,source=CAST(uid AS TEXT),enabled=(updated>=0)")

    def identity(request, response):
        response.headers["Cache-Control"] = "private, no-store"
        user = session(request)
        if not user:
            raise HTTPException(401, "请重新登录")
        return user.user_id

    @app.get("/v1/pilgrimage/personal")
    def read(request: Request, response: Response, since: int = -1, collection: int = -1):
        uid = identity(request, response)
        with closing(sqlite3.connect(path)) as db:
            row = db.execute("SELECT revision,payload FROM journals WHERE uid=?", (uid,)).fetchone()
            sub = db.execute("SELECT updated,payload,enabled,source FROM subscriptions WHERE uid=?", (uid,)).fetchone()
        rev = row[0] if row else 0
        result = dict(owner=uid, revision=rev, subscribed=bool(sub[2]) if sub else None,
                      source=sub[3] if sub else "", updated=sub[0] if sub else 0)
        if row and since != rev:
            result["data"] = json.loads(row[1])
        if sub and sub[0] != collection:
            result["collections"] = {kind: [e for e in items if e["subject_id"] not in blocked]
                                     for kind, items in json.loads(sub[1]).items()}
        return result

    @app.put("/v1/pilgrimage/personal")
    def write(request: Request, response: Response, body: Update):
        uid = identity(request, response)
        if body.owner != uid:
            raise HTTPException(409, "账号已切换，请刷新页面")
        payload = body.data.model_dump_json(exclude_none=True)
        if len(payload.encode()) > 4_000_000:
            raise HTTPException(413, "记录过大，请先导出备份")
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT revision FROM journals WHERE uid=?", (uid,)).fetchone()
            if body.revision != (row[0] if row else 0):
                raise HTTPException(409, "另一设备已更新记录")
            db.execute("REPLACE INTO journals VALUES(?,?,?)", (uid, body.revision + 1, payload))
        return dict(owner=uid, revision=body.revision + 1)

    @app.put("/v1/pilgrimage/import")
    def import_library(request: Request, response: Response, owner: int,
                       username: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]):
        uid = identity(request, response)
        if uid != owner:
            raise HTTPException(409, "账号已切换，请刷新页面")
        api = BangumiAPI("")
        try:
            route = f"/user/{username}" if username.isdigit() else f"/v0/users/{username}"
            user = api._request("GET", route, deadline=time.monotonic()+15)
            bgm = int(user["id"])
            payload = refresh(api, bgm)
        except (httpx.HTTPError, RuntimeError, ValueError, KeyError, TypeError):
            raise HTTPException(502, "读取收藏失败，已保留旧数据，请检查用户名或稍后重试")
        finally:
            api._client.close()
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("""INSERT INTO subscriptions(uid,source,bgm,updated,payload) VALUES(?,?,?,?,?)
                ON CONFLICT(uid) DO UPDATE SET source=excluded.source,bgm=excluded.bgm,
                updated=max(updated+1,excluded.updated),payload=excluded.payload""",
                (uid,user["username"],bgm,int(time.time()),payload))
        return read(request,response,since=-1,collection=-1)

    @app.put("/v1/pilgrimage/subscription")
    def subscribe(request: Request, response: Response, owner: int, enabled: bool):
        uid = identity(request, response)
        if uid != owner:
            raise HTTPException(409, "账号已切换，请刷新页面")
        with closing(sqlite3.connect(path)) as db, db:
            if not db.execute("UPDATE subscriptions SET enabled=? WHERE uid=?", (enabled,uid)).rowcount:
                raise HTTPException(400,"请先导入 Bangumi 作品")
        return dict(subscribed=enabled)
