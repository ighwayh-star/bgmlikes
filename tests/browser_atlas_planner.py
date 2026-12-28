"""Isolated planning checks with mock road and timetable responses, no billable calls."""
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright


def check(browser):
    p = browser.new_page(viewport={"width": 1360, "height": 850})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(30000)
    p.route("**/pilgrimage/map-config", lambda r:r.fulfill(json={"key":"mock","mapId":"mock"}))
    p.route("https://maps.googleapis.com/maps/api/js?*",lambda r:r.fulfill(
        path=Path(__file__).with_name("atlas_google_stub.js"),content_type="text/javascript"))
    p.route("**/pilgrimage/me",lambda r:r.fulfill(json=dict(uid=-1,accountId=1,username="test",prefs={})))
    p.route("**/pilgrimage/personal*",lambda r:r.fulfill(json=dict(owner=-1,revision=0,updated=0,subscribed=None)))
    trips = []

    def service(r):
        if r.request.method=="GET":
            return r.fulfill(json={"available":True})
        trips.append(r.request.post_data_json)
        r.fulfill(json={"routes":[dict(mode="transit",changes=0,cost=180,minutes=7,walk=2,path=[],
            steps=[dict(start="",end="",mode="train",name="小田急線",origin="A",destination="B")])]})

    p.route("**/pilgrimage/transit",service)
    p.goto(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8793/atlas",wait_until="domcontentloaded")
    p.wait_for_function("ready")
    ids=p.evaluate("""()=>{
        google.maps.importLibrary=async()=>({Route:{computeRoutes:async({origin,destination})=>({
            routes:[{durationMillis:900000,distanceMeters:1100,path:[origin,destination]}]})}});
        const pts=all.filter(p=>p.w.id===328609 && Math.abs(p.geo[0]-35.661)<.004 && Math.abs(p.geo[1]-139.667)<.005);
        const groups=planner.group(pts,55);
        const ids=[0,3,1].map(i=>groups[i].items[0].key);
        addPlan({name:"下北泽",ids});return ids
    }""")
    p.click("[data-a=optimize]")
    p.wait_for_function('document.querySelector("#plannerDialog [name=transit]").checked')
    p.click("#plannerDialog .rp-go")
    p.wait_for_selector("#rpResults")
    assert trips and "小田急線" in p.locator("#rpResults").inner_text()
    assert p.evaluate("map.itinerary.cost")==360
    p.click("[data-preset='2']")
    assert p.evaluate("map.itinerary.cost")==0
    assert p.evaluate("trip().ids")==ids
    p.click("[data-apply]")
    assert sorted(p.evaluate("trip().ids"))==sorted(ids)
    p.click("[data-a=undoPlan]")
    assert p.evaluate("trip().ids")==ids and not p.evaluate("map.itinerary")
    p.set_viewport_size({"width":390,"height":844})
    p.click("[data-a=optimize]")
    assert p.locator("#plannerDialog").evaluate("e=>e.scrollWidth<=e.clientWidth")
    p.select_option("select[name=to]","return")
    p.click("#plannerDialog .rp-go")
    p.wait_for_selector("#rpResults")
    assert p.evaluate("map.itinerary.legs.length")==4
    assert p.locator("#list").evaluate("e=>e.clientHeight>120 && e.scrollWidth<=e.clientWidth")
    p.click("[data-dismiss]")
    assert not p.evaluate("map.itinerary")
    assert not errors, errors
    print("Mixed modes, preview, apply, undo, mobile and round trip passed")
    p.close()


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome")
        check(browser)
        browser.close()
