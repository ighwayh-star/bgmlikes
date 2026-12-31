// Application coordinates are [longitude, latitude]. Google uses a 256px
// world at zoom 0, while the atlas thresholds use a 512px world.
const routeColors={taxi:"#8957bd",air:"#7140cf",coach:"#ab3166",ropeway:"#087986",walk:"#00835f",bus:"#d85b09",train:"#1559e8",transit:"#1559e8",
  ferry:"#00869a",drive:"#7943cf",bike:"#087f99",manual:"#657185",gap:"#657185"};
function mercator([lng, lat]) {
  const phi = Math.max(-85.051129, Math.min(85.051129, lat)) * Math.PI / 180;
  return {
    x: lng / 360 + 0.5,
    y: 0.5 - Math.asinh(Math.tan(phi)) / (2 * Math.PI),
  };
}
function geoPoint({x, y}) {
  return {
    lng: (x - 0.5) * 360,
    lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI,
  };
}
function metersPerWorld(y) {
  return 40075017 / Math.cosh(Math.PI * (1 - 2 * y));
}
function loadGoogleMaps(key) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const timeout = setTimeout(() => reject(Error("Google 地图加载超时，请检查网络。")), 20000);
    window.atlasGoogleReady = () => {
      clearTimeout(timeout);
      resolve(google.maps);
    };
    script.onerror = () => {
      clearTimeout(timeout);
      reject(Error("无法连接 Google 地图，请检查网络。"));
    };
    const params = new URLSearchParams({
      key, loading: "async", callback: "atlasGoogleReady", v: "quarterly", language: "zh-CN",
    });
    script.src = "https://maps.googleapis.com/maps/api/js?" + params;
    script.async = true;
    document.head.append(script);
  });
}

// One high-resolution sprite per combination, shared by the map and thumbnails.
const journalSymbols = [
  {bit:1, label:"想去", color:"#e72c69", path:"M12 21C10 19 2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-8 11-10 13Z"},
  {bit:2, label:"已到访", color:"#078560", path:"M2 12L5 9L10 14L19 4L22 7L10 20Z"},
  {bit:4, label:"行程", color:"#7644cd", path:"M4 2H7V3C12 0 16 7 21 3V15C16 19 12 12 7 15V22H4Z"},
];
const journalSprites = new Map();
function journalSprite(mask) {
  if (journalSprites.has(mask)) return journalSprites.get(mask);
  const symbols = journalSymbols.filter(s=>s.bit & mask);
  const width = 20 + 17*(symbols.length-1);
  const canvas = document.createElement("canvas");
  canvas.width = width*3;
  canvas.height = 60;
  const c = canvas.getContext("2d");
  c.scale(3,3);
  symbols.forEach(({color,path},i)=>{
    c.save();
    c.translate(10+i*17,10);
    c.beginPath();
    c.arc(0,0,9,0,2*Math.PI);
    c.fillStyle=color;
    c.fill();
    c.strokeStyle="white";
    c.lineWidth=1.8;
    c.stroke();
    c.scale(.56,.56);
    c.translate(-12,-12);
    c.fillStyle="white";
    c.fill(new Path2D(path));
    c.restore();
  });
  const sprite={canvas,width,label:symbols.map(s=>s.label).join("、"),url:canvas.toDataURL()};
  journalSprites.set(mask,sprite);
  return sprite;
}

