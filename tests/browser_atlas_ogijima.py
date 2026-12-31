"""Exercise /atlas with the real pedestrian worker and empty or synthetic streets."""
import json
import os
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright


def check(browser, streets, site="http://127.0.0.1:8793"):
    page = browser.new_page(viewport={"width": 1360, "height": 920}, timezone_id="Asia/Tokyo")
    page.clock.set_fixed_time(datetime(2026, 12, 30, tzinfo=timezone.utc))
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(site+"/") else r.abort())
    page.route("**/pilgrimage/map-config", lambda r: r.fulfill(json={"key":"mock", "mapId":"mock"}))
    page.route("https://maps.googleapis.com/maps/api/js?*", lambda r: r.fulfill(
        path=Path(__file__).with_name("atlas_google_stub.js"), content_type="text/javascript"))
    page.route("**/atlas-japan/atlas-walk.js*", lambda r: r.fulfill(
        path=Path(__file__).parents[1]/"web/tokyo/atlas-walk.js", content_type="text/javascript"))
    # A right-angle footway in tile 11/1786/815. No real PMTiles download.
    page.route("**/atlas-japan/pmtiles.js", lambda r: r.fulfill(content_type="text/javascript", body="""
        self.pmtiles={PMTiles:class {
          getHeader(){return {maxZoom:11}}
          getZxy(z,x,y){return x===1786 && y===815 ? {data:1} : null}
        }};
    """))
    layer = """({length:1,feature:()=>({type:2,extent:4096,properties:{kind_detail:"footway"},
        loadGeometry:()=>[[{x:2536,y:854},{x:2689,y:854},{x:2689,y:526}]]})})"""
    page.route("**/atlas-japan/vector-reader.js", lambda r: r.fulfill(content_type="text/javascript",
               body="self.atlasVector={decode:()=>"+(layer if streets else "null")+"};"))
    page.goto(site+"/atlas", wait_until="domcontentloaded")
    page.wait_for_function("ready")
    page.evaluate("""()=>{
        addWorks([{id:900005,title:"男木岛",points:[
            {id:"a",name:"男木港",geo:[34.42199,134.05414]},
            {id:"b",name:"男木島灯台",geo:[34.43362,134.06072]}]}]);
        addPlan({name:"男木岛",ids:["900005/a","900005/b"]});
    }""")
    rows = []
    for limit, reverse in ([(23, False), (25, True)] if streets else
                           [(25, False), (39, True), (40, False), (41, True)]):
        page.click("[data-a=optimize]")
        page.click(".rp-advanced summary")
        page.wait_for_selector("#rpEngine")
        page.select_option("#rpCompute select", "local")
        page.locator("#plannerDialog [name=online]").uncheck()
        page.select_option("#plannerDialog [name=from]", "900005/"+("b" if reverse else "a"))
        page.select_option("#plannerDialog [name=to]", "900005/"+("a" if reverse else "b"))
        if limit != 25:
            page.fill("#plannerDialog [name=limit]", str(limit))
        page.click("#plannerDialog .rp-go")
        page.wait_for_selector("#rpResults")
        row = page.evaluate("""()=>{
            const p=map.itinerary, l=p.legs.find(l=>l.b), r=l.route;
            const stop=s=>[s.label,s.geo,s.items.map(i=>i.key)];
            return {from:stop(l.a),to:stop(l.b),gaps:p.gaps,reason:l.reason,late:p.late,
              mode:r?.mode,source:r?.source,walk:r?.walk,minutes:r?.minutes,meters:r?.meters,
              path:r?.path,street:r?.street,approx:r?.approx,options:l.alternatives?.map(([k])=>k),
              segment:document.querySelector(".rp-segment")?.innerText,
              warning:document.querySelector(".rp-warning")?.textContent};
        }""")
        print(json.dumps(dict(streets=streets, limit=limit, **row), ensure_ascii=False), flush=True)
        rows.append(row)
        page.click("[data-dismiss]")
    page.close()
    assert not errors, errors
    return rows


if __name__ == "__main__":
    with sync_playwright() as pw:
        path = os.environ.get("CHROME_BINARY")
        browser = pw.chromium.launch(executable_path=path) if path else pw.chromium.launch(channel="chrome")
        a, b, c, d = check(browser, False)
        short, matched = check(browser, True)
        browser.close()
    for row in (a, b):
        assert row["gaps"] == 1 and "40 分钟" in row["reason"]
    for row in (c, d):
        assert row["gaps"] == 0 and row["walk"] == row["minutes"] == 40
        assert row["approx"] and not row["path"] and "参考" in row["segment"]
        assert row["options"] == []
        assert "直线估算" not in row["warning"] and "未匹配" in row["warning"]
    assert short["gaps"] == 1 and "40 分钟" not in short["reason"]
    assert matched["street"] and len(matched["path"]) >= 3 and matched["minutes"] == 24
    assert "沿街步行" in matched["segment"] and "参考" not in matched["segment"]
