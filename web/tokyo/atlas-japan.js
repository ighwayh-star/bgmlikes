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

// Always re-read the header so a new archive
// cannot be paired with stale directories or tiles at the same offsets.
async function openArchive(url,header) {
  await resource("pmtiles.js");
  const source=new pmtiles.FetchSource(url);
  const read=source.getBytes.bind(source);
  let cache, streets;
  try{
    cache=self.caches?.open("atlas-overview-v1").catch(()=>null);
    streets=self.caches?.open("atlas-viewport-v1").catch(()=>null);
  }catch{}
  let budget=20, prefix, writes=0;
  source.getBytes=async(offset,length,signal,etag)=>{
    if(!offset && header){
      const pending=header;
      header=null;
      const first=await pending;
      if(first?.data.byteLength===length){
        prefix=first;
        return first;
      }
    }
    // The opening read already contains the metadata in most Japan archives.
    if(offset && prefix && etag===prefix.etag && offset+length<=prefix.data.byteLength)
      return {data:prefix.data.slice(offset,offset+length),etag};
    if(!offset || !etag || length>524288)return read(offset,length,signal,etag);
    const opening=budget-- > 0;
    const store=await (opening ? cache : streets);
    if(!store)return read(offset,length,signal,etag);
    const key=url+"?v="+encodeURIComponent(etag)+"&range="+offset+"-"+length;
    try{
      const hit=await store.match(key) || await (await (opening ? streets : cache))?.match(key);
      if(hit){
        const data=await hit.arrayBuffer();
        if(data.byteLength===length)return {data,etag};
      }
    }catch{}
    const result=await read(offset,length,signal,etag);
    if(result.etag===etag && result.data.byteLength===length){
      store.put(key,new Response(result.data)).then(async()=>{
        if(!opening && writes++%24)return;
        const keys=await store.keys(), limit=opening ? 48 : 192;
        if(keys.length>limit)await Promise.all(keys.slice(0,-limit).map(k=>store.delete(k)));
      }).catch(()=>{});
    }
    return result;
  };
  const file=new pmtiles.PMTiles(source);
  await file.getHeader();
  warmViewport(file);
  return file;
}

function openingView(){
  return innerWidth<=770 ? {center:[139.65,37.6],zoom:6.25} : {center:[138.75,36.65],zoom:7.35};
}

// Fetch only the center tile while MapLibre is downloading. Hand its
// buffer off once because the worker can transfer its ownership.
function warmViewport(file){
  if(navigator.connection?.saveData)return;
  const {center,zoom}=openingView();
  const z=Math.floor(zoom), count=2**z, pos=mercator(center);
  const x=Math.floor(pos.x*count), y=Math.floor(pos.y*count);
  const read=file.getZxy.bind(file);
  const pending=read(z,x,y).catch(()=>null);
  const expire=setTimeout(()=>{ file.getZxy=read; },30000);
  file.getZxy=async(level,i,j,signal)=>{
    if(level===z && i===x && j===y){
      clearTimeout(expire);
      file.getZxy=read;
      const tile=await pending;
      if(tile!==null)return tile;
    }
    return read(level,i,j,signal);
  };
}

export async function loadJapan(coverage,header) {
  const archive = new URL(base+"japan.pmtiles",location.href).href;
  const [cells,file] = await Promise.all([
    coverage || fetch(base+"coverage.json").then(r=>r.json()),
    openArchive(archive,header),
    ...["maplibre-gl.css","maplibre-gl.js","style.js"].map(resource),
  ]);
  const protocol = new pmtiles.Protocol();
  protocol.add(file);
  maplibregl.addProtocol("pmtiles", protocol.tile);
  return {JapanMap,archive,cells:new Set(cells.map(([x,y])=>x*2048+y))};
}

class JapanMap extends AtlasMap {
  async setSkin(name,season,effects) {
    const next = name === "summer" ? season + ":" + effects : "";
    if ((this.skinKey || "") === next) return;
    this.skinKey = next;
    const revision = this.skinRevision = (this.skinRevision || 0) + 1;
    this.removeSkin?.();
    this.removeSkin = null;
    if (!next) return;
    const [module] = await Promise.all([
      import("./summer-rail.js?v=3"),
      this.styleReady || new Promise(resolve => this.native.once("load",resolve)),
    ]);
    if (this.skinRevision !== revision) return;
    this.removeSkin = module.installSummerRail(this,season,effects);
  }
  setStyle(id) {
    if (!this.native) {
      const {style,missing,storeFilter} = makeAtlasStyle(true,this.api.archive);
      this.storeFilter=storeFilter;
      this.host = document.createElement("div");
      this.host.className = "atlas-local";
      this.container.append(this.host);
      this.native = new maplibregl.Map({
        container:this.host, style,
        ...openingView(),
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
