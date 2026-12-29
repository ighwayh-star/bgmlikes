"""Exercise the full atlas with real local PMTiles and an isolated Chrome profile."""
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--no-proxy-server", "--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width": 1360, "height": 830})
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    requests = []
    page.on("request", lambda r: requests.append(urlparse(r.url)))
    page.route("https://image.anitabi.cn/**", lambda r: r.fulfill(
        content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"/>'))
    page.goto("http://127.0.0.1:8793/atlas/japan", wait_until="domcontentloaded")
    page.wait_for_function("ready && map.hits.length && regionIndex.length>1900")
    cold = sum(r.path.endswith("/japan.pmtiles") for r in requests)
    assert cold > 1
    page.wait_for_function("async () => (await (await caches.open('atlas-overview-v1')).keys()).length > 0")
    start = len(requests)
    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("ready && map.hits.length && regionIndex.length>1900")
    warm = sum(r.path.endswith("/japan.pmtiles") for r in requests[start:])
    assert 0 < warm < cold, (cold, warm)
    page.click("#displayToggle")
    for style, visibility, level in [("minimal","none",15),("detailed","visible",13),("adaptive","visible",15)]:
        page.click(f'[data-style="{style}"]')
        assert page.evaluate("""[map.native.getLayoutProperty('stores','visibility'),
            map.native.getLayer('stores').minzoom]""") == [visibility,level]
    page.keyboard.press("Escape")
    # Kawasaki: neighbourhoods must not crowd out cities at the regional scale.
    for zoom in (10, 12, 13, 15, 18):
        page.evaluate("z=>map.jumpTo({center:[139.6984,35.531],zoom:z})", zoom)
        page.wait_for_function("!map.isMoving() && map.native.loaded()")
        page.wait_for_timeout(400)
        labels = page.evaluate("""()=>map.native.queryRenderedFeatures()
            .filter(f=>f.layer.type==='symbol').map(f=>f.layer.id)""")
        if zoom <= 12:
            assert "cities" in labels and "quarter" not in labels
        if zoom < 15:
            assert not {"neighbourhood", "stores", "street"}.intersection(labels)
        if zoom == 15:
            assert "neighbourhood" in labels and "street" not in labels
        if zoom == 18:
            assert "stores" in labels and "bus-stops" in labels
    page.fill("#q","孤独摇滚")
    page.locator("button.result").filter(has_text="孤独摇滚").first.click()
    page.wait_for_function("filter===328609 && !map.isMoving() && previews.size>0")
    assert page.evaluate("map.area && subset.length===workIndex.get(filter).points.length")
    page.locator(".scene-row:visible").first.click()
    page.wait_for_function("current && map.getZoom()>=17 && !map.isMoving()")
    page.wait_for_selector(".scene-preview.is-selected.loaded")
    assert page.evaluate("""() => {
        const a=map.project(pos(current)), b=map.native.project(pos(current));
        return Math.hypot(a.x-b.x,a.y-b.y)<1
    }""")
    camera = page.evaluate("[map.getCenter(),map.getZoom()]")
    page.evaluate("map.native.fire('click',{point:{x:-100,y:-100}})")
    assert page.evaluate("!current && $('detail').hidden")
    assert page.evaluate("[map.getCenter(),map.getZoom()]") == camera
    assert any(r.path.endswith("japan.pmtiles") for r in requests)
    assert not any(r.hostname in ("maps.googleapis.com","maps.gstatic.com")
                   or r.path.endswith("/map-config") for r in requests)
    assert not errors, errors
    browser.close()
    print("Local Japan atlas OK")
