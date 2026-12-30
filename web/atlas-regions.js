// Approximate commercial districts drawn in longitude/latitude. No administrative meaning.
const districts = [
  ["下北沢","下北泽","世田谷区","shimokitazawa 下北",139.667,35.6613,
    [[139.6619,35.663],[139.665,35.665],[139.669,35.6644],[139.671,35.6612],[139.669,35.657],[139.6659,35.6569],[139.6628,35.6602]]],
  ["秋葉原","秋叶原","千代田区","akihabara akiba 秋叶",139.773,35.699,
    [[139.768,35.699],[139.769,35.703],[139.773,35.703],[139.774,35.701],[139.778,35.701],[139.778,35.696],[139.772,35.695],[139.769,35.696]]],
  ["渋谷","涩谷","渋谷区","shibuya",139.7005,35.6595,
    [[139.692,35.659],[139.696,35.665],[139.701,35.666],[139.706,35.661],[139.704,35.655],[139.698,35.655]]],
  ["池袋","池袋","豊島区","ikebukuro",139.713,35.73,
    [[139.704,35.732],[139.708,35.735],[139.716,35.734],[139.723,35.73],[139.721,35.726],[139.707,35.726]]],
  ["原宿","原宿","渋谷区","harajuku",139.705,35.67,
    [[139.702,35.671],[139.705,35.673],[139.711,35.67],[139.71,35.666],[139.706,35.666],[139.702,35.669]]],
  ["新宿","新宿","新宿区","shinjuku",139.701,35.691,
    [[139.694,35.693],[139.701,35.697],[139.707,35.695],[139.709,35.689],[139.701,35.686],[139.695,35.687]]],
];
const hubs = [
  ...districts,
  ["江の島","江之岛","藤沢市","enoshima 江ノ島",139.48,35.303],
  ["鎌倉高校前","镰仓高校前","鎌倉市","kamakurakokomae 镰仓",139.501,35.306],
  ["大洗","大洗","大洗町","oarai",140.573,36.315],
  ["豊橋","丰桥","豊橋市","toyohashi",137.383,34.763],
  ["宇治","宇治","宇治市","uji",135.806,34.89],
  ["川崎","川崎","川崎市","kawasaki",139.698,35.531],
  ["沼津","沼津","沼津市","numazu",138.86,35.103],
  ["飛騨古川","飞驒古川","飛騨市","飞騨古川 hidafurukawa",137.189,36.236],
];
let region = null, regionRequest = 0, regionIndex = [], regionLoad;
const roman = {東京都:"tokyo",大阪府:"osaka",京都府:"kyoto",北海道:"hokkaido",
  神奈川県:"kanagawa",愛知県:"aichi",横浜市:"yokohama",鎌倉市:"kamakura",名古屋市:"nagoya"};
async function regionData(id) {
  const response = await fetch("/atlas-regions/"+id+".json?v=202601");
  if (!response.ok) throw Error("区域数据暂不可用");
  return response.json();
}
function loadRegions() {
  return regionLoad ||= regionData("index").then(rows => {
    regionIndex = rows.map(r => ({...r, type:"行政区", alias:roman[r.name] || ""}));
    for (const [name,cn,parent,alias,x,y,outline] of hubs) {
      const entry = {name,cn,parent,alias,x,y};
      if (outline) regionIndex.push({...entry,type:"商圈",outline});
      regionIndex.push({...entry,type:"巡礼区"});
    }
    for (const r of regionIndex) {
      r.keys = [r.cn,r.name,r.cn.replace(/[都府县市区町村]$/,""),r.name.replace(/[都府県市区町村]$/,""),...r.alias.split(" ")]
        .filter(Boolean).map(normalizeQuery);
      r.keys.push(r.parent+r.name,r.cn+r.type,r.name+r.type);
    }
    if (mode==="explore" && !filter && $("q").value.trim()) list();
  }).catch(() => { regionLoad = null; });
}
function regionMatches(q) {
  if (!regionLoad) loadRegions();
  const rank = r => r.keys.includes(q) ? 0 : r.keys.some(k=>k.startsWith(q)) ? 1 : 2;
  return q ? regionIndex.filter(r=>r.keys.some(k=>k.includes(q))).sort((a,b)=>rank(a)-rank(b)) : [];
}