// Compare only nearby, visible edges in CSS pixels. Intersections and
// non-shared portions keep their original geographic positions.
function separateRoutes(lines,x,y,w,h,scale) {
  if(lines.length<2)return;
  const grid=new Map(),edges=[];
  function overlap(a,b) {
    const dx=b.x-a.x,dy=b.y-a.y;
    const start=dx*a.u+dy*a.v, dot=a.u*b.u+a.v*b.v;
    const end=start+dot*b.len;
    const lo=Math.max(0,Math.min(start,end)),hi=Math.min(a.len,Math.max(start,end));
    if(hi-lo<Math.min(5,.75*Math.min(a.len,b.len)))return;
    const normal=dy*a.u-dx*a.v, slope=(a.u*b.v-a.v*b.u)/dot;
    const gap=t=>normal+(t-start)*slope;
    if(Math.max(Math.abs(gap(lo)),Math.abs(gap(hi)))>6)return;
    // Parallel tracks with a small existing gap move away from each other.
    const mid=gap((lo+hi)/2);
    const side=Math.abs(mid)>.6?-Math.sign(mid):Math.sign(a.id-b.id);
    a.runs.push({lo,hi,id:b.id,side});
    b.runs.push({lo:((dot>0?lo:hi)-start)/dot,hi:((dot>0?hi:lo)-start)/dot,id:a.id,side:-side*Math.sign(dot)});
  }
  for(const [id,line] of lines.entries()){
    if(!line.mode)continue;
    const list=edges[id]=[];
    for(let j=1;j<line.pts.length;j++){
      const a=line.pts[j-1],b=line.pts[j],ax=x(a),ay=y(a),dx=x(b)-ax,dy=y(b)-ay;
      const len=Math.hypot(dx,dy);
      if(!len)continue;
      const e={id,x:ax,y:ay,u:dx/len,v:dy/len,len,runs:[],a,b};
      list.push(e);
      if(len<.5)continue;
      let lo=0,hi=len;
      for(const [pos,unit,max] of [[ax,e.u,w],[ay,e.v,h]]){
        if(!unit){if(pos< -48||pos>max+48)hi=-1;continue;}
        const p=(-48-pos)/unit,q=(max+48-pos)/unit;
        lo=Math.max(lo,Math.min(p,q));hi=Math.min(hi,Math.max(p,q));
      }
      if(hi<lo)continue;
      const seen=new Set(),cells=new Set();
      for(let t=lo;t<hi+40;t+=40){
        const col=Math.floor((ax+e.u*Math.min(t,hi))/64),row=Math.floor((ay+e.v*Math.min(t,hi))/64);
        const key=row*65536+col;
        if(cells.has(key))continue;
        cells.add(key);
        for(const d of [-65536,0,65536])for(const k of [-1,0,1]){
          for(const other of grid.get(key+d+k)||[]){
            if(other.id===id||seen.has(other))continue;
            seen.add(other);
            if(Math.abs(other.u*e.v-other.v*e.u)<.09)overlap(e,other);
          }
        }
      }
      for(const key of cells){
        if(!grid.has(key))grid.set(key,[]);
        grid.get(key).push(e);
      }
    }
  }
  edges.forEach((list,id)=>{
    if(!list.some(e=>e.runs.length))return;
    const pts=[];
    for(const {a,b,u,v,len,runs} of list){
      if(!runs.length){pts.push(a,b);continue;}
      const cuts=[0,len,...runs.flatMap(r=>[r.lo,r.hi])].sort((a,b)=>a-b);
      for(let i=1;i<cuts.length;i++){
        const l=cuts[i-1],r=cuts[i],mid=(l+r)/2;
        if(r-l<.001)continue;
        const neighbours=new Map(runs.filter(s=>s.lo<=mid&&mid<=s.hi).map(s=>[s.id,s.side]));
        const offset=[...neighbours.values()].reduce((n,k)=>n+k,0)*Math.min(5,18/(neighbours.size||1));
        for(const t of [l,r])pts.push({x:a.x+(t*u-offset*v)/scale,y:a.y+(t*v+offset*u)/scale});
      }
    }
    lines[id].pts=pts;
  });
}

function transitSections(route){
  if(route?.segments)return route.segments;
  if(route?.steps?.length && route.path?.length===route.steps.length+1)
    return route.steps.map((s,i)=>({mode:s.mode,path:route.path.slice(i,i+2)}));
}

function routeTransfers(legs){
  const changes=[];
  for(const {route} of legs){
    const rides=(route?.steps||[]).filter(s=>s.mode!=="walk");
    const sections=transitSections(route)?.filter(s=>s.mode!=="walk");
    for(let i=1;i<rides.length;i++){
      const prev=rides[i-1],step=rides[i];
      const from=sections?.[i-1]?.path.at(-1),to=sections?.[i]?.path[0];
      const name=step.origin||prev.destination||"换乘";
      changes.push({num:changes.length+1,name,step,from,to,exit:prev.destination});
    }
  }
  return changes;
}

