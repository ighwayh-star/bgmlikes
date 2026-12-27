// Only the basemap and camera bindings differ from the production atlas.
const base = "/atlas-japan/";
function resource(name) {
  return new Promise((resolve,reject)=>{
    const css = name.endsWith(".css");
    const el = document.createElement(css ? "link" : "script");
    if (css) {
      el.rel = "stylesheet";
      el.href = base + name;
    } else el.src = base + name;
    el.onload = resolve;
    el.onerror = () => reject(Error("无法加载日本底图资源 " + name));
    document.head.append(el);
  });
}

export async function loadJapan() {
  const [cells] = await Promise.all([
    fetch(base+"coverage.json").then(r=>r.json()),
    ...["maplibre-gl.css","maplibre-gl.js","pmtiles.js","style.js"].map(resource),
  ]);
  const archive = new URL(base+"japan.pmtiles",location.href).href;
  const file = new pmtiles.PMTiles(archive);
  await file.getHeader();
  const protocol = new pmtiles.Protocol();
  protocol.add(file);
  maplibregl.addProtocol("pmtiles", protocol.tile);
  return {JapanMap,archive,cells:new Set(cells.map(([x,y])=>x*2048+y))};
}

class JapanMap extends AtlasMap {
  setStyle(id) {
    if (!this.native) {
      const {style,missing,storeFilter} = makeAtlasStyle(true,this.api.archive);
      this.storeFilter=storeFilter;
      this.host = document.createElement("div");
      this.host.className = "atlas-local";
      this.container.append(this.host);
      const mobile = innerWidth <= 770;
      this.native = new maplibregl.Map({
        container:this.host, style,
        center:mobile ? [139.65,37.6] : [138.75,36.65],
        zoom:mobile ? 6.25 : 7.35,
        maxBounds:[[115,15],[162,52]], minZoom:3, maxZoom:22,
        dragRotate:false, pitchWithRotate:false, maxPitch:0, touchPitch:false,
        renderWorldCopies:false, attributionControl:false,
      });
      const native = this.native;
      native.touchZoomRotate.disableRotation();
      native.addControl(new maplibregl.NavigationControl({showCompass:false}),"bottom-right");
      native.addControl(new maplibregl.AttributionControl({compact:false,
        customAttribution:'<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>'}),"bottom-left");
      // Keep DOM previews outside the native gesture target, as on the Google map.
      native.getCanvasContainer().after(this.root);
      native.on("styleimagemissing",missing);
      native.on("move",()=>{ this.moving=true; this.render(); });
      native.on("moveend",()=>{
        this.moving=false;
        this.render();
        if(this.flight==null)this.onIdle?.();
      });
      native.on("click",({point})=>this.selectAt(point.x,point.y));
      native.on("load",()=>{ this.styleReady=true; this.applyStyle(); });
    }
    this.mapId=id;
    if(this.styleReady)this.applyStyle();
  }
  applyStyle() {
    const detailed=this.mapId==="detailed";
    const minimal=this.mapId==="minimal";
    const native=this.native;
    native.setLayoutProperty("landmarks","visibility",minimal?"none":"visible");
    native.setLayoutProperty("stores","visibility",minimal?"none":"visible");
    native.setFilter("stores",this.storeFilter(detailed));
    native.setLayoutProperty("numbers","visibility",minimal?"none":"visible");
    native.setLayoutProperty("bus-stops","visibility",minimal?"none":"visible");
    native.setLayerZoomRange("bus-stops",detailed?17:18,24);
    native.setLayerZoomRange("stores",detailed?13:15,24);
    native.setLayerZoomRange("numbers",detailed?16:18,24);
    native.setLayoutProperty("stores","text-padding",detailed?2:6);
  }
  whenReady(callback) { this.native.once("load",callback); }
  getZoom() { return this.native.getZoom(); }
  getCenter() { const {lng,lat}=this.native.getCenter(); return {lng,lat}; }
  setZoom(zoom) { this.stopFlight(); this.native.setZoom(zoom); }
  moveCamera(center,zoom) { this.native.jumpTo({center,zoom}); }
  resize() { this.native.resize(); this.render(); }
  origin() { return {x:this.container.clientWidth/2,y:this.container.clientHeight/2}; }
  preventHits() {} // The overlay is a sibling of the map host.
  flyTo(options) {
    const center=options.center;
    if(Array.isArray(center) && !this.covered(mercator(center)) && (options.zoom??0)>=14) {
      toast("此位置在日本底图覆盖范围外");
      return;
    }
    super.flyTo(options);
  }
  covered(xy) {
    return this.api.cells.has(Math.floor(xy.x*2048)*2048+Math.floor(xy.y*2048));
  }
  fit(items,padding,maxZoom) {
    // Bounding-box corners may both be at sea even for a land region.
    if(items===region?.bounds)return super.fit(items,padding,maxZoom);
    const local=items.filter(p=>this.covered(p.xy || mercator([p.geo[1],p.geo[0]])));
    if(local.length)super.fit(local,padding,maxZoom);
    else if(items.length)toast("当前底图仅覆盖日本，其他地区可查看地标详情");
  }
}
