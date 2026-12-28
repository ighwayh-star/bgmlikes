from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.atlas_personal import register_personal
from scripts.sync_atlas import sync


def test_journal_and_collection_sync(tmp_path):
    app = FastAPI()
    path = tmp_path / "personal.db"
    def session(req):
        uid = req.cookies.get("uid")
        return SimpleNamespace(user_id=int(uid)) if uid else None
    register_personal(app, path, session, {4})
    c = TestClient(app, base_url="http://testserver/v1/pilgrimage/")
    k = "123/xyz-1"
    data = dict(heart=[k], check=[k], plans=[dict(name="Tokyo", ids=[k])],
                visits={k: dict(date="2026-12-24", note="test")})
    body = dict(owner=1, revision=0, data=data)
    assert c.get("personal").status_code == c.put("personal", json=body).status_code == 401
    c.cookies.set("uid","1")
    assert c.put("personal", json=body).json()["revision"] == 1
    assert c.put("personal", json=body).status_code == 409
    assert c.get("personal").json()["data"] == data
    assert "data" not in c.get("personal?since=1").json()
    assert c.get("personal").headers["cache-control"] == "private, no-store"
    assert c.put("personal",json=dict(body, data=dict(data, heart=["bad"]))).status_code == 422
    schedule = dict(date="2026-12-28", days=[dict(ids=[k], hotel=dict(name="新宿", geo=[35.7,139.7]))])
    data["plans"][0]["schedule"] = schedule
    assert c.put("personal", json=dict(body,revision=1)).is_success
    assert c.get("personal").json()["data"] == data
    schedule["days"][0]["hotel"]["geo"][0] = 100
    assert c.put("personal", json=dict(body,revision=2)).status_code == 422
    schedule["days"][0]["hotel"]["geo"][0] = 35.7
    import sqlite3
    with sqlite3.connect(path) as db:
        db.execute("INSERT INTO subscriptions(uid,bgm) VALUES(1,1)")
    assert c.put("subscription?owner=1&enabled=true").is_success
    class API:
        def _request(self,*args,**kwargs):
            return dict(id=1,username="demo")
        def fetch_collections(self,*args,**kwargs):
            return [SimpleNamespace(subject_id=i,state="在看") for i in (3,4)]
    assert sync(path, API()) == 0
    assert c.get("personal").json()["collections"] == {"2":[{"subject_id":3,"state":"在看"}],"1":[],"4":[],"6":[]}
    c.cookies.set("uid","2")
    assert "data" not in c.get("personal").json()
    assert "collections" not in c.get("personal").json()
    assert c.put("personal", json=body).status_code == 409
    assert c.put("subscription?owner=1&enabled=false").status_code == 409
    c.cookies.set("uid","1")
    assert c.put("subscription?owner=1&enabled=false").is_success
    assert not c.get("personal").json()["subscribed"]
