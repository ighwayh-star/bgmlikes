"""Verify real nationwide itineraries, selective downloads and Node parity."""
from playwright.sync_api import sync_playwright

site = "http://127.0.0.1:8793"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width":1360, "height":920})
    errors, downloads = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request",lambda r:downloads.append(r.url.split("/")[-2]) if "/bus/jp" in r.url else None)
    base = site+"/v1/pilgrimage/bus"
    catalog = page.request.get(base).json()
    region = next(r for r in catalog["regions"] if r["id"]=="japan")
    assert len(region["zones"])==47
    for demo,zone in [("hokkaido","jp01"),("okinawa","jp47"),("kansai","jp26")]:
        downloads.clear()
        page.goto(site+"/atlas/japan?demo="+demo, wait_until="domcontentloaded")
        page.wait_for_selector("#rpResults",timeout=45000)
        plan = page.evaluate("map.itinerary")
        assert not plan["gaps"], page.inner_text("#rpResults")
        first = plan["legs"][0]
        route = first["route"]
        print(demo,downloads,plan["minutes"],[s["name"] for s in route["steps"]],flush=True)
        assert zone in downloads and len(downloads)<10
        assert "本机" in page.locator(".rp-warning").text_content()
        query = dict(origin=first["a"]["geo"],destination=first["b"]["geo"],
                     departure="2026-12-28T08:30:00+09:00",sort="time",estimates=True,walkLimit=25)
        response = page.request.post(base+"/japan/"+region["version"],data=query,headers={"X-Atlas":"1"})
        assert response.ok, response.text()[:100]
        assert route in response.json()["routes"]
    assert not errors, errors
    browser.close()