function drawTransfers(ctx,changes,occupied,x,y,w,h){
  ctx.font='bold 12px system-ui,sans-serif';
  ctx.textBaseline="middle";
  const project=([lat,lon])=>{const p=mercator([lon,lat]);return [x(p),y(p)];};
  const visible=[];
  for(const change of changes){
    if(!change.to || !change.from)continue;
    const [px,py]=project(change.to),[ax,ay]=project(change.from);
    if(px< -20||py< -20||px>w+20||py>h+20)continue;
    visible.push({...change,px,py});
    for(const [cx,cy] of Math.hypot(px-ax,py-ay)>24?[[ax,ay],[px,py]]:[[px,py]]){
      if(occupied.some(([l,t,r,s])=>cx>=l-10&&cx<=l+r+10&&cy>=t-10&&cy<=t+s+10))continue;
      ctx.beginPath();ctx.arc(cx,cy,10,0,Math.PI*2);
      ctx.lineWidth=4;ctx.strokeStyle="white";ctx.stroke();
      ctx.fillStyle="#ffcc50";ctx.fill();
      ctx.strokeStyle="#283553";ctx.lineWidth=2;ctx.stroke();
      ctx.fillStyle="#172843";ctx.textAlign="center";ctx.fillText("⇄",cx,cy,15);
      occupied.push([cx-10,cy-10,20,20]);
    }
  }
  for(const {px,py,num,name} of visible){
    const title=name.length>11?name.slice(0,10)+"…":name;
    const tag="换"+num,tw=Math.ceil(ctx.measureText(tag).width)+14;
    for(const width of [tw+Math.ceil(ctx.measureText(title).width)+14,tw]){
      const box=[[14,-13],[-14-width,-13],[-width/2,-43],[-width/2,17],[13,-40],[-13-width,-40],[13,14],[-13-width,14],[33,-13],[-33-width,-13],[30,-51],[-30-width,-51],[30,25],[-30-width,25],[30,-83],[-30-width,-83],[30,57],[-30-width,57]]
        .map(([dx,dy])=>[Math.round(px+dx),Math.round(py+dy)])
        .find(([a,b])=>a>=3&&a+width<=w-3&&b>=3&&b+26<=h-3&&!occupied.some(([l,t,r,s])=>a<l+r+3&&a+width+3>l&&b<t+s+3&&b+29>t));
      if(!box)continue;
      const [a,b]=box;
      occupied.push([a,b,width,26]);
      ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(Math.max(a+5,Math.min(px,a+width-5)),Math.max(b+5,Math.min(py,b+21)));
      ctx.strokeStyle="#233451";ctx.lineWidth=1.5;ctx.stroke();
      ctx.beginPath();ctx.roundRect(a,b,width,26,8);
      ctx.fillStyle="#213553";ctx.fill();ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.stroke();
      ctx.textAlign="left";ctx.fillStyle="#ffda74";ctx.fillText(tag,a+7,b+13);
      if(width>tw){ctx.fillStyle="white";ctx.fillText(title,a+tw+2,b+13);}
      break;
    }
  }
}

