// Application coordinates are [longitude, latitude]. Google uses a 256px
// world at zoom 0, while the atlas thresholds use a 512px world.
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
    const c = this.centerXY(), p = mercator(coords), size = 512 * 2 ** this.getZoom();
    return {x:(p.x-c.x)*size + this.container.clientWidth/2,
      y:(p.y-c.y)*size + this.container.clientHeight/2};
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
  marker(element, coords, anchor = "center", offsetY = 0) {
    const marker = {
      xy:mercator(coords), element, offsetY,
      getElement: () => element,
      remove: () => { this.markers.delete(marker); element.remove(); },
    };
    element.style.position = "absolute";
    element.style.transform = "translate(-50%, " + ({center:"-50%",top:"0%",bottom:"-100%"})[anchor] + ")";
    this.preventHits(element);
    this.markers.add(marker);
    this.root.append(element);
    const {x,y} = this.project(coords);
    this.position(marker,x,y);
    return marker;
  }
  position({element,offsetY},x,y) {
    element.style.left = Math.round(x) + "px";
    element.style.top = Math.round(y+offsetY) + "px";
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
    if (this.layers.route && this.path.length > 1) {
      trace(this.path);
      ctx.strokeStyle = "#da3769";
      ctx.lineWidth = 4;
      ctx.setLineDash([8,4]);
      ctx.stroke();
      ctx.setLineDash([]);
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
    for (const marker of this.markers) this.position(marker,x(marker.xy),y(marker.xy));
  }
}
