from datetime import datetime, timedelta

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.atlas_transit import JST, parse_course
from src.pilgrimage import register_map


def sample(departure):
    def at(minutes):
        return {"Datetime": {"text": (departure + timedelta(minutes=minutes)).isoformat()}}
    return {
        "Price": [{"kind":"FareSummary", "Oneway":"180"}, {"kind":"ChargeSummary", "Oneway":"100"}],
        "Route":{
            "timeWalk":"3", "timeOnBoard":"9", "timeOther":"2", "transferCount":"1",
            "Line":[{"Type":"train", "Name":"小田急線", "DepartureState":at(4), "ArrivalState":at(10)},
                    {"Type":{"text":"bus","detail":"local"}, "Name":"バス", "DepartureState":at(15),
                     "ArrivalState":at(18)}],
            "Point":[{"Station":{"Name":name},"GeoPoint":{"gcs":"wgs84","lati_d":"35.65","longi_d":str(lng)}}
                     for name,lng in [("A",139.6),("B",139.7),("C",139.8)]]
        }
    }


def test_course_wait_and_unknown_fare():
    departure = datetime.now(JST).replace(second=0,microsecond=0)
    course = sample(departure)
    route = parse_course(course, departure)
    assert route["minutes"] == 18 and route["walk"] == 3
    assert route["cost"] == 280 and route["changes"] == 1
    assert route["steps"][1]["mode"] == "bus"
    assert route["steps"][1]["origin"] == "B" and route["path"][2] == [35.65,139.8]
    course.pop("Price")
    course["Route"]["Line"] = course["Route"]["Line"][0]
    assert parse_course(course, departure)["cost"] is None
    course["Route"]["Line"]["Type"] = "plane"
    assert parse_course(course, departure) is None


def test_transit_service(tmp_path, monkeypatch):
    app = FastAPI()
    register_map(app,tmp_path/"route.db",lambda _:None,set())
    c = TestClient(app, base_url="http://testserver/v1/pilgrimage/")
    departure = datetime.now(JST).replace(second=0,microsecond=0)
    data = dict(origin=[35.65,139.6],destination=[35.65,139.8],departure=departure.isoformat(),sort="price")
    h = {"X-Atlas":"1"}
    monkeypatch.setenv("EKISPERT_API_KEY","")
    assert not c.get("transit").json()["available"]
    assert c.post("transit",json=data,headers=h).status_code == 401
    c.post("account/register",json=dict(username="tourist", password="123456"),headers=h).raise_for_status()
    assert c.post("transit",json=data,headers=h).status_code == 503
    monkeypatch.setenv("EKISPERT_API_KEY","test-provider-token")
    assert c.get("transit").json() == {"available":True}
    assert c.post("transit",json=data).status_code == 403
    assert c.post("transit",json=dict(data,sort="bad"),headers=h).status_code == 422

    def query(self, url, params):
        assert params["time"] == departure.strftime("%H%M")
        assert params["sort"] == "price" and params["viaList"].count("wgs84")==2
        return httpx.Response(200,request=httpx.Request("GET",url),
                              json={"ResultSet":{"Course":sample(departure)}})
    monkeypatch.setattr(httpx.Client,"get",query)
    resp=c.post("transit",json=data,headers=h)
    assert resp.json()["routes"][0]["cost"] == 280
    assert "test-provider-token" not in resp.text
    assert resp.headers["cache-control"]=="private, no-store"