class AtlasMap {
  constructor(container, api, mapId) {
    this.container = container;
    this.api = api;
    this.points = [];
    this.statuses = new Map();
    this.shots = new Set();
    this.hits = [];
    this.path = [];
    this.markers = new Set();
    this.root = document.createElement("div");
    this.root.className = "atlas-overlay";
    this.canvas = document.createElement("canvas");
    this.root.append(this.canvas);
    this.layers = {dots:true, sites:true, shade:true, route:true};
    this.setStyle(mapId);
    this.observer = new ResizeObserver(() => { this.resize(); this.onResize?.(); });
    this.observer.observe(container);
    for (const event of ["pointerdown", "wheel", "keydown"])
      container.addEventListener(event, () => this.stopFlight(), {capture:true, passive:true});
    // Keep discrete wheel steps quick; let Google handle precision trackpads.
    container.addEventListener("wheel", e => {
      if (e.ctrlKey || !e.deltaY || (!e.deltaMode && Math.abs(e.deltaY) < 80)) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = container.getBoundingClientRect();
      const dx = e.clientX - rect.left - rect.width / 2;
      const dy = e.clientY - rect.top - rect.height / 2;
      const z = this.getZoom();
      const next = Math.min(22, Math.max(1, z - Math.sign(e.deltaY) * 0.37));
      const delta = (2 ** -z - 2 ** -next) / 512;
      const c = this.centerXY();
      this.jumpTo({center:geoPoint({x:c.x+dx*delta, y:c.y+dy*delta}),zoom:next});
    }, {capture:true, passive:false});
  }
  setStyle(mapId) {
    const {api,container} = this;
    if (this.native && mapId === this.mapId) return;
    this.stopFlight();
    // A Google Map ID is immutable. Keep the overlays and switch only the host.
    const camera = this.native ? {
      center:this.getCenter(), zoom:this.native.getZoom(),
    } : {
      center: innerWidth <= 770 ? {lng:139.65,lat:37.6} : {lng:138.75,lat:36.65},
      zoom: innerWidth <= 770 ? 7.25 : 8.35,
    };
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;inset:0";
    container.append(host);
    let next;
    try {
      next = new api.Map(host, {
      ...camera,
      minZoom: 2, maxZoom: 23, tilt: 0, heading: 0,
      renderingType: api.RenderingType.VECTOR, isFractionalZoomEnabled: true,
      tiltInteractionEnabled: false, headingInteractionEnabled: false,
      gestureHandling: "greedy", clickableIcons: false,
      disableDefaultUI: true, zoomControl: true,
      ...(mapId ? { mapId } : {}),
      });
    } catch (error) {
      host.remove();
      throw error;
    }
    if (this.native) {
      this.overlay.setMap(null);
      api.event.clearInstanceListeners(this.native);
      this.host.remove();
    }
    this.host = host;
    this.mapId = mapId;
    this.native = next;
    this.moving = true;
    const owner = this;
    this.overlay = new class extends api.OverlayView {
      onAdd() { this.getPanes().overlayMouseTarget.append(owner.root); }
      draw() { owner.render(); }
      onRemove() { owner.root.remove(); }
    }();
    this.overlay.setMap(this.native);
    this.native.addListener("bounds_changed", () => { this.moving = true; });
    this.native.addListener("idle", () => {
      this.moving = false;
      this.render();
      if (this.flight != null) return;
      this.onIdle?.();
    });
    this.native.addListener("click", e => {
      if (!e.latLng) return;
      const {x,y} = this.project([e.latLng.lng(), e.latLng.lat()]);
      this.selectAt(x,y);
    });
  }
  selectAt(x,y) {
    const hit = this.badges?.findLast(b => x>=b.left && x<=b.right && Math.abs(y-b.y)<=10)
      || this.hits.findLast(h => Math.hypot(h.x-x, h.y-y) <= h.radius + 3);
    this.onSelect?.(hit?.point);
  }
  whenReady(callback) {
    this.api.event.addListenerOnce(this.native, "idle", callback);
  }
  moveCamera(center,zoom) { this.native.moveCamera({center,zoom:zoom+1}); }
  preventHits(element) { this.api.OverlayView.preventMapHitsFrom(element); }
  origin() {
    const center = this.native.getCenter();
    return center && this.overlay.getProjection()?.fromLatLngToDivPixel(center);
  }
  getZoom() { return this.native.getZoom() - 1; }
  setZoom(zoom) { this.stopFlight(); this.native.setZoom(zoom + 1); }
  getCenter() { return this.native.getCenter().toJSON(); }
  centerXY() {
    const {lng,lat} = this.getCenter();
    return mercator([lng,lat]);
  }
  isMoving() { return this.flight != null || !!this.moving; }
  getBounds() {
    const bounds = this.native.getBounds();
    return { contains: ([lng,lat]) => !!bounds?.contains({lng,lat}) };
  }
  project(coords) {
    return this.screenProjector()(mercator(coords));
  }
  screenProjector() {
    const c = this.centerXY(), size = 512 * 2 ** this.getZoom();
    const x = this.container.clientWidth/2, y = this.container.clientHeight/2;
    return p => ({x:(p.x-c.x)*size+x,y:(p.y-c.y)*size+y});
  }
  resize() { this.render(); }
  targetXY({center, zoom = this.getZoom(), offset = [0,0]}) {
    const p = mercator(Array.isArray(center) ? center : [center.lng,center.lat]);
    const size = 512 * 2 ** zoom;
    return {x:p.x-offset[0]/size, y:p.y-offset[1]/size};
  }
  jumpTo(options) {
    this.stopFlight();
    this.moveCamera(geoPoint(this.targetXY(options)), options.zoom ?? this.getZoom());
  }
  stopFlight() {
    if (this.flight == null) return;
    cancelAnimationFrame(this.flight);
    this.flight = null;
    if (!this.moving) this.onIdle?.();
  }
  flyTo(options) {
    this.stopFlight();
    const start = this.centerXY(), end = this.targetXY(options);
    const z0 = this.getZoom(), z1 = options.zoom ?? z0;
    const dx = end.x - start.x - Math.round(end.x - start.x);
    const dy = end.y - start.y;
    const pixels = Math.hypot(dx, dy) * 512 * 2 ** z0;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches ||
        (pixels < 1 && Math.abs(z1-z0) < 0.01)) return this.jumpTo(options);

