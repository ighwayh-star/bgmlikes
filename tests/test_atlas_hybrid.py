import json
from pathlib import Path
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.atlas_hybrid import register_hybrid


def test_pack_and_fallback():
    app=FastAPI()
    register_hybrid(app)
    c=TestClient(app)
    catalog=c.get("/v1/pilgrimage/bus").json()
    meta=catalog["regions"][0]
    url="/v1/pilgrimage/bus/"+meta["id"]+"/"+meta["version"]
    pack=c.get(url)
    assert pack.json()["feeds"][0]["publisher"]=="立川市"
    assert pack.headers["content-encoding"]=="gzip"
    assert "immutable" in pack.headers["cache-control"]
    assert c.get(url+"old").status_code==409
    assert c.get("/v1/pilgrimage/bus/other/1").status_code==404
    if not catalog["server"]:
        pytest.skip("Install Node.js to test server routing")
    query=dict(origin=[35.697236,139.413395],destination=[35.685679,139.416871],
               departure="2026-12-28T08:38:00+09:00",sort="time")
    assert c.post(url,json=query).status_code==403
    c.headers.update({"X-Atlas":"1"})
    assert c.post(url,json=dict(query,departure="2026-12-28T08:38:00")).status_code==400
    assert c.post(url,json=dict(query,departure="2028-12-28T08:38:00Z")).status_code==400
    assert c.post(url,json=dict(query,origin=[34,135])).json()=={"routes":[]}
    result=c.post(url,json=query)
    assert "no-store" in result.headers["cache-control"]
    bus=result.json()["routes"][0]
    assert (bus["cost"],bus["minutes"],bus["walk"])==(180,14,5)
    assert bus["steps"][1]["start"]=="2026-12-28T08:40:00+09:00"
    from src.atlas_hybrid import WORKERS
    worker = next(w for w in WORKERS if w.key and w.key[0] == meta["id"])
    process = worker.proc
    utc=c.post(url,json=dict(query,departure="2026-12-27T23:38:00Z"))
    assert worker.proc is process and process.poll() is None
    assert utc.json()==result.json()


def test_calendar_and_exception_days():
    data=json.loads((Path(__file__).resolve().parents[1]/"web/tachikawa.gtfs.json").read_bytes())
    from datetime import date
    def count(iso):
        mask=data["days"][(date.fromisoformat(iso)-date.fromisoformat(data["start"])).days]
        return sum(bool(service & mask) for service,*_ in data["trips"])
    dates=("2026-12-27","2026-12-28","2026-12-30","2026-12-31","2027-01-01")
    assert [count(d) for d in dates]==[33,81,32,27,27]