// DBSCAN in local metres. Count distinct 15m cells so repeated screenshots
// of one storefront alone cannot qualify as a dense neighbourhood.
function pilgrimageOutline(hub) {
  const sx = 111320*Math.cos(hub.y*Math.PI/180), sy = 111320;
  const cells = new Map();
  for (const {geo:[lat,lng]} of all) {
    const x=(lng-hub.x)*sx, y=(lat-hub.y)*sy;
    if (x*x+y*y < 1500**2) cells.set(Math.round(x/15)+","+Math.round(y/15), {x,y});
  }
  const points = [...cells.values()].sort((a,b)=>a.x*a.x+a.y*a.y-b.x*b.x-b.y*b.y);
  const nearby = p => points.filter(q=>(p.x-q.x)**2+(p.y-q.y)**2<=180**2);
  for (const p of points) {
    if (p.x*p.x+p.y*p.y>650**2) break;
    const seed=nearby(p);
    if (seed.length<4) continue;
    const cluster=new Set(seed);
    for (const q of cluster) {
      const ns=nearby(q);
      if (ns.length>=4) for (const n of ns) cluster.add(n);
    }
    return bufferedContours(cluster).map(ring=>ring.map(([x,y])=>[hub.x+x/sx,hub.y+y/sy]));
  }
  return [];
}

// Trace the union of 115m buffers on a 20m grid. Shared cell edges cancel.
function bufferedContours(cluster) {
  const filled=new Set(), edges=new Map(), stride=1000;
  for (const p of cluster) {
    const cx=Math.round(p.x/20), cy=Math.round(p.y/20);
    for(let i=-6;i<=6;i++) for(let j=-6;j<=6;j++)
      if (i*i+j*j<=33) filled.add((cx+i)*stride+cy+j);
  }
  for (const a of filled) {
    const corners=[a,a+stride,a+stride+1,a+1,a];
    [-1,stride,1,-stride].forEach((d,i)=>{
      if (filled.has(a+d)) return;
      const from=corners[i];
      if (!edges.has(from)) edges.set(from,[]);
      edges.get(from).push(corners[i+1]);
    });
  }
  const rings=[];
  while(edges.size) {
    let a=edges.keys().next().value;
    const start=a, ring=[];
    do {
      const x=Math.round(a/stride);
      ring.push([20*x-10,20*(a-x*stride)-10]);
      const next=edges.get(a);
      if(next.length===1) edges.delete(a);
      a=next.pop();
    } while(a!==start);
    rings.push(ring.map(([x,y],i)=>{
      const prev=ring[(i+ring.length-1)%ring.length], next=ring[(i+1)%ring.length];
      return [(prev[0]+2*x+next[0])/4,(prev[1]+2*y+next[1])/4];
    }));
  }
  return rings;
}

