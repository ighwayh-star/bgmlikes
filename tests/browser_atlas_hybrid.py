"""Mixed routing on real local Tachikawa data, without external routing calls."""
import sys
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright


def check(browser, site):
    p=browser.new_page(viewport={"width":1360,"height":850})
    errors,requests=[],[]
    p.on("pageerror",lambda exc:errors.append(str(exc)))
    p.on("request",lambda r:requests.append(r.method) if "/pilgrimage/bus/" in r.url else None)
    p.set_default_timeout(40000)
    p.clock.set_fixed_time(datetime(2026,12,27,0,0,tzinfo=timezone.utc))
    p.goto(site,wait_until="domcontentloaded")
    p.wait_for_function("ready")
    p.evaluate("""()=>addPlan({name:"立川 · 取景地巡礼",ids:["25444/51i51o9w4","604826/f05uc2j"]})""")

    def run(engine):
        requests.clear()
        p.click("[data-a=optimize]")
        p.click(".rp-advanced summary")
        p.fill("#plannerDialog [name=date]","2026-12-28")
        p.fill("#plannerDialog [name=begin]","08:33")
        p.wait_for_selector("#rpEngine",state="visible")
        p.select_option("#rpCompute select",engine)
        p.locator("#plannerDialog [name=online]").uncheck()
        p.locator("#plannerDialog .rp-go").click()
        p.wait_for_selector("#rpResults")
        p.click("[data-preset='1']")
        result=p.evaluate("map.itinerary.legs[0].route")
        assert result["source"]=="tachikawa" and result["cost"]==180 and result["minutes"]==14, result
        assert "08:40" not in p.inner_text("#rpResults")
        assert p.locator(".rp-number").text_content()=="14分钟"
        assert "全程约 24 分钟" in p.inner_text(".rp-stay")
        p.click(".rp-notes summary")
        print(engine,requests,p.locator(".rp-warning").inner_text(),flush=True)
        return result

    local=run("auto")
    assert requests==["GET"]
    if "--snapshot" in sys.argv:
        p.wait_for_timeout(1700)
        p.screenshot(path="data/jp-deploy/hybrid.png")
    p.click("[data-preset='2']")
    assert p.evaluate("map.itinerary.cost")==0
    assert run("local")==local and not requests
    assert run("server")==local and requests==["POST"]
    p.evaluate("()=>{window.Worker=class {constructor(){throw Error('unavailable')}}}")
    assert run("auto")==local and requests==["POST"]
    assert "服务器" in p.inner_text(".rp-warning")
    p.goto(site+"?demo=tama", wait_until="domcontentloaded")
    p.wait_for_selector("#rpResults")
    route = p.evaluate("map.itinerary.legs[0].route")
    assert route["feedsUsed"] == ["tachikawa", "aoyagikko", "kunikko"]
    assert (route["changes"], route["minutes"], route["cost"]) == (2, 74, 610)
    assert [s["fare"] for s in route["steps"] if s["mode"]=="bus"] == [180, 200, 230]
    assert "换乘 2 次" in p.inner_text("#rpResults")
    root = site.split("/atlas")[0]+"/v1/pilgrimage/bus"
    meta = next(r for r in p.request.get(root).json()["regions"] if r["id"]=="tama")
    response = p.request.post(root+"/tama/"+meta["version"], headers={"X-Atlas":"1"}, data={
        "origin":[35.683103,139.412496], "destination":[35.699434,139.447554],
        "departure":"2026-12-28T13:30:00+09:00","sort":"time"})
    assert route in response.json()["routes"]
    print("Tama browser/server match",route["minutes"],route["cost"])
    meta = next(r for r in p.request.get(root).json()["regions"] if r["id"]=="tokyo")
    for demo, origin, destination, minutes, cost in (
        ("subway", [35.688371,139.698664], [35.646588,139.74659], 33, 272),
        ("tram", [35.733354,139.799008], [35.711819,139.719004], 78, 388),
    ):
        p.goto(site+"?demo="+demo, wait_until="domcontentloaded")
        p.wait_for_selector("#rpResults")
        result = p.evaluate("map.itinerary.legs[0].route")
        print(demo,result["minutes"],result["cost"],p.inner_text("#rpResults")[:125],flush=True)
        assert (result["minutes"],result["cost"]) == (minutes,cost)
        p.click(".rp-notes summary")
        assert "本机" in p.inner_text(".rp-warning")
        response = p.request.post(root+"/tokyo/"+meta["version"], headers={"X-Atlas":"1"}, data={
            "origin":origin, "destination":destination,
            "departure":"2026-12-28T08:30:00+09:00","sort":"time"})
        assert response.ok, response.text()[:100]
        assert result in response.json()["routes"]
        if "--snapshot" in sys.argv:
            p.wait_for_timeout(1600)
            p.screenshot(path="data/jp-deploy/"+demo+".png")
        if demo=="subway":
            p.click("[data-preset='2']")
            assert p.evaluate("map.itinerary.cost")==220
    assert not errors,errors
    p.close()


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader"])
        check(browser,sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8793/atlas/japan")
        browser.close()