    // Van Wijk–Nuij camera path, in units of the initial viewport width.
    // Long trips pull back before approaching the destination.
    const d = pixels / Math.max(1, this.container.clientWidth, this.container.clientHeight);
    const ratio = 2 ** (z0-z1);
    const pan = d > 1e-6;
    const r0 = pan ? -Math.asinh((ratio*ratio - 1 + 4*d*d)/(4*d)) : 0;
    const r1 = pan ? -Math.asinh((ratio*ratio - 1 - 4*d*d)/(4*d*ratio)) : 0;
    const duration = Math.min(1150, 360 + 110 * (pan ? r1-r0 : Math.abs(Math.log(ratio))));
    const begin = performance.now();
    const frame = now => {
      const t = Math.max(0, (now-begin)/duration);
      if (t >= 1) {
        this.flight = null;
        this.jumpTo(options);
        if (!this.moving) this.onIdle?.();
        return;
      }
      const ease = t*t*(3-2*t);
      const r = r0 + (r1-r0)*ease;
      const progress = pan ? Math.sinh(r-r0)/(2*d*Math.cosh(r)) : ease;
      const zoom = pan ? z0 + Math.log2(Math.cosh(r)/Math.cosh(r0)) : z0+(z1-z0)*ease;
      this.flight = requestAnimationFrame(frame);
      this.moveCamera(geoPoint({x:start.x+dx*progress, y:start.y+dy*progress}),Math.max(1,zoom));
    };
    this.flight = requestAnimationFrame(frame);
  }
  fit(items, padding, maxZoom) {
    if (!items.length) return;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const item of items) {
      const xy = item.xy || mercator([item.geo[1], item.geo[0]]);
      left = Math.min(left,xy.x); right = Math.max(right,xy.x);
      top = Math.min(top,xy.y); bottom = Math.max(bottom,xy.y);
    }
    const width = Math.max(1,this.container.clientWidth-padding.left-padding.right);
    const height = Math.max(1,this.container.clientHeight-padding.top-padding.bottom);
    const zoom = Math.min(maxZoom,Math.log2(Math.min(width/(right-left),height/(bottom-top))/512));
    const target = {
      center: geoPoint({x:(left+right)/2, y:(top+bottom)/2}),
      zoom: Math.max(1,zoom),
      offset: [(padding.left-padding.right)/2,(padding.top-padding.bottom)/2],
    };
    this.flyTo(target);
  }
  marker(element, coords, anchor = "center", offsetY = 0, screen = null) {
    const marker = {
      xy:mercator(coords), element, offsetY,
      getElement: () => element,
      remove: () => { this.markers.delete(marker); element.remove(); },
    };
    element.style.position = "absolute";
    element.style.transform = "translate(-50%, " + ({center:"-50%",top:"0%",bottom:"-100%"})[anchor] + ")";
    this.preventHits(element);
    this.markers.add(marker);
    const {x,y} = screen || this.project(coords);
    this.position(marker,x,y);
    this.root.append(element);
    return marker;
  }
  position({element,offsetY},x,y) {
    const left = Math.round(x) + "px", top = Math.round(y+offsetY) + "px";
    if (element.style.left !== left) element.style.left = left;
    if (element.style.top !== top) element.style.top = top;
  }
  setPointSource(source) {
    if (this.pointSource !== source) this.windowCache = null;
    this.pointSource = source;
    // Status and batch edits change the winning markers, not their coordinates.
    this.ranksDirty = true;
  }
  // Buffer the view so ordinary camera movement only walks nearby markers.
  // Rebuild on the frame that crosses an edge, including during long flights.
  preparePoints(c, scale, w, h, zoom) {
    const source = this.pointSource;
    if (!source) return;
    const z = Math.floor(zoom), halfW = w/(2*scale), halfH = h/(2*scale);
    // Include the 12px hit margin plus a full grid cell (up to 26px at
    // fractional zoom). An offscreen point can still win an edge cell.
    const prev = this.windowCache, margin = 40/scale;
    const reuse = prev && prev.z === z && prev.count === source.length &&
        Math.abs(c.x-prev.x)+halfW+margin <= prev.dx &&
        Math.abs(c.y-prev.y)+halfH+margin <= prev.dy;
    if (reuse && !this.ranksDirty) return;
    this.ranksDirty = false;
    if (!reuse) {
      const dx = halfW*1.5 + 48/scale, dy = halfH*1.5 + 48/scale;
      this.windowCache = {z,count:source.length,x:c.x,y:c.y,dx,dy};
      this.nearby = source.length <= 200 ? source : source.filter(p =>
        Math.abs(p.xy.x-c.x) <= dx && Math.abs(p.xy.y-c.y) <= dy);
    }
    const nearby = this.nearby;
    if (z >= 16 || source.length <= 200) {
      this.points = nearby;
      return;
    }
    const cells = new Map(), units = 512 * 2 ** z / (z < 10 ? 13 : 10);
    const rank = p => this.picked?.has(p.key) ? 2 :
      this.layers.status && this.statuses.has(p.key) ? 1 : 0;
    for (const p of nearby) {
      // At z15 both coordinates fit in 21 bits, so these keys are exact.
      const key = Math.floor(p.xy.x*units)*2097152 + Math.floor(p.xy.y*units);
      const old = cells.get(key);
      if (!old || rank(p)>rank(old) ||
          (rank(p)===rank(old) && (p.priority||0)>(old.priority||0))) cells.set(key,p);
    }
    this.points = [...cells.values()];
  }
  render() {
    const origin = this.origin();
    if (!origin) return;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    this.root.style.transform = "translate(" + (origin.x-w/2) + "px," + (origin.y-h/2) + "px)";
    const canvas = this.canvas;
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr);
      canvas.height = Math.round(h*dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    const z = this.getZoom(), scale = 512 * 2 ** z, c = this.centerXY();
    this.preparePoints(c,scale,w,h,z);
    const x = p => (p.x-c.x)*scale+w/2;
    const y = p => (p.y-c.y)*scale+h/2;
    const trace = points => {
      ctx.beginPath();
      for (const p of points) ctx.lineTo(x(p),y(p));
    };
    if (this.regionRings) {
      ctx.beginPath();
      for (const ring of this.regionRings) {
        const {left,right,top,bottom,points} = ring;
        if ((left-c.x)*scale > w/2+2 || (right-c.x)*scale < -w/2-2 ||
            (top-c.y)*scale > h/2+2 || (bottom-c.y)*scale < -h/2-2 ||
            Math.max(right-left,bottom-top)*scale < 1) continue;
        let last = points[0];
        ctx.moveTo(x(last),y(last));
        for (let i=1; i<points.length; i++) {
          const p = points[i];
          if (Math.max(Math.abs(p.x-last.x),Math.abs(p.y-last.y))*scale < 0.5) continue;
          ctx.lineTo(x(p),y(p));
          last = p;
        }
        ctx.closePath();
      }
      ctx.fillStyle = "rgba(35,119,235,.105)";
      ctx.fill("evenodd");
      ctx.strokeStyle = "#246bd6";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    if (this.area && this.layers.shade) {
      trace(this.area.ring);
      ctx.closePath();
      ctx.strokeStyle = ctx.fillStyle = this.area.color;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.rect(0,0,w,h);
      ctx.globalAlpha = 0.39;
      ctx.fill("evenodd");
      ctx.globalAlpha = 1;
    }
    const legs=this.layers.route && (this.itinerary?.legs || this.draft);
    if(legs) {
      ctx.save();
      ctx.lineJoin=ctx.lineCap="round";
      const lines=[],stations=[];
      const paint=(path,mode,estimate=false)=>{
        if(!path || path.length<2) return;
        const pts=path.map(([lat,lng])=>mercator([lng,lat]));
        const color=routeColors[mode] || routeColors.gap;
        lines.push({pts,color,mode,estimate});
        if(mode && mode!=="walk") stations.push([pts[0],color],[pts.at(-1),color]);
      };
      const walk=(a,b,road)=>{
        if(!road) {paint([a,b]);return;}
        if(road.offsets[0]>2) paint([a,road.path[0]]);
        paint(road.path,"walk");
        if(road.offsets[1]>2) paint([road.path.at(-1),b]);
      };
      for(const {a,b,route:r} of legs) {
        if(!b) continue;
        const sections=transitSections(r);
        if(sections) {
          for(const s of sections) {
            if(s.mode==="walk" && s.path.length===2) walk(...s.path,this.accessPaths?.get(s));
            else paint(s.path,s.mode,s.estimated);
          }
        } else if(r?.street) walk(a.geo,b.geo,r);
        else paint([a.geo,...(r?.path||[]),b.geo],r?.approx || r?.mode==="manual"?null:r?.mode,r?.estimated);
      }
      separateRoutes(lines,x,y,w,h,scale);
      // White casing beneath every line keeps junctions continuous.
      for(const casing of [true,false]) for(const {pts,color,mode,estimate} of lines) {
        const walk=mode==="walk";
        trace(pts);
        ctx.lineWidth=(walk?6:mode?7:3)+(casing?4:0);
        ctx.strokeStyle=casing?"#fff":color;
        ctx.setLineDash(!mode?[5,8]:walk?[.5,9]:estimate?[20,7]:[]);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // Space direction chevrons by screen distance, even on dense tracks.
      for(const {pts,mode,color} of lines) {
        if(!mode) continue;
        let left=54;
        for(let i=1;i<pts.length;i++) {
          const ax=x(pts[i-1]),ay=y(pts[i-1]),dx=x(pts[i])-ax,dy=y(pts[i])-ay;
          const length=Math.hypot(dx,dy);
          if(!length) continue;
          if(Math.max(ax,ax+dx)<0 || Math.min(ax,ax+dx)>w || Math.max(ay,ay+dy)<0 || Math.min(ay,ay+dy)>h){
            left=((left-length)%108+108)%108;
            continue;
          }
          for(;left<length;left+=108) {
            const px=ax+dx*left/length,py=ay+dy*left/length;
            if(length<12 || px<0 || px>w || py<0 || py>h) continue;
            ctx.save();
            ctx.translate(px,py);ctx.rotate(Math.atan2(dy,dx));
            ctx.beginPath();ctx.moveTo(-3,-4);ctx.lineTo(2,0);ctx.lineTo(-3,4);
            ctx.strokeStyle=color;ctx.lineWidth=5;ctx.stroke();
            ctx.strokeStyle="white";ctx.lineWidth=2.2;ctx.stroke();
            ctx.restore();
          }
          left-=length;
        }
      }
      for(const [pt,color] of stations) {
        ctx.beginPath();ctx.arc(x(pt),y(pt),6,0,2*Math.PI);
        ctx.fillStyle="white";ctx.fill();
        ctx.strokeStyle=color;ctx.lineWidth=3;ctx.stroke();
      }
      ctx.restore();
    }
    this.hits = [];
    const radius = Math.min(8,Math.max(3.3,3.4+z*0.25));
    ctx.lineWidth = z < 8 ? 1.6 : 2.3;
    ctx.strokeStyle = "white";
    const labels = new Set();
    for (const point of this.points) {
      const px = x(point.xy), py = y(point.xy);
      if (px < -12 || px > w+12 || py < -12 || py > h+12) continue;
      if (this.layers.dots) {
        this.hits.push({point,x:px,y:py,radius});
        ctx.beginPath();
        ctx.arc(px,py,radius,0,2*Math.PI);
        ctx.fillStyle = point.color;
        ctx.fill();
        ctx.stroke();
      }
      if (this.layers.sites && z >= 18 && point.site && !labels.has(point.site)) {
        labels.add(point.site);
        ctx.save();
        ctx.font = "13px sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeText(point.site,px,py+28);
        ctx.fillStyle = "#516e8e";
        ctx.fillText(point.site,px,py+28);
        ctx.restore();
      }
    }
    this.badges = [];
    if (this.layers.status && this.statuses.size) {
      // Reserve screen space for each badge without changing any marker coordinates.
      const occupied = new Set();
      for (const hit of this.hits) {
        const key=hit.point.key, mask=this.statuses.get(key);
        if (!mask || this.shots.has(key)) continue;
        const {canvas,width}=journalSprite(mask);
        const left=Math.round(hit.x-width/2), right=left+width;
        const cy=Math.round(hit.y-hit.radius-10);
        const cells=[];
        for(let i=Math.floor(left/10);i<=Math.floor(right/10);i++)
          for(let j=Math.floor((cy-9)/10);j<=Math.floor((cy+9)/10);j++)
            cells.push(i*10000+j);
        if (cells.some(id=>occupied.has(id))) continue;
        for(const id of cells) occupied.add(id);
        ctx.drawImage(canvas,left,cy-10,width,20);
        this.badges.push({point:hit.point,left,right,y:cy,mask});
      }
    }
    if (this.picked?.size) {
      ctx.save();
      for (const hit of this.hits) {
        const {x:cx,y:cy,point} = hit;
        if (!this.picked.has(point.key)) continue;
        ctx.beginPath();
        ctx.arc(cx,cy,10,0,2*Math.PI);
        ctx.fillStyle="#246bd6";
        ctx.strokeStyle="white";
        ctx.lineWidth=2;
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx-5,cy);
        ctx.lineTo(cx-1,cy+4);
        ctx.lineTo(cx+5,cy-4);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (legs?.length) {
      ctx.save();
      ctx.font="800 14px system-ui";
      ctx.textAlign="center";
      ctx.textBaseline="middle";
      const stops=[...new Set(this.itinerary?.path || [...legs.map(l=>l.a),legs.at(-1).b])];
      const occupied=stops.map(({geo:[lat,lng]},i)=>{
        const p=mercator([lng,lat]),r=i>=99?21:17;
        return [x(p)-r,y(p)-r,2*r,2*r];
      });
      ctx.save();
      drawTransfers(ctx,routeTransfers(legs),occupied,x,y,w,h);
      ctx.restore();
      stops.forEach((stop,i)=>{
        const xy=mercator([stop.geo[1],stop.geo[0]]);
        const px=x(xy), py=y(xy), r=i>=99?19:15;
        ctx.beginPath();
        ctx.arc(px,py,r,0,2*Math.PI);
        ctx.shadowColor="rgba(14,33,70,.32)";ctx.shadowBlur=6;ctx.shadowOffsetY=2;
        ctx.fillStyle=i===0?"#e32764":"#142f59";
        ctx.fill();
        ctx.shadowColor="transparent";
        ctx.lineWidth=3;
        ctx.strokeStyle="white";
        ctx.stroke();
        ctx.fillStyle="white";
        ctx.fillText(String(i+1),px,py);
        const hit=stop.items?stop.items[0]:stop;
        if (hit) this.hits.push({point:hit,x:px,y:py,radius:r});
      });
      ctx.restore();
    }
    for (const marker of this.markers) this.position(marker,x(marker.xy),y(marker.xy));
  }
}

if(typeof module!=="undefined") module.exports={separateRoutes,routeTransfers};
