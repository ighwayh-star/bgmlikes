from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader"])
    page=browser.new_page(viewport={"width":1220,"height":780})
    errors=[]
    page.on("pageerror",lambda exc:errors.append(str(exc)))
    page.goto("http://127.0.0.1:8793/atlas/japan?demo=walk",wait_until="domcontentloaded")
    page.wait_for_selector("#rpResults",timeout=45000)
    page.wait_for_timeout(2200)
    page.screenshot(path="data/jp-deploy/street-route.png")
    legs=page.evaluate("map.itinerary.legs.filter(l=>l.b).map(l=>[l.route?.street,l.route?.path.length,l.route?.meters])")
    print(legs,errors)
    assert len(legs)==3 and all(ok and size>2 and meters>0 for ok,size,meters in legs)
    assert "沿街步行" in page.inner_text("#rpResults")
    assert not errors,errors
    browser.close()
