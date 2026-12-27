from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from src.pilgrimage import BangumiAPI, Landmarks, register_map


@pytest.fixture
def client(tmp_path):
    app = FastAPI()

    def session(req):
        uid = req.cookies.get("test_uid")
        return SimpleNamespace(user_id=int(uid), username="u"+uid) if uid else None

    register_map(app, tmp_path / "map.db", session, {4})
    return TestClient(app, base_url="http://testserver/v1/pilgrimage/")


def test_private_overrides(client):
    body = {"action": "exclude", "visible": False}
    assert client.put("preferences/12", json=body).status_code == 401
    register(client,"alpha")
    assert client.put("preferences/12", json=body).is_success
    assert client.get("me").json()["prefs"] == {"12": body}
    client.cookies.clear()
    register(client,"beta")
    assert client.get("me").json()["prefs"] == {}


def test_types(client, monkeypatch):
    entries = [SimpleNamespace(subject_id=i, state=s) for i, s in
               enumerate(["想看", "看过", "在看", "搁置", "看过"])]
    monkeypatch.setattr(BangumiAPI, "fetch_collections", lambda *a, **kw: entries)
    for kind in (1, 2, 4, 6):
        response = client.get(f"collections?username=demo&kind={kind}")
        assert response.json() == ([1, 2] if kind == 2 else [1])
    assert client.get("collections?username=demo&kind=3").status_code == 400


def test_shared_cache(tmp_path, monkeypatch):
    cache = Landmarks(tmp_path / "db")
    calls = []

    def fetch(sid, route):
        calls.append(sid)
        if sid == 1:
            return None
        if sid == 2:
            raise httpx.ConnectError("offline")
        return {"title": "test"} if route == "lite" else [{"geo": [34, 135]}]

    monkeypatch.setattr(cache, "fetch", fetch)
    for _ in range(2):
        assert cache.lookup(1) is None
        with pytest.raises(HTTPException) as exc:
            cache.lookup(2)
        assert exc.value.status_code == 503
        assert cache.lookup(3)["points"][0]["geo"] == [34, 135]
    assert calls == [1, 2, 3, 3, 2]

def test_snapshot_import_and_merge(tmp_path, monkeypatch):
    import json
    import sqlite3
    from scripts.import_pilgrimage import import_snapshot

    db = tmp_path / "test.db"
    source = tmp_path / "input.json"
    work = {"id": 12, "title": "Test", "points": [
        {"id": "a", "geo": [35, 135], "image": "/images/points/12/a.jpg"},
        {"id": "b", "geo": [36, 135]}]}
    source.write_text(json.dumps({"data": {"modified": 1, "bangumis": [work]}}))
    cache = Landmarks(db)
    monkeypatch.setattr(cache, "fetch", lambda *a: pytest.fail("unexpected network"))
    assert import_snapshot(source, db) == (1, 2)
    assert cache.lookup(12)["points"][0]["image"] == "https://image.anitabi.cn/points/12/a.jpg?plan=h160"
    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO works VALUES(12,0,?)",
                     (json.dumps({"points": [{"id": "b", "geo": [36, 135]}, {"id": "c", "geo": [34, 135]}]}),))
    assert [p["id"] for p in cache.lookup(12)["points"]] == ["a", "b", "c"]
    source.write_text(json.dumps({"data": {"modified": 2, "bangumis": [work, work]}}))
    with pytest.raises(sqlite3.IntegrityError):
        import_snapshot(source, db)
    assert len(cache.local([12])[12]["points"]) == 3


def test_uid_and_collection_details(client, monkeypatch):
    def resolve(self, method, path, **kwargs):
        assert method == "GET" and path == "/user/123"
        return {"id":123, "username":"demo"}
    monkeypatch.setattr(BangumiAPI, "_request", resolve)
    assert client.get("profile?username=123").json() == {"uid":123, "username":"demo"}
    entries = [SimpleNamespace(subject_id=9, state="在看"), SimpleNamespace(subject_id=12, state="看过")]
    monkeypatch.setattr(BangumiAPI, "fetch_collections", lambda *a, **kw: entries)
    assert client.get("collections?username=demo&kind=4&details=true").json() == [
        {"subject_id":12, "state":"看过", "subject_type":4}]
    register(client,"alpha")
    assert client.put("preferences/12",json={"owner":8,"action":"exclude","visible":False}).status_code==409
    assert not client.get("me").json()["prefs"]



def test_google_browser_config(client, monkeypatch):
    monkeypatch.setenv("ATLAS_USE_GOOGLE_API_KEY", "0")
    monkeypatch.setenv("GOOGLE_API_KEY", "test-vault-key")
    monkeypatch.setenv("GOOGLE_MAPS_BROWSER_KEY", "")
    monkeypatch.setenv("GOOGLE_MAPS_MAP_ID", "")
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "server-only")
    monkeypatch.setenv("GOOGLE_MAPS_MINIMAL_MAP_ID", "quiet")
    monkeypatch.setenv("GOOGLE_MAPS_DETAILED_MAP_ID", "street")
    assert client.get("map-config").json() == {
        "key": "", "mapId": "", "minimalMapId": "quiet", "detailedMapId": "street"}
    monkeypatch.setenv("ATLAS_USE_GOOGLE_API_KEY", "1")
    assert client.get("map-config").json()["key"] == "test-vault-key"
    monkeypatch.setenv("GOOGLE_MAPS_BROWSER_KEY", "public-browser-key")
    monkeypatch.setenv("GOOGLE_MAPS_MAP_ID", "vector-id")
    response = client.get("map-config")
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "key": "public-browser-key", "mapId": "vector-id",
        "minimalMapId": "quiet", "detailedMapId": "street"}

