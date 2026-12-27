"""Exercise search, map, region statistics and navigation with a local snapshot."""
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright


def check(browser):
    page = browser.new_page(viewport={"width": 1300, "height": 840})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.route("**/pilgrimage/map-config", lambda r: r.fulfill(json={"key":"stub","mapId":"stub"}))
    page.route("https://maps.googleapis.com/maps/api/js?*", lambda r: r.fulfill(
        path=Path(__file__).with_name("atlas_google_stub.js"), content_type="text/javascript"))
    page.route("https://image.anitabi.cn/**", lambda r: r.abort())
    page.goto(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8793/atlas",
              wait_until="domcontentloaded")
    page.wait_for_function("ready && regionIndex.length > 1900")
    assert page.evaluate("""() => {
        const {contains} = prepareRegion({}, [
          [[0,0],[3,0],[3,3],[0,3]], [[1,1],[2,1],[2,2],[1,2]],
          [[4,4],[5,4],[5,5],[4,5]]]);
        return contains({geo:[.5,.5]}) && !contains({geo:[1.5,1.5]}) &&
          contains({geo:[4.5,4.5]}) && !contains({geo:[3.5,3.5]});
    }""")
    for query, kind in [("东京都","行政区"),("下北泽","商圈"),("shimokitazawa","巡礼区"),("涩谷区","行政区"),
                        ("丰桥市","行政区"),("秋葉原","巡礼区")]:
        mobile = query == "秋葉原"
        if mobile:
            page.set_viewport_size({"width":360, "height":800})
        page.fill("#q",query)
        page.locator(".region-hit").filter(has_text=kind).first.click()
        page.wait_for_function("region && map.regionRings && !map.isMoving()")
        assert page.evaluate("subset.length > 0 && subset.every(region.contains)")
        if query == "东京都":
            assert page.evaluate("""() => {
                const ctx = map.canvas.getContext("2d");
                let paths = 0;
                const move = ctx.moveTo;
                ctx.moveTo = function(...args) { paths++; return move.apply(this,args); };
                try { map.render(); } finally { ctx.moveTo = move; }
                return paths > 0 && paths < map.regionRings.length / 2;
            }""")
        page.evaluate("""() => {
            const [lat,lng] = map.hits.findLast(h => safe(h.point.image)).point.geo;
            if (localJapan) {
                map.native.fire("click",{point:map.native.project([lng,lat])});
                return;
            }
            map.native.dispatchEvent(Object.assign(new Event("click"), {
                latLng: { lat: () => lat, lng: () => lng }
            }));
        }""")
        assert page.evaluate("previews.size === 1 && previews.get(current.key).getElement().matches('.is-selected')")
        page.evaluate("map.onSelect(null)")
        assert page.evaluate("!previews.size && !!region")
        print(query,kind,page.evaluate("subset.length"))
        page.click("#bar [data-a=scope]")
        assert page.evaluate("region && !subset.length && mine")
        page.click("#bar [data-a=scope]")
        if mobile:
            page.click("#q")
        page.locator(".region-work summary").first.click()
        page.locator(".region-work[open] > div > button").first.click()
        page.wait_for_function("filter && !region && !map.regionRings")
        page.click("#bar [data-a=back]")
        page.wait_for_selector("#exitRegion")
        assert page.evaluate("!!region && !!map.regionRings")
        page.click("#exitRegion")
        assert page.input_value("#q") == query
        assert page.evaluate("!region && !map.regionRings")
    assert not errors, errors
    page.close()


with sync_playwright() as playwright:
    with playwright.chromium.launch(channel="chrome") as browser:
        check(browser)
