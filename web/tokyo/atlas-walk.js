// Approximate pedestrian graph from the local Protomaps roads layer.
importScripts("pmtiles.js","vector-reader.js");
const archive=new pmtiles.PMTiles(new URL("japan.pmtiles",location.href).href);
const tiles=new Map(), extent=4096;
const project=([lat,lng],n)=>[(lng+180)/360*n,
  (1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*n/2];
const unproject=([x,y],n)=>[Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI,x/n*360-180];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const allowed=new Set("track footway steps sidewalk crossing pedestrian living_street path residential unclassified service tertiary secondary primary tertiary_link secondary_link primary_link".split(" "));
// Cache complete decoded tile payloads, never HTTP 206 responses. A new
// archive ETag automatically invalidates old geometry at the same coordinates.
const cacheReady=self.caches?.open("atlas-streets-v1").catch(()=>null);
async function readTile(z,x,y){
  const tag=(await archive.getHeader()).etag;
  const cache=tag && await cacheReady;
  if(!cache)return archive.getZxy(z,x,y);
  const key=new URL("walk-tile/"+z+"/"+x+"/"+y+"?v="+encodeURIComponent(tag),location.href).href;
  try{
    const hit=await cache.match(key);
    if(hit)return {data:await hit.arrayBuffer()};
  }catch{}
  const tile=await archive.getZxy(z,x,y);
  if(tile?.data)cache.put(key,new Response(tile.data)).then(async()=>{
    const keys=await cache.keys();
    if(keys.length>96)await Promise.all(keys.slice(0,-88).map(k=>cache.delete(k)));
  }).catch(()=>{});
  return tile;
}
const motor=new Set("living_street residential unclassified service tertiary secondary primary tertiary_link secondary_link primary_link trunk trunk_link".split(" "));
async function read(z,x,y,drive) {
  const tile=await readTile(z,x,y);
  const layer=tile && atlasVector.decode(tile.data), edges=[];
  if(!layer) return edges;
  for(let i=0;i<layer.length;i++){
    const f=layer.feature(i), p=f.properties, type=p.kind_detail;
    if(f.type!==2 || ["no","private"].includes(p.access)) continue;
    if(drive ? (!motor.has(type) || ["no","private"].includes(p.motor_vehicle) || p.motorcar==="no")
             : (!allowed.has(type) || ["no","private"].includes(p.foot))) continue;
    const weight=/primary|secondary/.test(type)?1.35:type==="steps"?1.45:type==="service"?1.2:1;
    const direction=drive?String(p.oneway):"";
    const oneWay=direction==="-1"?-1:["yes","true","1"].includes(direction)?1:0;
    for(const line of f.loadGeometry()){
      let prev;
      for(const pt of line){
        const pos=[x*extent+Math.round(pt.x*extent/f.extent),y*extent+Math.round(pt.y*extent/f.extent)];
        if(prev && dist(prev,pos)>0) edges.push([prev,pos,weight,!p.is_bridge && !p.is_tunnel && !p.layer,oneWay]);
        prev=pos;
      }
    }
  }
  return edges;
}
function tile(z,x,y,drive) {
  const k=[z,x,y,drive].join("/");
  if(!tiles.has(k)){
    if(tiles.size>=48) tiles.delete(tiles.keys().next().value);
    tiles.set(k,read(z,x,y,drive).catch(e=>{tiles.delete(k);throw e;}));
  }
  return tiles.get(k);
}
// OSM extracts preserve shared node IDs. Never infer a junction at a
// geometric crossing in these graphs, even if both paths are at ground level.
const packs=new Map();
async function graphFile(name) {
  if(!packs.has(name)){
    if(packs.size>=5)packs.delete(packs.keys().next().value);
    packs.set(name,fetch("/atlas-walk-data/"+name+".json?v=1").then(r=>{
      if(!r.ok)throw Error("missing graph");
      return r.json();
    }).catch(e=>{packs.delete(name);throw e;}));
  }
  return packs.get(name);
}
async function independent(origin,destination,n) {
  const {regions}=await graphFile("index");
  for(const [name,[south,west,north,east]] of regions){
    if(![origin,destination].every(([x,y])=>x>=south && x<=north && y>=west && y<=east))continue;
    const {points,ways}=await graphFile(name);
    const vertices=points.map(([x,y])=>project([x/1e7,y/1e7],n)), edges=[];
    for(const [w,...ids] of ways)for(let i=1;i<ids.length;i++)
      edges.push([vertices[ids[i-1]],vertices[ids[i]],w,false,0]);
    return edges;
  }
}
async function walk(origin,destination,drive=false,diagnostic={}) {
  const z=drive?(await archive.getHeader()).maxZoom:15,n=extent*2**z;
  const a=project(origin,n),b=project(destination,n), scale=40075017*Math.cos(origin[0]*Math.PI/180)/n;
  const d=dist(a,b)*scale;
  const fail=failure=>{diagnostic.failure=failure;return null;};
  if(!Number.isFinite(d) || d>10000 || d<2) return fail("distance");
  const pad=Math.min(600,180+d*.12)/scale;
  if(!drive && typeof fetch==="function"){
    const edges=await independent(origin,destination,n).catch(()=>null);
    if(edges){
      const result=await search(a,b,z,n,scale,d,false,0,0,fail,edges);
      if(result)return {...result,source:"osm"};
      diagnostic.independent=true;
      // Do not reintroduce forbidden links via simplified tiles.
      return null;
    }
    if((await archive.getHeader()).maxZoom!==z)return fail("zoom");
  }
  const first=await search(a,b,z,n,scale,d,drive,pad,24,fail);
  // Mountain switchbacks may leave the first tile rectangle. Retry only
  // when more roads can help, never relax the endpoint snapping radius.
  if(first || drive || !["disconnected","tilelimit"].includes(diagnostic.failure))return first;
  delete diagnostic.failure;
  return search(a,b,z,n,scale,d,drive,1400/scale,64,fail);
}

async function search(a,b,z,n,scale,d,drive,pad,maxTiles,fail,raw){
  const jobs=[];
  if(raw)jobs.push([]);
  else for(let x=Math.floor((Math.min(a[0],b[0])-pad)/extent);x<=Math.floor((Math.max(a[0],b[0])+pad)/extent);x++){
    for(let y=Math.floor((Math.min(a[1],b[1])-pad)/extent);y<=Math.floor((Math.max(a[1],b[1])+pad)/extent);y++){
      if(jobs.length>=maxTiles) return fail("tilelimit");
      jobs.push([x,y]);
    }
  }
  const nodes=new Map();
  function node(pos){
    const key=raw?pos:pos[0]+","+pos[1];
    if(!nodes.has(key)) nodes.set(key,{pos,links:[],cost:Infinity});
    return nodes.get(key);
  }
  // Tiles simplify away junction vertices. Split intersecting ground-level
  // segments, but never infer an intersection at a bridge or tunnel.
  const cells=new Map(),start={pos:a,cost:Infinity,links:[]},end={pos:b,cost:Infinity,links:[]};
  function join(u,v,cost,oneWay=0) {
    if(u===v) return;
    if(oneWay>=0)u.links.push([v,cost]);
    if(oneWay<=0)v.links.push([u,cost]);
  }
  const anchors=[start,end].map(v=>({v,choices:[],best:65/scale}));
  const streets=[];
  for(let i=0;i<jobs.length;i+=4){
    for(const edges of await Promise.all(jobs.slice(i,i+4).map(([x,y])=>raw||tile(z,x,y,drive)))){
      if(maxTiles>24 && streets.length+edges.length>90000)return fail("complexity");
      for(const [p,q,w,ground,oneWay] of edges){
        const dx=q[0]-p[0],dy=q[1]-p[1],len=dist(p,q);
        const points=[[0,node(p)],[1,node(q)]];
        streets.push({points,w,oneWay});
        if(ground) {
          const current={p,dx,dy,points},seen=new Set();
          for(let x=Math.floor(Math.min(p[0],q[0])/180);x<=Math.floor(Math.max(p[0],q[0])/180);x++){
            for(let y=Math.floor(Math.min(p[1],q[1])/180);y<=Math.floor(Math.max(p[1],q[1])/180);y++){
              const key=x*1000000+y;
              if(!cells.has(key)) cells.set(key,[]);
              const list=cells.get(key);
              for(const other of list){
                if(seen.has(other)) continue;
                seen.add(other);
                const det=dx*other.dy-dy*other.dx;
                if(!det) continue;
                const x0=other.p[0]-p[0], y0=other.p[1]-p[1];
                const t=(x0*other.dy-y0*other.dx)/det, u=(x0*dy-y0*dx)/det;
                if(t<0 || t>1 || u<0 || u>1 || ((t===0||t===1)&&(u===0||u===1))) continue;
                const v=node([p[0]+dx*t,p[1]+dy*t]);
                points.push([t,v]);other.points.push([u,v]);
              }
              list.push(current);
            }
          }
        }
        for(const anchor of anchors){
          const [x,y]=anchor.v.pos;
          const t=Math.max(0,Math.min(1,((x-p[0])*dx+(y-p[1])*dy)/(len*len)));
          const pt=[p[0]+dx*t,p[1]+dy*t],off=dist(anchor.v.pos,pt);
          if(off<=anchor.best+12/scale) {
            anchor.best=Math.min(anchor.best,off);
            anchor.choices.push({points,t,pt,off});
          }
        }
      }
    }
  }
  for(const {v,choices,best} of anchors){
    for(const {points,t,pt,off} of choices){
      if(off>Math.min(65/scale,best+12/scale)) continue;
      const snap=node(t===0?points[0][1].pos:t===1?points[1][1].pos:pt);
      points.push([t,snap]);
      join(v,snap,off*3);
    }
    if(!v.links.length) return fail(v===start?"start":"end");
  }
  for(const {points,w,oneWay} of streets){
    points.sort((a,b)=>a[0]-b[0]);
    for(let i=1;i<points.length;i++){
      const a=points[i-1][1],b=points[i][1];
      join(a,b,dist(a.pos,b.pos)*w,oneWay);
    }
  }
  const heap=[];
  function push(v,cost,prev) {
    if(cost>=v.cost) return;
    v.prev=prev; v.cost=cost;
    const score=cost+dist(v.pos,end.pos);
    let i=heap.length;
    while(i && heap[(i-1)>>1].score>score) {
      heap[i]=heap[(i-1)>>1]; i=(i-1)>>1;
    }
    heap[i]={v,score,cost};
  }
  push(start,0);
  while(heap.length){
    const {v,cost}=heap[0],tail=heap.pop();
    if(heap.length){
      let i=0;
      while(2*i+1<heap.length){
        let j=2*i+1;
        if(heap[j+1]?.score<heap[j].score) j++;
        if(heap[j].score>=tail.score) break;
        heap[i]=heap[j]; i=j;
      }
      heap[i]=tail;
    }
    if(cost!==v.cost) continue;
    if(v===end){
      const path=[];
      let length=0;
      for(let cur=end;cur;cur=cur.prev){
        path.push(unproject(cur.pos,n));
        if(cur.prev) length+=dist(cur.pos,cur.prev.pos);
      }
      const meters=Math.round(length*scale);
      if(path.length<4) return fail("snap");
      path.pop();path.shift();
      if(meters>d*4+300) return fail("detour");
      return {meters,path:path.reverse(),offsets:[a,b].map((pt,i)=>Math.round(dist(pt,project(path[i?path.length-1:0],n))*scale))};
    }
    for(const [next,len] of v.links) push(next,cost+len,v);
  }
  return fail("disconnected");
}
self.onmessage=async({data:{id,a,b,drive}})=>{
  try { const diagnostic={}; self.postMessage({id,result:await walk(a,b,drive,diagnostic),diagnostic}); }
  catch { self.postMessage({id,result:null,unavailable:true}); }
};
