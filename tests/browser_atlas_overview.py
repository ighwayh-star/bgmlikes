"""Hold back the full snapshot until the first map interaction."""
from pathlib import Path
from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
    for path in ("/atlas/japan", "/atlas"):
        page = browser.new_page()
        errors, held = [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.route("**/pilgrimage/map-config", lambda r: r.fulfill(json={"key":"stub","mapId":"stub"}))
        page.route("https://maps.googleapis.com/maps/api/js?*", lambda r: r.fulfill(
            path=Path(__file__).with_name("atlas_google_stub.js"), content_type="text/javascript"))
        page.route("https://image.anitabi.cn/**", lambda r: r.abort())
        # A server without generated parts must still provide the legacy overview.
        page.route("**/atlas-parts/index.json", lambda r: r.fulfill(status=404))
        page.route("**/pilgrimage/atlas?full=true&compact=true&packed=true", lambda r: held.append(r))
        page.goto("http://127.0.0.1:8793" + path, wait_until="domcontentloaded")
        page.wait_for_function("!ready && map?.hits.length")
        assert len(held) == 1
        if path.endswith("japan"):
            key = page.evaluate("""() => {
                const hit=map.hits.findLast(h=>h.x>50 && h.y>80 && h.x<900 && h.y<600);
                map.selectAt(hit.x, hit.y);
                return map.hits.findLast(h=>Math.hypot(h.x-hit.x,h.y-hit.y)<=h.radius+3).point.key;
            }""")
        else:
            page.fill("#q", "秋叶原")
        held[0].continue_()
        page.wait_for_function("ready && map.hits.length")
        if path.endswith("japan"):
            assert page.evaluate("current?.key") == key
        else:
            assert page.input_value("#q") == "秋叶原"
            page.wait_for_function("document.querySelector('#list').textContent.includes('秋叶原')")
        assert not errors, errors
        print(path, "overview OK")
        page.close()
    browser.close()
