"""National shard integrity, selective loading and regional routing."""
import gzip
import hashlib
import json
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.atlas_hybrid import NODE, SHARDS, get_pack, local_zones, register_hybrid


def test_nationwide_shards():
    zones = get_pack("japan").meta["zones"]
    assert set(zones)=={f"jp{i:02}" for i in range(1,48)}
    for key, meta in zones.items():
        blob=(SHARDS / f"{key}.json.gz").read_bytes()
        assert len(blob)==meta["size"]
        raw=gzip.decompress(blob)
        assert hashlib.sha256(raw).hexdigest()[:20]==meta["version"]
        data=json.loads(raw)
        assert len(data["edges"])==meta["links"]>0
        assert len(data["stops"])==meta["stops"]>0
        assert all(0<=r<len(data["routes"]) and 0<=min(a,b)<=max(a,b)<meta["stops"]
                   for r,a,b,_ in data["edges"])
    assert local_zones(zones, [(43.0686,141.3508)])==["jp01"]
    assert local_zones(zones, [(26.2065,127.646)])==["jp47"]


@pytest.mark.skipif(not NODE,reason="Node required for server fallback")
def test_national_api():
    app=FastAPI()
    register_hybrid(app)
    client=TestClient(app,headers={"X-Atlas":"1"})
    base="/v1/pilgrimage/bus/"
    meta=get_pack("japan").meta
    assert client.get(base+"jp47/old").status_code==409
    assert client.get(base+"jp47/"+meta["zones"]["jp47"]["version"]).json()["id"]=="japanbus"
    url=base+"japan/"+meta["version"]
    for a,b,name in [
        ([35.681,139.767],[34.733,135.5],"のぞみ"),
        ([35.681,139.767],[41.905,140.648],"はやぶさ"),
        ([35.681,139.767],[36.578,136.648],"かがやき"),
        ([33.590,130.420],[33.590,130.448],"空港線"),
        ([34.702,135.495],[34.985,135.758],"新快速"),
    ]:
        query=dict(origin=a,destination=b,estimates=True,walkLimit=25,
                   departure="2026-12-28T08:30:00+09:00",sort="time")
        result=client.post(url,json=query)
        assert result.status_code==200,result.text[:160]
        route=result.json()["routes"][0]
        assert route["estimated"] and route["cost"] is None
        assert any(name in s["name"] for s in route["steps"])
    assert client.post(url,json=dict(query,estimates=False)).json()=={"routes":[]}

@pytest.mark.skipif(not NODE, reason="Node required for server fallback")
def test_diagnostic_opt_in_and_legacy_empty_result():
    app = FastAPI()
    register_hybrid(app)
    client = TestClient(app, headers={"X-Atlas":"1"})
    url = "/v1/pilgrimage/bus/japan/" + get_pack("japan").meta["version"]
    query = dict(origin=[35.2137,135.381555], destination=[35.715398,139.60782],
                 departure="2026-12-30T09:05:00+09:00", sort="time", estimates=True)
    assert client.post(url, json=query).json() == {"routes":[]}
    result = client.post(url, json=dict(query,diagnose=True)).json()
    assert not result["routes"]
    assert result["diagnostic"]["origin"]["nearest"]["meters"] > 1600
    assert result["diagnostic"]["destination"]["nearest"]["minutes"] < 5

def test_verified_access_schema():
    from pydantic import ValidationError
    from src.atlas_transit import Journey

    stop = dict(geo=[35.68,139.76], minutes=60)
    query = dict(origin=[35.65,139.76], destination=[35.8,139.75], sort="time",
                 departure="2026-12-30T09:00:00+09:00", singleWalkLimit=60)
    journey = Journey(**query, entryStops=[stop]*4, exitStops=[stop])
    assert journey.walkLimit == 120
    assert journey.exitStops[0].minutes == 60
    for bad in [[stop]*5, [dict(stop, minutes=61)], [dict(stop, minutes=0)]]:
        with pytest.raises(ValidationError):
            Journey(**query, entryStops=bad)
