"""Timetabled journeys. Only the server knows the Ekispert key."""
from contextlib import closing
from datetime import datetime, timedelta, timezone
import sqlite3
from typing import Annotated, Literal

import httpx
from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, Field

from .config import load_optional

JST = timezone(timedelta(hours=9))
URL = "https://api.ekispert.jp/v1/json/search/course/extreme"
Coord = tuple[Annotated[float, Field(ge=20, le=46)], Annotated[float, Field(ge=122, le=154)]]


class AccessStop(BaseModel):
    geo: Coord
    minutes: int = Field(ge=1, le=60)


class Journey(BaseModel):
    origin: Coord
    destination: Coord
    departure: datetime
    sort: Literal["time", "price", "transfer", "ekispert"]
    estimates: bool = False
    walkLimit: int = Field(default=120, ge=1, le=300)
    entryStops: list[AccessStop] = Field(default_factory=list, max_length=4)
    exitStops: list[AccessStop] = Field(default_factory=list, max_length=4)
    expanded: bool = False
    islandBike: bool = False
    air: bool = False
    coach: bool = False
    diagnose: bool = False
    singleWalkLimit: int | None = Field(default=None, ge=1, le=300)


def many(value):
    return value if isinstance(value, list) else [value] if value else []


def value_text(value):
    return value.get("text", "") if isinstance(value, dict) else str(value or "")


def parse_course(course, departure):
    route = course["Route"]
    lines = many(route["Line"])
    points = many(route.get("Point"))
    path, steps = [], []
    for point in points:
        geo = point.get("GeoPoint", {})
        if geo.get("gcs") == "wgs84" and geo.get("lati_d") and geo.get("longi_d"):
            path.append([float(geo["lati_d"]), float(geo["longi_d"])])

    def station(i):
        return value_text(points[i].get("Station", {}).get("Name")) if i < len(points) else ""

    for i, line in enumerate(lines):
        kind = value_text(line.get("Type"))
        if kind not in ("train", "bus", "walk"):
            return None
        start = value_text(line.get("DepartureState", {}).get("Datetime"))
        end = value_text(line.get("ArrivalState", {}).get("Datetime"))
        steps.append(dict(mode=kind, name=value_text(line.get("Name")), start=start, end=end,
                          origin=station(i), destination=station(i+1)))
    if not any(s["mode"] != "walk" for s in steps):
        return None
    # Use arrival time to include the wait before the first train.
    minutes = sum(int(route.get(k, 0)) for k in ("timeWalk", "timeOther", "timeOnBoard"))
    if steps[-1]["end"]:
        minutes = round((datetime.fromisoformat(steps[-1]["end"]) - departure).total_seconds()/60)
    if minutes <= 0:
        return None
    prices = many(course.get("Price"))
    totals = {p["kind"]: int(p["Oneway"]) for p in prices
              if p.get("kind") in ("FareSummary", "ChargeSummary") and str(p.get("Oneway")).isdigit()}
    charge = any(p.get("kind") in ("Charge", "ChargeSummary") for p in prices)
    complete = "FareSummary" in totals and (not charge or "ChargeSummary" in totals)
    fare = sum(totals.values()) if complete else None
    return dict(mode="transit", minutes=minutes, walk=int(route.get("timeWalk", 0)),
                changes=int(route.get("transferCount", 0)), cost=fare, steps=steps, path=path)


def register_transit(app, path, session):
    @app.get("/v1/pilgrimage/transit")
    def availability(response: Response):
        response.headers["Cache-Control"] = "no-store"
        return {"available": bool(load_optional("EKISPERT_API_KEY"))}

    @app.post("/v1/pilgrimage/transit")
    def transit(request: Request, response: Response, query: Journey):
        response.headers["Cache-Control"] = "private, no-store"
        if request.headers.get("x-atlas") != "1" or request.headers.get("sec-fetch-site","same-origin") != "same-origin":
            raise HTTPException(403)
        user = session(request)
        if not user:
            raise HTTPException(401, "请登录后查询公共交通")
        key = load_optional("EKISPERT_API_KEY")
        if not key:
            raise HTTPException(503, "未配置日本公共交通服务")
        if not query.departure.tzinfo:
            raise HTTPException(400, "请指定时区")
        depart = query.departure.astimezone(JST)
        now = datetime.now(JST)
        if not 0 <= (depart.date() - now.date()).days <= 90:
            raise HTTPException(400, "请选择日本时间今天起 90 天内的行程")
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE IF NOT EXISTS transit_usage(day TEXT, account INTEGER, n INTEGER, PRIMARY KEY(day,account))")
            day = now.date().isoformat()
            db.execute("DELETE FROM transit_usage WHERE day<>?", (day,))
            for account, limit in [(0, 1000), (user.id, 120)]:
                db.execute("""INSERT INTO transit_usage VALUES(?,?,1)
                    ON CONFLICT(day,account) DO UPDATE SET n=n+1""", (day, account))
                if db.execute("SELECT n FROM transit_usage WHERE day=? AND account=?", (day, account)).fetchone()[0] > limit:
                    raise HTTPException(429, "今日交通查询额度已用完")
        via = ":".join(f"{lat:.6f},{lng:.6f},wgs84,1500" for lat, lng in (query.origin, query.destination))
        params = dict(key=key, viaList=via, gcs="wgs84", date=depart.strftime("%Y%m%d"),
                      time=depart.strftime("%H%M"), searchType="departure", sort=query.sort, answerCount=5)
        try:
            with httpx.Client(timeout=8) as client:
                r = client.get(URL, params=params)
                if r.status_code in (401,403,429):
                    raise HTTPException(503, "公共交通授权或配额不可用")
                r.raise_for_status()
                payload = r.json()["ResultSet"]
            if payload.get("Error"):
                raise HTTPException(502, "交通服务未返回有效路线")
            routes = []
            for course in many(payload.get("Course")):
                result = parse_course(course, depart)
                if result:
                    routes.append(result)
            return {"routes":routes}
        except (httpx.HTTPError, KeyError, ValueError, TypeError, AttributeError):
            raise HTTPException(502, "日本交通服务暂时不可用") from None
