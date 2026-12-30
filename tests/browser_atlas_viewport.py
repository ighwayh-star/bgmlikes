"""Compare buffered markers to a full-dataset pass, including viewport edges."""
from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("https://image.anitabi.cn/**", lambda route: route.abort())
    page.goto("http://127.0.0.1:8793/atlas/japan", wait_until="domcontentloaded")
    page.wait_for_function("ready && map.hits.length", timeout=60000)
    page.evaluate("""() => {
      window.comparePoints = () => {
        const z = Math.floor(map.getZoom()), units = 512 * 2**z / (z < 10 ? 13 : 10);
        const cells = new Map();
        for (const p of subset) {
          const key = Math.floor(p.xy.x*units) + ':' + Math.floor(p.xy.y*units);
          const old = cells.get(key);
          if (!old || (p.priority || 0) > (old.priority || 0)) cells.set(key,p);
        }
        const project = map.screenProjector();
        const visible = (z >= 16 ? subset : [...cells.values()]).filter(p => {
          const {x,y} = project(p.xy);
          return x>=-12 && y>=-12 && x<=map.container.clientWidth+12 && y<=map.container.clientHeight+12;
        });
        if (visible.length !== map.hits.length || visible.some((p,i)=>map.hits[i].point!==p))
          throw Error('Marker mismatch at zoom '+map.getZoom());
        return [map.points.length,visible.length];
      };
    }""")
    for lng, lat, zoom in [(139.71,35.668,7.35), (139.71,35.668,12.1),
                           (139.71,35.668,16.5), (135.5,34.69,12.95), (130.4,33.59,14)]:
        counts = page.evaluate("""([lng,lat,zoom])=>{
          map.jumpTo({center:[lng,lat],zoom});
          const values = [comparePoints()];
          for (const dx of [48, 204, 48, -320]) {
            map.native.panBy([dx,12],{duration:0});
            values.push(comparePoints());
          }
          return values;
        }""", [lng,lat,zoom])
        print(zoom, counts)
    assert not errors, errors
    browser.close()
