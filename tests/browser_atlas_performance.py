"""Measure public flight demo before and after background walk refinement."""
import sys
import time
from playwright.sync_api import sync_playwright

site = sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8793"
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader"])
    page=browser.new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    for i in range(2):
        page.goto(site+"/atlas/japan?demo=flight",wait_until="domcontentloaded")
        page.wait_for_function("ready",timeout=75000)
        start=time.monotonic()
        page.wait_for_selector("#rpResults",timeout=90000)
        print("preview",i,round(time.monotonic()-start,2),page.locator("#rpTracing").count(),flush=True)
        plan=page.evaluate("JSON.stringify(map.itinerary.legs.map(l=>[l.a.id,l.route]))")
        page.wait_for_selector("#rpTracing",state="detached",timeout=45000)
        assert page.evaluate("JSON.stringify(map.itinerary.legs.map(l=>[l.a.id,l.route]))") == plan
        paths=page.evaluate("map.itinerary.legs[0].route.segments.filter(s=>map.accessPaths.has(s)).length")
        cached=page.evaluate("caches.open('atlas-streets-v1').then(c=>c.keys()).then(k=>k.length)")
        print("refined",round(time.monotonic()-start,2),"paths",paths,"cached",cached,flush=True)
        assert paths>0 and cached>0
    assert not errors,errors
    # Same page, identical itinerary. A fresh planner invocation must be
    # able to reuse the graph but must not mutate the stored route.
    page.click("[data-dismiss]")
    start=time.monotonic()
    page.evaluate("planner.demo('flight')")
    page.wait_for_selector("#rpResults")
    print("same page",round(time.monotonic()-start,2),flush=True)
    assert page.evaluate("JSON.stringify(map.itinerary.legs.map(l=>[l.a.id,l.route]))") == plan
    assert not errors, errors
    browser.close()
