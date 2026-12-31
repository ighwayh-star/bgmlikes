"""Run with a local BGMLikes server and CHROME_BINARY if not using Chrome."""
import os, json
from playwright.sync_api import sync_playwright
site=os.environ.get("ATLAS_SITE","http://127.0.0.1:8793")
with sync_playwright() as pw:
    path=os.environ.get("CHROME_BINARY")
    browser=pw.chromium.launch(executable_path=path) if path else pw.chromium.launch(channel="chrome")
    page=browser.new_page(timezone_id="America/Los_Angeles")
    page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(site+"/") else r.abort())
    page.goto(site+"/atlas",wait_until="domcontentloaded")
    page.wait_for_function("typeof hybridBus !== 'undefined'")
    page.evaluate("""async()=>{
      const regions=(await hybridBus.catalog()).regions.filter(r=>r.id==='japan');
      const clients=['local','server'].map(engine=>{
        const cfg={engine,regions,server:true,estimates:true,limit:40};
        const warnings=new Set(), find=hybridBus.router(cfg,new AbortController().signal,warnings);
        return async (a,b,t)=>({routes:await find({geo:a},{geo:b},t),warnings:[...warnings],used:[...cfg.execution]});
      });
      window.compare=([a,b,t])=>Promise.all(clients.map(c=>c(a,b,t)));
    }""")
    port=[34.4565,133.9741]
    taka=[34.35186,134.04977]
    ogi=[34.42199,134.05414]
    light=[34.43362,134.06072]
    village=[34.46074,133.99724]
    def run(t,expected,a=port,b=taka):
        date=t if "T" in t else "2026-12-30T"+t+"+09:00"
        local,server=page.evaluate("q=>window.compare(q)",[a,b,date])
        assert local['used']==['本机'] and server['used']==['服务器'], (local['warnings'],server['warnings'])
        assert not local['warnings'] and not server['warnings']
        assert local['routes']==server['routes'],date
        steps=[s for r in local['routes'][:1] for s in r['steps'] if s.get('sailing')]
        print(json.dumps(dict(departure=date,origin=a,destination=b,matched=True,
            first=[[s["sailing"],s["start"],s["end"],s["wait"]] for s in steps])),flush=True)
        assert [s["sailing"] for s in steps]==expected,date
        assert all(s["start"][17:19]=="00" and s["wait"]>=10 for s in steps)
    for t in ["19:34:59","19:35","19:35:00","2026-12-30T10:35:00Z"]: run(t,["19:45"])
    for t in ["19:35:00.001","19:35:01","19:35:59","23:59:59","2026-12-30T15:00:00Z","2026-12-30T02:35:01-08:00"]: run(t,[])
    for t in ["2026-12-29T23:30:01Z","2026-12-30T23:30:01Z","08:30:01"]: run(t,["09:07"])
    run("08:29:59",["08:40","10:00"],port,ogi)
    run("08:04:00",["08:40","10:00"],village,ogi)
    run("08:04:01",["09:07","12:00"],village,ogi)
    run("16:10:00",["17:00"],light,taka)
    run("16:10:01",[],light,taka)
    browser.close()
