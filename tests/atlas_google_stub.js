// Browser test only. No Google requests, no imitation basemap.
class TestMap extends EventTarget {
  constructor(el, opts) {
    super();
    this.el = el;
    this.mapId = opts.mapId;
    this.moveCamera(opts);
  }
  addListener(name, handler) { this.addEventListener(name, handler); }
  moveCamera({center, zoom}) {
    this.center = center;
    this.zoom = zoom;
    this.dispatchEvent(new Event("bounds_changed"));
    requestAnimationFrame(() => {
      this.layer?.draw();
      this.dispatchEvent(new Event("idle"));
    });
  }
  getCenter() { return {toJSON: () => this.center}; }
  getZoom() { return this.zoom; }
  setZoom(zoom) { this.moveCamera({center:this.center,zoom}); }
  getBounds() {
    const c = mercator([this.center.lng,this.center.lat]);
    const size = 256 * 2 ** this.zoom;
    return {contains: ({lng,lat}) => {
      const p = mercator([lng,lat]);
      return Math.abs(p.x-c.x)*size <= this.el.clientWidth/2 &&
        Math.abs(p.y-c.y)*size <= this.el.clientHeight/2;
    }};
  }
}
class TestOverlay {
  setMap(m) { if (!m) { this.m.layer = null; this.onRemove(); return; } this.m=m; m.layer=this; this.onAdd(); }
  getPanes() { return {overlayMouseTarget:this.m.el}; }
  getProjection() {
    return {fromLatLngToDivPixel: () => ({x:this.m.el.clientWidth/2,y:this.m.el.clientHeight/2})};
  }
  static preventMapHitsFrom() {}
}
window.google = {maps: {
  Map: TestMap, OverlayView: TestOverlay, RenderingType:{VECTOR:"VECTOR"},
  event:{clearInstanceListeners:()=>{},addListenerOnce:(m,name,handler)=>m.addEventListener(name,handler,{once:true})},
}};
window.atlasGoogleReady();
