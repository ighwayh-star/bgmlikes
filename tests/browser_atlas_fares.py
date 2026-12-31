"""Price preset checks through /atlas with synthetic quotes and no external calls."""
import json
import os
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright


def quote(cost, minutes, name, estimated=False):
    return dict(mode="transit", source="japanrail", feedsUsed=["japanrail"], estimated=estimated,
                changes=0, cost=cost, minutes=minutes, walk=1, path=[],
                steps=[dict(mode="train", name=name, origin="A", destination="B", fare=cost)])


def check(browser, site="http://127.0.0.1:8793"):
    page = browser.new_page(viewport={"width": 1360, "height": 920}, timezone_id="Asia/Tokyo")
    page.clock.set_fixed_time(datetime(2026, 12, 30, tzinfo=timezone.utc))
    errors, results = [], {}
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(site+"/") else r.abort())
    page.route("**/pilgrimage/map-config", lambda r: r.fulfill(json={"key":"mock", "mapId":"mock"}))
    page.route("https://maps.googleapis.com/maps/api/js?*", lambda r: r.fulfill(
        path=Path(__file__).with_name("atlas_google_stub.js"), content_type="text/javascript"))
    page.route("**/pilgrimage/bus/japan/*", lambda r: r.fulfill(json={"routes": routes})
               if r.request.method == "POST" else r.continue_())
    page.goto(site+"/atlas", wait_until="domcontentloaded")
    page.wait_for_function("ready")
    page.evaluate("""()=>{
        addWorks([{id:900002,title:"票价测试",points:[
            {id:"a",name:"测试起点",geo:[26.19,127.678]},
            {id:"b",name:"测试终点",geo:[26.39,127.78]}]}]);
        addPlan({name:"票价测试",ids:["900002/a","900002/b"]});
    }""")
    partial = quote(None, 40, "联程")
    partial["steps"] = [dict(partial["steps"][0], continued=True, fare=400),
                        dict(partial["steps"][0], combined=True, fare=1590),
                        dict(partial["steps"][0], name="未知段")]
    partial["changes"] = 2
    for case, routes in {
        "mixed": [quote(None, 10, "未知"), quote(1590, 30, "已知")],
        "free": [quote(None, 10, "未知"), quote(0, 35, "免费")],
        "known": [quote(1590, 30, "已知估算", estimated=True)],
        "unknown": [quote(None, 40, "慢车"), quote(None, 20, "快车")],
        "walking": [quote(260, 20, "合规"), quote(350, 16, "换乘"), dict(quote(10, 35, "超限"), walk=26)],
        "partial": [partial],
    }.items():
        if case == "partial":
            page.set_viewport_size({"width": 390, "height": 844})
        page.click("[data-a=optimize]")
        page.click(".rp-advanced summary")
        page.wait_for_selector("#rpEngine")
        page.select_option("#rpCompute select", "server")
        assert page.input_value("#plannerDialog [name=limit]") == "60"
        if case == "walking":
            page.fill("#plannerDialog [name=limit]", "25")
        # Give each mock tariff a distinct query so the five-minute route
        # cache does not return the preceding fixture's quote.
        page.fill("#plannerDialog [name=begin]", f"09:{len(results):02d}")
        page.locator("#plannerDialog [name=online]").uncheck()
        page.click("#plannerDialog .rp-go")
        page.wait_for_selector("#rpResults")
        page.click("[data-preset='2']")
        result = page.evaluate("""()=>{
            const p=map.itinerary;
            return {cost:p.cost, gaps:p.gaps, minutes:p.legs[0].route?.minutes,
              label:document.querySelector(".rp-cost span").innerText,
              warnings:document.querySelector(".rp-warning").textContent,
              alternatives:document.querySelector(".rp-other")?.textContent};
        }""")
        assert page.locator("#rpResults").evaluate("e=>e.scrollWidth<=e.clientWidth")
        results[case] = result
        print(json.dumps({case:result}, ensure_ascii=False), flush=True)
        page.click("[data-dismiss]")
    # Exercise an actual priced, estimated ferry with the national worker.
    page.unroute("**/pilgrimage/bus/japan/*")
    page.set_viewport_size({"width": 1360, "height": 920})
    page.evaluate("""()=>{
        addWorks([{id:900003,title:"渡轮测试",points:[
            {id:"a",name:"宮浦港",geo:[34.4565,133.9741]},
            {id:"b",name:"高松港",geo:[34.35186,134.04977]}]}]);
        addPlan({name:"渡轮测试",ids:["900003/a","900003/b"]});
    }""")
    def plan_ferry(engine, begin, finish, bike=False, end=None):
        page.click("[data-a=optimize]")
        page.click(".rp-advanced summary")
        page.wait_for_selector("#rpEngine")
        page.select_option("#rpCompute select", engine)
        page.locator("#plannerDialog [name=online]").uncheck()
        page.fill("#plannerDialog [name=begin]", begin)
        page.fill("#plannerDialog [name=finish]", finish)
        if end:
            page.select_option("#plannerDialog [name=to]", end)
        if bike:
            page.fill("#plannerDialog [name=limit]", "40")
            page.check("#plannerDialog [name=islandBike]")
        page.check("#plannerDialog [value=price]")
        page.click("#plannerDialog .rp-go")
        page.wait_for_selector("#rpResults")

    # The final express sailing has no cheaper, later departure.
    plan_ferry("local", "19:30", "21:00")
    ferry = page.evaluate("""()=>{
        const p=map.itinerary;
        return {cost:p.cost, preset:p.preset, source:p.legs[0].route?.source,
          label:document.querySelector(".rp-cost span").innerText,
          warnings:document.querySelector(".rp-warning").textContent};
    }""")
    print(json.dumps({"ferry":ferry}, ensure_ascii=False), flush=True)
    assert ferry["preset"] == "price" and ferry["source"] == "seto"
    assert ferry["cost"] == 1590 and ferry["label"] == "¥1,590"
    assert "仅比较已知票价" not in ferry["warnings"]
    comparisons = []
    for engine, finish in [("local", "10:12"), ("server", "10:12"), ("local", "10:11")]:
        page.click("[data-dismiss]")
        # Five minutes at the origin leaves exactly ten before the express.
        plan_ferry(engine, "08:25", finish)
        pair = {}
        for preset in ("price", "time"):
            if preset == "time":
                page.click("[data-preset='1']")
            pair[preset] = page.evaluate("""()=>{
                const p=map.itinerary, leg=p.legs[0], r=leg.route;
                return {preset:p.preset, gaps:p.gaps, late:p.late, cost:p.cost,
                  source:r?.source, minutes:r?.minutes, sailing:r?.steps[0].sailing,
                  label:document.querySelector(".rp-cost span").innerText,
                  alternatives:document.querySelector(".rp-other")?.textContent,
                  visible:document.querySelector(".rp-timeline").innerText};
            }""")
        print(json.dumps(dict(engine=engine, finish=finish, results=pair), ensure_ascii=False), flush=True)
        comparisons.append(pair)
    assert comparisons[0] == comparisons[1]
    for pair in comparisons:
        fast = pair["time"]
        assert fast["cost"] == 1590 and fast["minutes"] == 40 and fast["sailing"] == "08:40"
        assert pair["price"]["preset"] == "price" and not pair["price"]["late"]
        assert all(r["source"] == "seto" and not r["gaps"] for r in pair.values())
    cheap = comparisons[0]["price"]
    assert cheap["cost"] == 680 and cheap["minutes"] == 97 and cheap["label"] == "¥680"
    assert "09:07" in cheap["visible"] and "¥1,590" in cheap["alternatives"]
    assert "¥680" in comparisons[0]["time"]["alternatives"]
    assert comparisons[2]["price"]["cost"] == 1590
    # The fastest bike option has no fare. The slower ordinary ferry
    # misses the deadline, but the priced express plus walking fits exactly.
    page.click("[data-dismiss]")
    page.evaluate("""()=>{
        addWorks([{id:900004,title:"灯塔测试",points:[
            {id:"c",name:"男木島灯台",geo:[34.43362,134.06072]}]}]);
        addPlan({name:"灯塔测试",ids:["900003/a","900004/c"]});
    }""")
    plan_ferry("local", "06:30", "09:25", bike=True)
    middle = page.evaluate("""()=>{
        const p=map.itinerary;
        return {cost:p.cost, late:p.late, minutes:p.minutes, walk:p.walk,
          label:document.querySelector(".rp-cost span").innerText,
          alternatives:document.querySelector(".rp-other")?.textContent};
    }""")
    print(json.dumps({"lighthouse":middle}, ensure_ascii=False), flush=True)
    assert middle["cost"] == 2100 and middle["label"] == "¥2,100"
    assert middle["minutes"] == 175 and middle["walk"] == 40 and not middle["late"]
    assert "费用未知" in middle["alternatives"] and "¥1,190" in middle["alternatives"]
    # Fixed endpoints force a three-stop trip through the lighthouse.
    def via(name, ids, begin, finish, bike):
        page.click("[data-dismiss]")
        page.evaluate("([name,ids])=>addPlan({name,ids})", [name, ids])
        plan_ferry("local", begin, finish, bike=bike, end=ids[-1])
        page.locator(".rp-other summary").first.click()
        data = page.evaluate("""()=>{
            const p=map.itinerary;
            return {cost:p.cost, gaps:p.gaps, late:p.late, minutes:p.minutes,
              alternatives:document.querySelector(".rp-other").innerText,
              legs:p.legs.filter(l=>l.b).map(l=>({from:l.a.label,to:l.b.label,
                geo:[l.a.geo,l.b.geo],keys:[l.a.items[0].key,l.b.items[0].key],
                gap:!!l.gap,reason:l.reason||null,source:l.route?.source,mode:l.route?.mode,
                cost:l.route?.cost,walk:l.route?.walk,
                steps:l.route?.steps.map(s=>[s.name,s.start,s.end,s.sailing])}))};
        }""")
        print(json.dumps({name:data}, ensure_ascii=False), flush=True)
        return data

    page.evaluate("""()=>addWorks([{id:900005,title:"男木港测试",points:[
        {id:"d",name:"男木港",geo:[34.42199,134.05414]}]}])""")
    connection = via("connection", ["900003/a","900003/b","900005/d"], "08:25","10:45",False)
    lighthouse = via("via_light", ["900003/a","900004/c","900003/b"], "06:30","12:00",True)
    assert lighthouse["cost"] == 2610 and not lighthouse["gaps"] and not lighthouse["late"]
    assert [leg["walk"] for leg in lighthouse["legs"]] == [40, 40]
    assert lighthouse["legs"][1]["steps"][-1][-1] == "11:00"
    assert "赶不上下段 11:00" in lighthouse["alternatives"]
    assert connection["cost"] == 2100 and not connection["gaps"]
    assert "10:00" in connection["alternatives"] and "赶不上" in connection["alternatives"]
    assert "超过当天结束时间 1 分" in comparisons[2]["price"]["alternatives"]
    assert "停留 5 分" in comparisons[2]["price"]["alternatives"]
    assert "超过当天结束时间" not in comparisons[0]["time"]["alternatives"]
    assert "超过当天结束时间 2 小时" in middle["alternatives"]
    assert not errors, errors
    assert all(not r["gaps"] for r in results.values())
    mixed = results["mixed"]
    assert mixed["cost"] == 1590 and mixed["label"] == "¥1,590"
    assert "费用未知" in mixed["alternatives"] and "仅比较已知票价" in mixed["warnings"]
    assert results["free"]["label"] == "¥0"
    assert "步行超过 25 分钟" in results["walking"]["alternatives"]
    assert "¥10" not in results["walking"]["alternatives"]
    assert "仅比较已知票价" not in results["known"]["warnings"]
    assert results["unknown"]["label"] == "费用未知" and results["unknown"]["minutes"] == 20
    assert results["partial"]["cost"] is None
    assert "已知 ¥1,590" in results["partial"]["label"] and "总价未知" in results["partial"]["label"]
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        path = os.environ.get("CHROME_BINARY")
        browser = pw.chromium.launch(executable_path=path) if path else pw.chromium.launch(channel="chrome")
        check(browser)
        browser.close()
