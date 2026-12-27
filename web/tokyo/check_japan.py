"""Browser smoke check for the local national map on port 8795."""
from pathlib import Path
from playwright.sync_api import sync_playwright

output = Path(__file__).resolve().parents[2] / 'data'
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--no-proxy-server','--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':1200,'height':760})
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.on('request', lambda r: errors.append(r.url.split('/')[2]) if r.url.startswith('https:') else None)
    page.on('console', lambda m: errors.append(m.text[:120]) if m.type=='error' else None)
    page.goto('http://127.0.0.1:8795/index.html')
    page.wait_for_function("document.querySelector('footer').textContent.includes('个地标')")
    print(page.locator('footer').inner_text())
    page.screenshot(path=output/'japan-overview.png')
    page.locator('#query').focus()
    assert page.locator('#results button').count()==47
    page.keyboard.press('Escape')
    for name, slug in [('札幌','sapporo'),('京都','kyoto'),('那霸','naha'),('下北泽','tokyo')]:
        page.locator('nav button',has_text=name).click()
        page.wait_for_function("!map.isMoving() && map.getZoom()>16 && map.loaded()")
        page.wait_for_timeout(450)
        counts = page.evaluate("""()=>['buildings','stores','pins'].map(id=>
            map.queryRenderedFeatures({layers:[id]}).length)""")
        print(name,counts,flush=True)
        assert counts[0] and counts[1], name
        page.screenshot(path=output/f'japan-{slug}.png')
    page.locator('#query').fill('孤独摇滚')
    page.locator('#results button').first.click()
    print(page.locator('#selected').inner_text())
    page.wait_for_function("!map.isMoving() && map.loaded()")
    page.locator('#selected button').click()
    page.locator('nav button',has_text='全国').click()
    page.wait_for_function("!map.isMoving() && map.getZoom()<6 && map.loaded()")
    clusters = page.evaluate("map.queryRenderedFeatures({layers:['clusters']}).length")
    assert clusters>0
    assert not errors, errors[:6]
    browser.close()
