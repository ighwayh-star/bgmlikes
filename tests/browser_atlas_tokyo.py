"""Exercise the actual planning dialog, worker and fallback with Tokyo landmarks."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader"])
    page=browser.new_page(viewport={"width":1360,"height":920})
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.clock.set_fixed_time("2026-12-27T00:00:00Z")
    page.goto("http://127.0.0.1:8793/atlas/japan?demo=tokyo",wait_until="domcontentloaded")
    page.wait_for_selector("#rpResults",timeout=45000)
    print(page.inner_text("#rpResults")[:480],flush=True)
    assert "山手線" in page.inner_text("#rpResults")
    assert page.locator(".rp-number").text_content()=="1小时10分钟"
    assert "停留 15 分钟" in page.inner_text(".rp-stay")
    assert "08:30" not in page.inner_text("#rpResults")
    assert "已知 ¥210" in page.inner_text("#rpResults")
    assert page.locator(".rp-other").count()
    page.click("[data-preset='2']")
    page.click(".rp-notes summary")
    assert "仅比较已知票价" in page.inner_text("#rpResults")
    page.click("[data-preset='1']")
    assert page.evaluate("map.itinerary.gaps")==0
    page.wait_for_timeout(1300)
    page.screenshot(path="data/jp-deploy/tokyo-route.png")
    page.click("[data-dismiss]")
    page.evaluate("""()=>addPlan({name:'东京交通测试',ids:['269235/3ezmz58','2463/kpx6ol5y8']})""")
    def run(engine,estimates,limit):
        page.click("[data-a=optimize]")
        page.click(".rp-advanced summary")
        page.fill("#plannerDialog [name=date]","2026-12-28")
        page.fill("#plannerDialog [name=begin]","08:25")
        page.fill("#plannerDialog [name=limit]",str(limit))
        page.wait_for_selector("#rpEngine")
        page.select_option("#rpCompute select",engine)
        page.locator("#plannerDialog [name=estimates]").set_checked(estimates)
        page.click("#plannerDialog .rp-go")
        page.wait_for_selector("#rpResults",timeout=45000)
        page.click("[data-preset='1']")
        return page.evaluate("map.itinerary.legs[0].route || null")
    local=run("local",True,25)
    assert local["estimated"] and local["cost"] is None
    assert run("server",True,25)==local
    page.click(".rp-notes summary")
    assert "服务器" in page.inner_text("#rpResults")
    scheduled=run("local",False,25)
    assert scheduled["cost"]==420 and not scheduled["estimated"]
    assert run("local",True,1) is None
    assert "未找到上限内" in page.inner_text("#rpResults")
    assert not errors,errors
    print("Tokyo rail estimates, scheduled transfers, server parity and strict walk limit passed")
    browser.close()
