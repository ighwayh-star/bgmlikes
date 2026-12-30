"""Verify journal badges on dots and screenshots in an isolated guest session."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    t = browser.new_page()
    errors = []
    t.on("pageerror", lambda e: errors.append(str(e)))
    t.route("**/pilgrimage/map-config", lambda r: r.fulfill(json={"key":"stub","mapId":"stub"}))
    t.route("https://maps.googleapis.com/maps/api/js?*", lambda r: r.fulfill(
        path=Path(__file__).with_name("atlas_google_stub.js"), content_type="text/javascript"))
    t.route("https://image.anitabi.cn/**", lambda r: r.fulfill(
        content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"/>'))
    t.goto(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8793/atlas",wait_until="domcontentloaded")
    t.wait_for_function("ready && regionIndex.length > 1900", timeout=60000)
    t.fill("#q","下北泽")
    t.locator(".region-hit").first.click()
    t.wait_for_function("region && !map.isMoving()")
    t.evaluate("""() => {
        const hit = map.hits.find(h=>h.point.image && h.x>100 && h.y>100);
        window.sample = hit.point;
        map.onSelect(sample);
    }""")
    for action,mask in [("heart",1),("check",3),("route",7)]:
        t.click(f'#detail [data-a="{action}"]')
        if action == "route":
            t.check('#tripPicker [data-index="0"]')
            t.click('#tripPicker .trip-save')
        assert t.evaluate("map.statuses.get(sample.key)") == mask
    t.wait_for_selector(".scene-preview.loaded.is-selected .scene-status")
    assert t.locator(".scene-status").text_content()=="想去、已到访、行程"
    t.evaluate("map.onSelect(null)")
    t.wait_for_function("map.badges.some(b=>b.point===sample && b.mask===7)")
    t.click("#displayToggle")
    t.click('#displayPanel [name=status]')
    assert t.evaluate("!map.badges.length && map.statuses.get(sample.key)===7")
    t.reload(wait_until="domcontentloaded")
    t.wait_for_function("ready",timeout=60000)
    assert t.evaluate("!map.layers.status && map.statuses.get(state.heart[0])===7")
    t.set_viewport_size(dict(width=390,height=844))
    t.click("#displayToggle")
    t.click('#displayPanel [name=status]')
    t.click("#displayClose")
    t.evaluate("""() => {
        window.sample=byId.get(state.heart[0]);
        map.onSelect(sample);
    }""")
    t.wait_for_selector(".scene-status")
    for action in ("check","heart","route"):
        t.click(f'#detail [data-a="{action}"]')
        if action == "route":
            t.uncheck('#tripPicker [data-index="0"]')
            t.click('#tripPicker .trip-save')
    assert t.evaluate("!map.statuses.size && !document.querySelector('.scene-status')")
    assert not errors, errors
    browser.close()
    print("Status badges OK")
