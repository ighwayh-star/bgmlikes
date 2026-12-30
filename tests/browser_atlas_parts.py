"""Verify on-demand geography, point identity and full search on a generated catalog."""
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width":1360, "height":830})
    errors, requests = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests.append(urlsplit(r.url).path))
    site = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8793"
    page.goto(site + "/atlas/japan", wait_until="domcontentloaded")
    page.wait_for_function("ready && map.hits.length && regionIndex.length", timeout=60000)
    assert "/v1/pilgrimage/atlas" not in requests
    assert [r for r in requests if "/atlas-parts/" in r] == ["/atlas-parts/index.json"]
    print("initial", page.evaluate("[Math.round(performance.now()), works.length, all.length]"))
    page.evaluate("""() => {
      window.originalPoint = map.hits.find(h=>h.point.w.part).point;
      map.onSelect(originalPoint);
    }""")
    page.wait_for_function("current === originalPoint && current.search && !current.w.part")
    assert len([r for r in requests if "/atlas-parts/" in r]) == 2
    page.evaluate("map.onSelect(null)")
    page.fill("#q", "秋叶原")
    page.locator(".region-hit").first.click()
    page.wait_for_function("region && subset.length && subset.every(p=>!p.w.part)")
    print("region", page.evaluate("[subset.length,works.filter(w=>w.part).length]"))
    page.evaluate("exitRegion()")
    page.fill("#q", "孤独摇滚")
    page.wait_for_function("works.every(w=>!w.part)", timeout=60000)
    assert page.evaluate("all.every(p=>byId.get(p.key)===p && p.scenes.includes(p))")
    print("complete", page.evaluate("[all.length,workIndex.get(328609).points.length]"))
    assert not errors, errors
    browser.close()
