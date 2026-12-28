"""Use an isolated guest session and stub map. No user data is uploaded."""
import sys
from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as p:
 b=p.chromium.launch(channel="chrome")
 t=b.new_page()
 t.route("**/pilgrimage/map-config",lambda r:r.fulfill(json={"key":"stub","mapId":"stub"}))
 t.route("https://maps.googleapis.com/maps/api/js?*",lambda r:r.fulfill(path=Path("tests/atlas_google_stub.js"),content_type="text/javascript"))
 t.route("https://image.anitabi.cn/**",lambda r:r.abort())
 errors=[]
 t.on("pageerror", lambda e:(errors.append(str(e)),print(e)))
 t.set_default_timeout(5000)
 t.goto(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8793/atlas",wait_until="domcontentloaded")
 t.wait_for_function("ready && regionIndex.length>1900",timeout=20000)
 click=t.click

 t.evaluate("""()=>{
   state.plans.push({name:"京都",ids:[]},{name:"大阪",ids:[all[0].key]});
   card(all[0]);
 }""")
 click("#detail [data-a=route]")
 assert t.is_checked("#tripPicker [data-index='2']")
 t.check("#tripPicker [data-index='1']")
 click("#tripPicker .trip-create")
 t.fill("#tripPicker [name=newTrip]","关西")
 t.locator("#tripPicker").screenshot(path="data/picker-preview.png")
 click("#tripPicker .trip-save")
 assert t.evaluate("plan===0 && state.plans.map(p=>p.ids.length).join()==='0,1,1,1'")
 click("#detail [data-a=route]")
 t.uncheck("#tripPicker [data-index='1']")
 t.keyboard.press("Escape")
 assert t.evaluate("state.plans[1].ids.length===1")
 click("#detail [data-a=route]")
 t.uncheck("#tripPicker [data-index='1']")
 click("#tripPicker .trip-save")
 assert t.evaluate("state.plans.map(p=>p.ids.length).join()==='0,0,1,1' && current===all[0]")
 t.reload(wait_until="domcontentloaded")
 t.wait_for_function("ready",timeout=20000)
 assert t.evaluate("state.plans.map(p=>p.ids.length).join()==='0,0,1,1'")
 click("nav [data-a=route]")
 t.select_option("#plans","2")
 t.locator(".point-more").first.hover()
 click("#pointMenu [data-a=route]")
 t.check("#tripPicker [data-index='1']")
 click("#tripPicker .trip-save")
 assert t.evaluate("plan===2 && state.plans.map(p=>p.ids.length).join()==='0,1,1,1'")
 t.set_viewport_size({"width":360,"height":640})
 t.evaluate("""()=>{
  for(let i=0;i<18;i++)state.plans.push({name:"行程 "+i,ids:[]});
  togglePointAction("route",all[1])
 }""")
 t.fill('#tripPicker [type=search]',"行程 17")
 assert t.locator("#tripPicker label:visible").count()==1
 t.locator("#tripPicker label:visible").click()
 t.fill('#tripPicker [type=search]',"京都")
 t.locator("#tripPicker label:visible").click()
 assert t.evaluate("document.querySelector('#tripPicker .trip-save').getBoundingClientRect().bottom<=640")
 click("#tripPicker .trip-save")
 assert t.evaluate("state.plans.at(-1).ids.includes(all[1].key) && state.plans[1].ids.includes(all[1].key)")
 assert not errors,errors
 print("Trip picker OK")
 b.close()