def register(client, username, **params):
    result = client.post("account/register",json=dict(username=username,password="test only 123456",**params),
                         headers={"X-Atlas":"1"})
    assert result.status_code == 200, result.text
    return result.json()["recovery"]


def test_password_length(client):
    def submit(action, password, code=None):
        return client.post("account/"+action, headers={"X-Atlas":"1"},
                           json=dict(username="length", password=password, code=code))

    for action in ("register", "login", "recover"):
        assert submit(action, "12345").status_code == 400
        assert submit(action, "a"*129).status_code == 400
    code = submit("register", "abc123").json()["recovery"]
    assert submit("login", "abc123").is_success
    assert submit("recover", "xyz789", code).is_success
    assert submit("login", "xyz789").is_success


def test_accounts(client, monkeypatch):
    h = {"X-Atlas":"1"}
    creds = dict(username="alpha",password="test only 123456")
    assert client.post("account/register",json=creds).status_code == 403
    assert client.post("account/register",json=dict(creds,claim=7),headers=h).status_code == 409
    code = register(client,"alpha")
    uid = client.get("me").json()["uid"]
    assert uid < 0
    assert client.post("account/logout",json={},headers=h).is_success
    assert client.get("personal").status_code == 401
    assert client.post("account/login",json=creds,headers=h).is_success
    old = client.cookies.get("atlas_session")
    reset = dict(creds,password="second long password",code=code)
    assert client.post("account/recover",json=reset,headers=h).is_success
    assert client.post("account/recover",json=reset,headers=h).status_code == 401
    client.cookies.clear()
    client.cookies.set("atlas_session",old)
    assert not client.get("me").json()
    client.cookies.clear()
    assert client.post("account/login",json=creds,headers=h).status_code == 401
    assert client.post("account/login",json=reset,headers=h).is_success
    monkeypatch.setattr(BangumiAPI,"_request",lambda *a,**kw:dict(id=45,username="other"))
    monkeypatch.setattr(BangumiAPI,"fetch_collections",lambda *a,**kw:[SimpleNamespace(subject_id=5,state="在看")])
    result = client.put(f"import?owner={uid}&username=other")
    assert result.is_success,result.text
    assert result.json()["collections"]["2"][0]["subject_id"]==5
    assert client.get("me").json()["source"]=="other"
    assert client.get("personal").json()["owner"]==uid


def test_claim(client,tmp_path):
    import sqlite3
    with sqlite3.connect(tmp_path/"map.personal.db") as db:
        db.execute("INSERT INTO subscriptions(uid,bgm,source) VALUES(7,7,'old')")
    client.cookies.set("test_uid","7")
    assert client.get("me").json()=={"legacy":{"uid":7,"username":"u7"}}
    assert client.get("personal").status_code==401
    register(client,"independent",claim=7)
    assert client.get("me").json()["uid"]==7
    client.cookies.clear()
    client.cookies.set("test_uid","7")
    assert client.get("me").json()=={}

def test_batch_preferences(client):
    pref = {"action":"include", "visible":True}
    changes = {"12":pref,"45":{"action":"auto","visible":False}}
    body = {"owner":0,"changes":changes}
    assert client.put("preferences/batch", json=body).status_code == 401
    register(client,"batchuser")
    assert client.put("preferences/batch", json=body).status_code == 409
    body["owner"]=client.get("me").json()["uid"]
    assert client.put("preferences/batch", json=body).is_success
    assert client.get("me").json()["prefs"] == changes
    body["changes"]={"12":dict(pref,visible=False),"0":pref}
    assert client.put("preferences/batch", json=body).status_code == 400
    assert client.get("me").json()["prefs"] == changes

def test_japan_assets_and_range(client, tmp_path, monkeypatch):
    assert client.get("http://testserver/atlas/japan").status_code == 200
    assert client.get("http://testserver/atlas-japan/atlas-japan.js").status_code == 200
    monkeypatch.setattr("src.pilgrimage.WEB", tmp_path / "web")
    directory = tmp_path / "data/tokyo/japan"
    directory.mkdir(parents=True)
    (directory / "japan.pmtiles").write_bytes(b"PMTiles-test")
    (directory / "private.db").write_bytes(b"private")
    result = client.get("http://testserver/atlas-japan/japan.pmtiles", headers={"Range": "bytes=0-6"})
    assert result.status_code == 206 and result.content == b"PMTiles"
    assert result.headers["content-range"] == "bytes 0-6/12"
    assert client.get("http://testserver/atlas-japan/private.db").status_code == 404
