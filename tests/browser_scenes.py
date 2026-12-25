"""Browser checks for the local Anitabi snapshot and /atlas."""
from playwright.sync_api import sync_playwright


def exercise(browser, mobile):
    page = browser.new_page(viewport={"width": 390 if mobile else 1360, "height": 844 if mobile else 850})
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda error: (errors.append(error), print(error)))
    page.on("console",lambda m: print(m.text[:100]) if m.type=='error' else None)
    page.goto("http://127.0.0.1:8793/atlas", wait_until="domcontentloaded")
    page.wait_for_selector("nav button")
    page.fill("#q", "败犬女主太多了")
    page.locator(".result").first.click()
    page.wait_for_function("!map.isMoving() && previews.size>0")
    full = page.evaluate("map.getZoom()")
    assert page.evaluate("subset.length===469 && subset.every(p=>map.getBounds().contains(pos(p)))")
    assert page.evaluate("map.queryRenderedFeatures({layers:['shade']}).length>0")
    page.locator('summary').filter(has_text="時習館").first.click()
    page.wait_for_function("!map.isMoving()")
    assert page.evaluate("map.getZoom()") > full
    assert page.evaluate("""() => {
        const group = document.querySelector('details.focused').dataset.name;
        const points = subset.filter(p=>place(p)===group);
        return points.length===93 && points.every(p=>map.getBounds().contains(pos(p))) && smart;
    }""")
    page.click('#bar [data-a=fit]')
    page.wait_for_function("!map.isMoving() && subset.every(p=>map.getBounds().contains(pos(p)))")
    page.click('#bar [data-a=back]')
    page.wait_for_function("!filter && !map.queryRenderedFeatures({layers:['shade']}).length")
    page.fill("#q", "孤独摇滚")
    result = page.locator(".result").first
    assert "414 地标" in result.inner_text()
    result.click()
    page.wait_for_selector(".scene-preview.loaded")
    page.wait_for_timeout(1500)
    print(page.evaluate("[filter,subset.length,previews.size]"))
    page.click('#tools [data-a=episode]')
    page.wait_for_selector('.scene-row')
    assert page.locator('details').first.locator('.scene-row').count() == 45
    row=page.locator('.scene-row').nth(1)
    assert "4:13" in row.inner_text()
    page.wait_for_timeout(700)
    prefix='data/scene-'+('phone' if mobile else 'desktop')
    page.screenshot(path=prefix+'.png')
    camera = "[map.getCenter().lng,map.getCenter().lat,map.getZoom()]"
    initial = page.evaluate(camera)
    row.click()
    page.wait_for_selector('#detail img')
    page.wait_for_timeout(850)
    assert page.evaluate(camera) == initial
    assert page.evaluate("current.key===document.querySelector('.selected').dataset.key")
    page.screenshot(path=prefix+'-detail.png')
    only_selected = """() => previews.has(current.key) && previews.size > 1 &&
        [...previews].every(([key, marker]) =>
          Number(getComputedStyle(marker.getElement()).opacity) === (key === current.key ? 0.28 : 1))"""
    assert page.evaluate(only_selected)
    page.click('#detail [data-a=next]')
    assert page.evaluate("current.s===373 && current.key===document.querySelector('.selected').dataset.key")
    page.wait_for_function("!map.isMoving()")
    assert page.evaluate(camera) == initial
    assert page.evaluate(only_selected)
    page.evaluate("map.jumpTo({center:pos(current),zoom:map.getZoom()+1})")
    before = page.evaluate(camera)
    assert before != initial
    x,y = page.evaluate("""() => {
      const canvas=map.getCanvas(), r=canvas.getBoundingClientRect();
      for(let y=120;y<r.height;y+=20)for(let x=20;x<r.width;x+=20){
        if(document.elementFromPoint(r.left+x,r.top+y)===canvas &&
           !map.queryRenderedFeatures([x,y],{layers:['dots']}).length)
          return [r.left+x,r.top+y];
      }
    }""")
    page.mouse.click(x,y)
    page.wait_for_timeout(700)
    assert page.evaluate("grouping==='episode'&&!current")
    assert page.locator('.scene-preview.is-selected').count() == 0
    assert page.evaluate("v=>[map.getCenter().lng,map.getCenter().lat,map.getZoom()].every((n,i)=>Math.abs(n-v[i])<0.0001)", before)
    page.locator('.scene-preview.loaded').first.click()
    page.wait_for_timeout(800)
    assert page.evaluate("current.key===document.querySelector('.selected').dataset.key")
    page.click('#detail [data-a=close]')
    page.wait_for_timeout(650)
    page.click('#bar [data-a=back]')
    assert page.input_value('#q')=='孤独摇滚'
    assert not errors
    page.close()


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=driver.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader"])
        for mobile in (False,True):
            exercise(browser,mobile)
        browser.close()
        print("OK")
