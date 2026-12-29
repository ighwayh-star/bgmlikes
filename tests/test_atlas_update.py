import json
import sqlite3
from contextlib import closing

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from scripts.update_anitabi import apply_update, download
from src.pilgrimage import register_map


def snapshot(version, ids):
    return {"modified": version, "bangumis": [
        {"id": 123, "title": "Example",
         "points": [dict(id=str(i), geo=[35, 135], name=str(version)) for i in ids]}]}


def test_revision_and_history(tmp_path):
    path = tmp_path / "atlas.db"
    app = FastAPI()
    register_map(app, path, lambda req: None, set())
    client = TestClient(app, base_url="http://testserver/v1/pilgrimage/")
    apply_update(path, snapshot(1, range(10)))
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("INSERT INTO prefs VALUES(1,123,'exclude',0)")
        db.execute("INSERT INTO works VALUES(123,0,?)",
                   (json.dumps(snapshot(1, range(10))["bangumis"][0]),))
    assert client.get("atlas?full=true").json()["modified"] == 1
    preview = client.get("atlas?overview=true")
    assert preview.json() == [["123/0", 35, 135, None, "1", 0]]
    validator = {"If-None-Match": preview.headers["etag"]}
    assert client.get("atlas?overview=true", headers=validator).status_code == 304
    compact = "atlas?full=true&compact=true"
    first = client.get(compact, headers={"Accept-Encoding":"br"})
    assert first.headers["Content-Encoding"] == "br"
    assert first.json()["modified"] == 1
    conditional = {"If-None-Match":first.headers["etag"]}
    again = client.get(compact, headers=conditional)
    assert again.status_code == 304 and not again.content
    for encoding in ("gzip","identity"):
        fallback = client.get(compact, headers={"Accept-Encoding":encoding})
        assert fallback.json() == first.json()
    result = apply_update(path, snapshot(2, range(1, 11)))
    assert result["archived"] == 1
    with closing(sqlite3.connect(result["backup"])) as backup:
        assert backup.execute("SELECT version FROM snapshot").fetchone() == (1,)
    data = client.get("atlas?full=true").json()
    changed = client.get(compact, headers=conditional)
    assert changed.status_code == 200 and changed.headers["etag"] != first.headers["etag"]
    assert changed.json()["history"][0]["points"][0]["id"] == "0"
    assert data["modified"] == 2
    refreshed = client.get("atlas?overview=true", headers=validator)
    assert refreshed.json() == [["123/1", 35, 135, None, "2", 0]]
    assert [p["id"] for p in data["history"][0]["points"]] == ["0"]
    assert data["works"] == client.get("atlas").json()
    assert all(p["name"] == "2" for p in data["works"][0]["points"])
    assert apply_update(path, snapshot(1, range(10))) is None
    with pytest.raises(ValueError):
        apply_update(path, snapshot(3, range(1)))
    with closing(sqlite3.connect(path)) as db, db:
        assert db.execute("SELECT action FROM prefs").fetchone() == ("exclude",)
        db.execute("CREATE TRIGGER fail BEFORE INSERT ON snapshot BEGIN SELECT RAISE(ABORT,'test'); END")
        with pytest.raises(sqlite3.IntegrityError):
            apply_update(path, snapshot(3, range(10)))
        assert client.get("atlas?full=true").json() == data
        db.execute("DROP TRIGGER fail")
    apply_update(path, snapshot(3, range(11)))
    assert not client.get("atlas?full=true").json()["history"]


def test_packed_atlas_and_work_notes(tmp_path):
    path = tmp_path / "atlas.db"
    app = FastAPI()
    register_map(app, path, lambda req: None, {456})
    client = TestClient(app, base_url="http://testserver/v1/pilgrimage/")
    data = snapshot(1, range(3))
    points = data["bangumis"][0]["points"]
    points[0].update(mark="地点说明", image="https://image.anitabi.cn/points/123/0_123.jpg?plan=h160",
                     originURL="https://www.anitabi.cn/map?bangumiId=123&pid=0")
    points[1].update(image="https://image.anitabi.cn/user/0/bangumi/123/points/1-44.jpg?plan=h160")
    points[2].update(image="https://example.org/a.png", originURL="https://example.org")
    apply_update(path, data)
    route = "atlas?full=true&compact=true"
    original = client.get(route)
    packed = client.get(route + "&packed=true")
    assert original.json()["works"][0]["points"][0]["mark"] == "地点说明"
    assert packed.headers["etag"] != original.headers["etag"]
    assert packed.json()["format"] == 1
    rows = packed.json()["works"][0]["points"]
    assert rows[0][6] == [0, "_123"] and rows[0][11:] == [True]
    assert rows[1][6] == [1, "-44"]
    assert rows[2][6] == points[2]["image"] and rows[2][12] == points[2]["originURL"]
    assert client.get("atlas/notes/123").json() == {"0": "地点说明"}
    assert client.get("atlas/notes/456").status_code == 404


def test_same_index_skips_chunks():
    def fetch(req):
        assert req.url.path == "/d/g.json"
        return httpx.Response(200, json=[[], 250, 5])
    with httpx.Client(base_url="https://www.anitabi.cn/d/", transport=httpx.MockTransport(fetch)) as client:
        assert download(client, 5) is None
