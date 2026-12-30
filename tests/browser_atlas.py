"""Run with python tests/browser_atlas.py against the local snapshot and server."""
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright

def check(browser):
    t=browser.new_page(viewport={'width':1360,'height':850})
    errors=[]
    t.on("pageerror",lambda e: (errors.append(e),print(e)))
    t.on("console",lambda e:print(e.text[:200]) if e.type=='error' else None)
    t.set_default_timeout(13000)
    me = dict(uid=-1,accountId=1,username="atlas-user",prefs={})
    record = dict(owner=-1,revision=0,updated=0,subscribed=None)
    offline = set()
    def collection(r):
        if offline:
            return r.fulfill(status=502,json={"detail":"读取失败，保留旧数据"})
        me["source"]="demo"
        record.update(updated=10,source="demo",subscribed=True,collections={"2":[dict(subject_id=328609,state="在看")]})
        r.fulfill(json=record)
    def personal(r):
        if r.request.method=="PUT":
            record.update(data=r.request.post_data_json["data"],revision=record["revision"]+1)
        r.fulfill(json=record)
    def preference(r):
        me["prefs"][r.request.url.split("/")[-1]]=r.request.post_data_json
        r.fulfill(json={"ok":True})
    t.route("**/pilgrimage/me",lambda r:r.fulfill(json=me))
    t.route("**/pilgrimage/preferences/*",preference)
    t.route("**/pilgrimage/personal*",personal)
    t.route("**/pilgrimage/import?*",collection)
    if "--stub" in sys.argv:
        t.route("**/pilgrimage/map-config",lambda r:r.fulfill(json={
            "key":"local-test","mapId":"adaptive-id","minimalMapId":"minimal-id","detailedMapId":"detailed-id"}))
        t.route("https://maps.googleapis.com/maps/api/js?*",lambda r:r.fulfill(
            path=Path(__file__).with_name("atlas_google_stub.js"),content_type="text/javascript"))
        attempts = []
        def scene_image(r):
            original = "/points/" in r.request.url and "plan=h160" not in r.request.url
            if original:
                attempts.append(r.request.url)
                if len(attempts) == 1:
                    return r.abort()
            w,h = (1920,1080) if original else (284,160)
            if "/user/0/bangumi/464376/points/" in r.request.url:
                w,h = (594,800) if original else (119,160)
            r.fulfill(content_type="image/svg+xml",
                      body=f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}"/>')
        t.route("https://image.anitabi.cn/**",scene_image)
    t.goto("http://127.0.0.1:8793/atlas",wait_until="domcontentloaded")
    t.wait_for_function("ready")
    assert t.locator("#skinSettings").is_hidden()
    assert t.locator("#skinToggle").is_hidden()
    assert t.locator("#keyForm, #browserKey").count() == 0
    if "--stub" in sys.argv:
        assert t.locator("#atlasVersion").text_content()
        t.evaluate("""() => {
          const point = [...byId.values()].find(p => p.archived);
          if (!point || all.includes(point)) throw Error("history mixed with live points");
          state.heart = [point.key];
          state.plans = [{name:"test",ids:[point.key]}];
          for (const m of ["heart", "route"]) {
            switchMode(m);
            if (subset[0] !== point) throw Error("lost historical reference");
          }
          state.heart = [];
          state.plans = [{name:"test",ids:[]}];
          switchMode("explore");
        }""")
    click=t.click
    if "--stub" in sys.argv:
        click("#railFold")
        assert not t.is_visible("aside")
        click("#railFold")
        assert t.is_visible("aside")
        click("#displayToggle")
        assert t.evaluate("map.native.mapId === 'adaptive-id'")
        click('#displayPanel input[name=dots]')
        assert t.evaluate('!map.hits.length')
        click('#displayPanel input[name=titles]')
        t.reload(wait_until='domcontentloaded')
        t.wait_for_function("ready")
        assert t.evaluate('!map.layers.dots && !map.layers.titles')
        click("#displayToggle")
        click("#resetDisplay")
        assert t.evaluate('map.hits.length && map.layers.titles')
        t.keyboard.press("Escape")
        assert not t.is_visible("#displayPanel")
    click("nav [data-a=account]")
    click("#journal [data-a=library]")
    t.fill("#source","demo")
    click("#syncForm .primary")
    t.wait_for_selector('.shelf[data-id="328609"]')
    click("#library [data-a=apply]")
    t.wait_for_function('mode==="explore" && mine && subset.length===414')
    click('#bar [data-a=scope]')
    assert t.evaluate('!mine && subset.length>414')
    click('#bar [data-a=scope]')
    assert t.evaluate('mine && subset.length===414')
    click('nav [data-a=film]')
    click('.shelf input')
    t.wait_for_function('subset.length===0')
    click('.shelf input')
    click('.shelf [data-a=remove]')
    if not t.is_visible("#librarySettings"):
        click("#manageLibrary")
    click('#library [data-a=removed]')
    click('.shelf [data-a=add]')
    click('#libraryActions [data-a=returnShelf]')
    click('#libraryActions [data-a=addWorks]')
    t.fill('#q','27364')
    click('.shelf [data-a=add]')
    t.wait_for_function('subset.length===498')
    offline.add(2)
    click("#manageLibrary")
    click("#syncForm .primary")
    t.wait_for_function("!busy && message.includes('保留旧数据')")
    assert t.evaluate('subset.length===498')
    t.reload(wait_until='domcontentloaded')
    t.wait_for_function('subset.length===498')
    click('nav [data-a=film]')
    t.select_option('#shelfStatus',label='手动添加')
    assert t.locator('.shelf').count() == 1 and t.is_visible('.shelf[data-id="27364"]')
    t.select_option('#shelfStatus',label='在看')
    assert t.locator('.shelf').count() == 1 and t.is_visible('.shelf[data-id="328609"]')
    t.select_option('#shelfStatus','')
    if '--stub' not in sys.argv: t.screenshot(path='data/atlas-v1-library.png')
    t.evaluate("""() => {
        window.workSteps = [];
        map.native.addListener('bounds_changed', () => workSteps.push(map.getZoom()));
    }""")
    click('.shelf[data-id="328609"] .name')
    t.wait_for_function('filter === 328609 && !map.isMoving()')
    assert t.locator("#workAdd").inner_text() == "已添加"
    assert t.evaluate('new Set(workSteps).size > 2 && map.area && subset.every(p => map.getBounds().contains(pos(p)))')
    t.wait_for_selector('.scene-preview.loaded')
    if '--stub' in sys.argv:
        overview = t.evaluate('[map.getCenter(),map.getZoom()]')
        more = t.locator('.scene-group[open] .point-more').first
        point_id = t.locator('.scene-row:visible').first.get_attribute('data-key')
        for active in (True, False):
            for action in ('heart','check','route'):
                more.hover()
                button = t.locator(f'#pointMenu [data-a={action}]')
                button.hover()
                assert button.get_attribute('aria-pressed') == str(not active).lower()
                button.click()
                if action == 'route':
                    t.set_checked('#tripPicker [data-index="0"]', active)
                    click('#tripPicker .trip-save')
                assert t.evaluate('([m,k]) => ids(m).includes(k)', [action,point_id]) == active
                assert t.evaluate('!current && !map.isMoving()')
                assert t.evaluate('[map.getCenter(),map.getZoom()]') == overview
        more.focus()
        more.press('Enter')
        assert t.is_visible('#pointMenu')
        t.keyboard.press('Escape')
        assert not t.is_visible('#pointMenu')
        for selector in ('.scene-group[open] summary', '#bar [data-a=fit]'):
            t.evaluate('workSteps.length=0')
            t.locator(selector).first.click()
            t.wait_for_function('!map.isMoving()')
            assert t.evaluate('new Set(workSteps).size > 2')
        assert t.evaluate('[map.getCenter(),map.getZoom()]') == overview
    assert not t.is_visible("#q")
    click("#sceneSearch")
    assert t.is_visible("#q")
    click("#sceneSearch")
    t.evaluate('map.jumpTo({center:[139.6689,35.6616],zoom:16.2})')
    t.wait_for_timeout(2600)
    print(t.evaluate('[previews.size,document.querySelectorAll(".scene-preview.loaded").length]'))
    if '--stub' not in sys.argv: t.screenshot(path='data/atlas-v1-preview.png')
    smart_count=t.evaluate('previews.size')
    t.evaluate('map.setZoom(17) && true')
    t.wait_for_function("!map.isMoving()")
    assert t.evaluate('previews.size > 0 && previews.size === subset.filter(p=>safe(p.image) && map.getBounds().contains(pos(p))).length')
    assert t.locator('#previewMode option:checked').inner_text() == '自适应'
    full_count=t.evaluate('previews.size')
    t.select_option('#previewMode','smart')
    assert 0 < t.evaluate('previews.size') < full_count
    t.evaluate('map.setZoom(16.2) && true')
    t.wait_for_function("!map.isMoving()")
    assert t.evaluate('previews.size') == smart_count
    assert t.locator('#previewMode option:checked').inner_text() == '智能避让'
    t.evaluate('map.setZoom(17) && true')
    t.wait_for_function("!map.isMoving()")
    assert t.evaluate('previews.size') < full_count
    t.select_option('#previewMode','auto')
    assert t.evaluate('previews.size') == full_count
    t.evaluate('map.setZoom(16.2) && true')
    t.wait_for_function("!map.isMoving()")
    assert t.evaluate('previews.size') == smart_count
    t.select_option('#previewMode','all')
    assert t.evaluate('previews.size')>smart_count
    t.select_option('#previewMode','off')
    assert t.evaluate('previews.size')==0
    t.select_option('#previewMode','auto')
    before=t.evaluate('[map.getCenter(),map.getZoom()]')
    normal_width=t.locator('.scene-preview.loaded').last.bounding_box()['width']
    t.locator('.scene-preview.loaded').last.click()
    t.wait_for_selector('#detail img')
    t.wait_for_function("""width => {
        const el = document.querySelector('.scene-preview.is-selected');
        return el && el.offsetWidth > width * 2 && getComputedStyle(el).opacity === '1'
            && +getComputedStyle(el).zIndex > +getComputedStyle(document.querySelector('.active-location')).zIndex;
    }""", arg=normal_width)
    assert t.evaluate('[map.getCenter(),map.getZoom()]') == before
    if '--stub' in sys.argv:
        selected=t.evaluate("current.key")
        hd = """() => document.querySelector('.scene-preview.is-selected img')?.naturalWidth === 1920
            && document.querySelector('#detail img')?.naturalWidth === 1920"""
        t.wait_for_function(hd)
        assert attempts[0] == attempts[1]
        t.select_option('#previewMode','off')
        t.select_option('#previewMode','auto')
        t.wait_for_function(hd)
        click("#displayToggle")
        for style in ("minimal","detailed","adaptive"):
            click(f'#displayPanel [data-style={style}]')
            t.wait_for_function('!map.isMoving()')
            assert t.evaluate("map.native.mapId") == style+"-id"
            assert t.evaluate("current.key") == selected
            assert t.evaluate("[map.getCenter(),map.getZoom()]") == before
            assert t.locator(".atlas-overlay").count() == 1
            assert t.evaluate("previews.size") == smart_count
        click('#displayClose')
        t.evaluate("""() => {
            const clickAt = (lat,lng) => map.native.dispatchEvent(Object.assign(
                new Event("click"), {latLng:{lat:()=>lat,lng:()=>lng}}));
            clickAt(0,0);
            if (current) throw Error("blank click did not close the detail");
        }""")
        t.wait_for_function("""width => !document.querySelector('.scene-preview.is-selected')
            && [...document.querySelectorAll('.scene-preview')].every(el => Math.abs(el.offsetWidth-width)<1)
        """, arg=normal_width)
        t.evaluate("""() => {
            const {point} = map.hits.at(-1);
            map.native.dispatchEvent(Object.assign(new Event("click"),
                {latLng:{lat:()=>point.geo[0],lng:()=>point.geo[1]}}));
            if (current !== point) throw Error("wrong canvas hit");
        }""")
        assert t.evaluate('[map.getCenter(),map.getZoom()]') == before
    click('#detail [data-a=close]')
    t.evaluate("""() => {
        window.cameraSteps = [];
        map.native.addListener('bounds_changed', () => cameraSteps.push(map.getZoom()));
    }""")
    t.locator('.scene-row:visible').first.click()
    t.wait_for_function('!map.isMoving() && map.getZoom() >= 17 && current !== null')
    assert t.evaluate("cameraSteps.some(z => z > 16.2 && z < 17)")
    if '--stub' in sys.argv:
        first, zoom = t.evaluate('[current.key,map.getZoom()]')
        for action in ('next','prev'):
            assert t.evaluate("""action => {
                document.querySelector('#detail [data-a='+action+']').click();
                return $('detail').querySelector('.pad').getAnimations().length > 0;
            }""",action)
            t.wait_for_function('!map.isMoving()')
            assert (t.evaluate("current.key") == first) == (action == 'prev')
            assert t.evaluate("map.getZoom()") == zoom
        t.evaluate("""() => {
            const rows = document.querySelectorAll('.scene-group[open] .scene-row');
            rows[1].click();
            rows[3].click();
            if (current.key !== rows[3].dataset.key || !map.isMoving()) throw Error('scene switch');
        }""")
        t.wait_for_function('!map.isMoving()')
        assert t.evaluate("""() => {
            const {x,y} = map.project(pos(current));
            const area = $('map').getBoundingClientRect();
            const card = $('detail').getBoundingClientRect();
            return Math.abs(x-(card.left-area.left)/2)<1 && Math.abs(y-area.height/2)<1;
        }""")
        t.evaluate("""() => {
            map.flyTo({center:[135,35],zoom:10});
            $('map').dispatchEvent(new Event('pointerdown'));
            if (map.isMoving()) throw Error('gesture did not interrupt flight');
        }""")
        t.emulate_media(reduced_motion='reduce')
        t.locator('.scene-row:visible').first.click()
        assert t.evaluate('map.flight == null')
        t.emulate_media(reduced_motion='no-preference')
    click('#detail [data-a=close]')
    click('#bar [data-a=back]')
    assert t.evaluate('!filter && mode==="film" && subset.length===498 && !previews.size')
    if "--stub" in sys.argv:
        assert t.evaluate('map.isMoving()')
        t.wait_for_function('!map.isMoving()')
        t.evaluate("mine = false; switchMode('explore')")
        view = t.evaluate("[map.getCenter(), map.getZoom()]")
        for i in range(2):
            t.evaluate("i => map.onSelect(workIndex.get(328609).points.filter(p => safe(p.image))[i])", i)
            t.wait_for_function("previews.get(current.key)?.getElement().matches('.is-selected.loaded')")
            assert t.evaluate("previews.size === 1 && !filter")
        t.evaluate("map.onSelect(null)")
        assert t.evaluate("!current && !previews.size")
        assert t.evaluate("[map.getCenter(), map.getZoom()]") == view
        t.evaluate("focusWork(workIndex.get(464376))")
        t.wait_for_function("!map.isMoving()")
        t.evaluate("selectFromList(subset.find(p => p.image?.includes('486etuk-1756212187309')))")
        t.wait_for_function("""() => ['#detail img', '.scene-preview.is-selected img'].every(sel =>
            document.querySelector(sel)?.naturalHeight === 800)""")
        t.wait_for_function("!map.isMoving()")
        view = t.evaluate("[map.getCenter(),map.getZoom(),current.key]")
        add = t.locator("#workAdd")
        assert add.inner_text() == "添加+"
        add.hover()
        assert add.get_attribute("data-tip") == "添加到我的作品"
        add.click()
        t.wait_for_function("included(464376) && !busy")
        assert add.inner_text() == "已添加" and me["prefs"]["464376"]["action"] == "include"
        assert not t.evaluate("mine") and t.evaluate("[map.getCenter(),map.getZoom(),current.key]") == view
        for sel in ('#detail img', '.scene-preview.is-selected img', '.scene-row.selected img'):
            assert t.locator(sel).evaluate("""el => getComputedStyle(el).objectFit === 'contain'
                && getComputedStyle(el).backgroundColor === 'rgb(42, 85, 128)'""")
        click('#detail [data-a=close]')
        click('#bar [data-a=back]')
        t.evaluate('mine = true')
    t.set_viewport_size({'width':390,'height':844})
    click('nav [data-a=film]')
    click('.shelf[data-id="328609"] .name')
    t.wait_for_selector('.scene-preview.loaded')
    t.wait_for_timeout(1300)
    if '--stub' in sys.argv:
        t.locator('.scene-group[open] .point-more').first.click()
        assert t.is_visible('#pointMenu')
        assert t.evaluate("$('pointMenu').getBoundingClientRect().right <= innerWidth")
        t.keyboard.press('Escape')
    if '--stub' not in sys.argv: t.screenshot(path='data/atlas-v1-mobile.png')
    t.route("**/pilgrimage/me",lambda r:r.fulfill(json={}))
    # Simulate the two original pages' unscoped guest records.
    t.evaluate("""() => {
      localStorage.clear();
      localStorage.setItem('lastMap:guest','old');
      localStorage.setItem('pilgrimage:guest:old:2','[328609,27364]');
      localStorage.setItem('pilgrimage:guest:old',JSON.stringify({27364:{action:'exclude',visible:false}}));
      localStorage.setItem('bgmlikes.atlas.v1',JSON.stringify({heart:['328609/cl27l5'],check:[],plans:[{name:'旧行程',ids:[]}]}));
    }""")
    t.reload(wait_until='domcontentloaded')
    t.wait_for_function('ready && subset.length===414 && state.heart.length===1')
    click("nav [data-a=account]")
    assert t.is_visible("#atlasAccount form") and not t.locator("#source").count()
    click("#atlasAccount [data-a=register]")
    assert t.is_visible("input[name=repeat]")
    t.route("**/pilgrimage/me",lambda r:r.fulfill(json={"username":"second","uid":77,"prefs":{}}))
    t.reload(wait_until='domcontentloaded')
    t.wait_for_function('ready && !mine && !state.heart.length && !auto.size')
    t.unroute_all(behavior="wait")
    t.close()
    assert not errors,errors
    print("OK")

if __name__=='__main__':
    with sync_playwright() as p:
        check(p.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader"]))