// A latitude index avoids comparing every scene to every coastline segment.
// Even-odd matches the canvas fill rule, including islands and holes.
function prepareRegion(entry, rings) {
  const buckets=new Map(), projected=[];
  let south=90,north=-90,west=180,east=-180;
  for (const ring of rings) {
    let [a,b]=ring.at(-1);
    for (const [x,y] of ring) {
      west=Math.min(west,x); east=Math.max(east,x);
      south=Math.min(south,y); north=Math.max(north,y);
      if (b!==y) {
        const edge=[a,b,x,y];
        for (let k=Math.floor(Math.min(b,y)*100); k<=Math.floor(Math.max(b,y)*100); k++) {
          if (!buckets.has(k)) buckets.set(k,[]);
          buckets.get(k).push(edge);
        }
      }
      a=x; b=y;
    }
    // Bounds are only for drawing. Membership always uses every original edge.
    const points=ring.map(mercator);
    let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity;
    for (const p of points) {
      left=Math.min(left,p.x);
      right=Math.max(right,p.x);
      top=Math.min(top,p.y);
      bottom=Math.max(bottom,p.y);
    }
    projected.push({points,left,right,top,bottom});
  }
  const contains=({geo:[lat,lng]})=>{
    if (lng<west || lng>east || lat<south || lat>north) return false;
    let inside=false;
    for(const [a,b,x,y] of buckets.get(Math.floor(lat*100)) || []) {
      if ((b>lat)!==(y>lat) && lng<a+(lat-b)*(x-a)/(y-b)) inside=!inside;
    }
    return inside;
  };
  return {...entry, projected, contains, bounds:[{geo:[south,west]},{geo:[north,east]}]};
}
// Only administrative boundaries are independent of the current works.
// Keep a small LRU. Never retain the user's camera, query or selections here.
const regionShapes = new Map();
async function openRegion(entry) {
  clearTimeout(searchDetailsTimer);
  ++detailIntent;
  const token=++regionRequest;
  const query=$("q").value;
  $("summary").textContent="正在定位 "+entry.cn+"…";
  try {
    let shape=entry.id && regionShapes.get(entry.id);
    if (!shape) {
      const rings=entry.id ? (await regionData(entry.id)).flat() :
        entry.outline ? [entry.outline] : pilgrimageOutline(entry);
      if (regionRequest!==token) return;
      if (!rings.length) throw Error("附近的独立地标不足，暂时无法生成巡礼区");
      shape=prepareRegion(entry,rings);
    }
    if (entry.id) {
      regionShapes.delete(entry.id);
      regionShapes.set(entry.id,shape);
      if(regionShapes.size>3)regionShapes.delete(regionShapes.keys().next().value);
    }
    const area={...shape};
    const targets=works.filter(w=>w.part && w.points.some(area.contains));
    if (targets.length) await loadDetails(targets);
    if (regionRequest!==token) return;
    area.query=query;
    area.view={center:map.getCenter(),zoom:map.getZoom()};
    closeCard();
    if (choosingPoints()) batch.only=null;
    region=area;
    $("q").value="";
    limit=30;
    $("list").scrollTop=0;
    if (innerWidth<=770) { $("q").blur(); fold(true); }
    draw();
    panel();
    showExtent(area.bounds);
  } catch(err) {
    if (regionRequest===token) { list(); toast(err.message); }
  }
}
function exitRegion() {
  const prev=region;
  switchMode("explore");
  $("q").value=prev.query;
  list();
  map.flyTo(prev.view);
}
function updateRegionStats() {
  if (!region || !$("regionStats")) return;
  const wanted=new Set(state.heart), visited=new Set(state.check);
  let hearts=0,checks=0;
  for (const p of subset) {
    if (wanted.has(p.key)) hearts++;
    if (visited.has(p.key)) checks++;
  }
  $("regionStats").textContent="想去 "+hearts+" · 到访 "+checks;
}
function regionList() {
  const groups=new Map();
  for (const p of subset) {
    if (!groups.has(p.w)) groups.set(p.w,[]);
    groups.get(p.w).push(p);
  }
  $("q").placeholder=choosingPoints()?"搜索其他区域，保留已选地点":region.cn+" · "+region.type+" · "+subset.length+" 地标";
  const source=region.id ?
    '<a target="_blank" rel="noopener" href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html">国土交通省 N03 · 2026 年简化边界 ↗</a>' :
    region.outline ? "手绘商圈 · 估算范围" : "按附近地标密度估算";
  $("summary").innerHTML='<div class="region-info"><b>'+esc(region.cn)+' · '+region.type+
    '</b><button id="exitRegion">退出区域</button><small>'+esc(region.parent)+' · '+source+
    '</small><div>'+groups.size+' 部作品 · '+subset.length+' 个地标 · <span id="regionStats"></span></div></div>';
  updateRegionStats();
  $("exitRegion").onclick=exitRegion;
  groupedRegionRows(groups,region);
  setCandidates(subset.map(p=>p.key));
}
function groupedRegionRows(groups,context) {
  const listMore=comparison?comparisonList:regionList;
  const list=$("list");
  list.replaceChildren();
  if (!groups.size) {
    if (comparison) {
      list.textContent="没有匹配的作品或地点，试试其他关键词。";
      return;
    }
    list.innerHTML='<div class="empty-library"><strong>区域内没有匹配的地标</strong>'+
      (mine?'关闭「只看我的作品」试试。':'试试搜索附近的区域。')+'</div>';
    return;
  }
  const rows=[...groups].sort((a,b)=>b[1].length-a[1].length);
  for(const [work,points] of rows.slice(0,limit)) {
    const group=document.createElement("details");
    group.className="region-work";
    const heading=document.createElement("summary");
    heading.className="row result";
    heading.innerHTML=workBadge({...work,points,city:comparison?work.city:"区内"},true);
    groupPicker(heading,points);
    group.append(heading);
    const content=document.createElement("div");
    function populate() {
      if(content.childElementCount) return;
      const overview=document.createElement("button");
      overview.textContent="查看作品全览 ↗";
      overview.onclick=()=>focusWork(work);
      content.append(overview);
      for(const p of points) {
        const row=document.createElement("button");
        row.className="row result";
        row.innerHTML=sceneContent(p,episode(p));
        row.onclick=()=>selectFromList(p);
        content.append(pointEntry(row,p));
      }
    }
    group.ontoggle=()=>{
      if (!group.isConnected) return;
      if(group.open) populate();
      context.expanded=group.open ? work.id : context.expanded===work.id ? null : context.expanded;
    };
    if(context.expanded===work.id) { populate(); group.open=true; }
    group.name="region-work";
    group.append(content);
    list.append(group);
  }
  if(rows.length>limit) {
    list.insertAdjacentHTML("beforeend",btn("more","加载更多"));
    list.lastChild.onclick=()=>{ limit+=30; listMore(); };
  }
}
