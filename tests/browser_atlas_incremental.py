"""Local guest only: count cold, warm, edited and reversed route calculations."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
    page = browser.new_page()
    page.add_init_script("""{
      const send=Worker.prototype.postMessage;
      window.queries=0;
      Worker.prototype.postMessage=function(payload,...rest) {
        if(payload.query) window.queries++;
        return send.call(this,payload,...rest);
      };
    }""")
    page.goto("http://127.0.0.1:8793/atlas/japan",wait_until="domcontentloaded")
    page.wait_for_function("ready && map.hits.length")
    results = page.evaluate("""async()=>{
      const points=[[35.681,139.767],[34.733,135.5],[34.702,135.495],[34.985,135.758]].map(geo=>({geo}));
      const regions=(await hybridBus.catalog()).regions.filter(r=>r.id==="japan");
      const cfg={regions,engine:"local",estimates:true,limit:25,transit:true};
      const signal=new AbortController().signal;
      const run=async(path,limit=25)=>{
        const router=hybridBus.router({...cfg,limit},signal,new Set());
        const count=queries,start=performance.now();
        for(let i=1;i<path.length;i++) {
          await router(points[path[i-1]],points[path[i]],"2026-12-30T09:05:00+09:00");
        }
        return [queries-count,Math.round(performance.now()-start)];
      };
      return [await run([0,1,2]),await run([0,1,2]),await run([0,1,3]),await run([1,0]),await run([0,1],35)];
    }""")
    print("Worker queries / elapsed ms",results)
    assert [x[0] for x in results]==[2,0,1,1,1]
    # Exercise a road-connected short link and an island crossing.
    rides=page.evaluate("""async()=>{
      const rows=[];
      for(const [a,b] of [[[35.2137,135.381555],[35.18298,135.369]],[[35.042869,139.169679],[35.08936,139.07621]]]){
        const t=await planner.taxiLink({geo:a},{geo:b},'2026-12-30T09:05:00+09:00',null,null,new AbortController().signal);
        rows.push(t.map(r=>[r.minutes,r.taxiBudget,r.path.length]));
      }
      return rows;
    }""")
    assert rides[0] and rides[0][0][0]>5 and rides[0][0][1]>=500 and rides[0][0][2]>2 and not rides[1],rides
    print("Taxi test",rides)
    browser.close()
