"""Run the same Kanto trip in the browser and through the local API."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width":1360, "height":920})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto("http://127.0.0.1:8793/atlas/japan?demo=kanto", wait_until="domcontentloaded")
    page.wait_for_selector("#rpResults", timeout=45000)
    text = page.inner_text("#rpResults")
    print(text[:510])
    assert "湘南新宿ライン" in text and "江ノ島電鉄線" in text
    assert "估算" in text and "费用未知" in text
    assert page.evaluate("map.itinerary.gaps") == 0
    local = page.evaluate("map.itinerary.legs[0].route")
    catalog = page.request.get("http://127.0.0.1:8793/v1/pilgrimage/bus").json()
    region = next(r for r in catalog["regions"] if r["id"]=="kanto")
    url = "http://127.0.0.1:8793/v1/pilgrimage/bus/kanto/"+region["version"]
    query = dict(origin=[35.690166,139.700089], destination=[35.317975,139.550185],
                 departure="2026-12-28T08:30:00+09:00", sort="time", estimates=True, walkLimit=25)
    response = page.request.post(url, data=query, headers={"X-Atlas":"1"})
    assert response.ok, response.text()[:120]
    assert local in response.json()["routes"]
    assert not errors, errors
    browser.close()
