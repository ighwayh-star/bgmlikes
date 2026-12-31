// Directional departures in local time. These are planning references only.
// The operator's calendar and current sailing status take precedence.
// Representative services only. Times are planning allowances, not departures.
function regionalLinks(net) {
  function link(a,b,mode,name,duration,wait,url,out,back) {
    const i=net.stops.push(a,b)-2;
    for(const [from,to] of [[i,i+1],[i+1,i]])
      net.routes.push({id:"regional",from,to,mode,name,duration,wait,url,departures:from===i?out:back});
  }
  link([37.12321,140.18724,"新白河駅高原口"],[37.2586,140.0601,"British Hills"],"bus",
    "British Hills 接驳车 · 须前一天 17:00 前预约",45,60,"https://www.british-hills.co.jp/temporary/access/");
  link([32.69545,128.85112,"福江港"],[32.82252,128.93899,"奈留港"],"ferry",
    "TAIYO 高速船 · 需核对船班",30,0,"https://goto-ryokyakusen.com/newtaiyo/",
    [585,955],[525,650,860]);
  // Selected reference sailings only. The operator changes schedules for inspections.
  link([35.08936,139.07621,"熱海港"],[35.042869,139.169679,"初島港"],"ferry",
    "初島リゾートライン · 需核对船班",30,0,"https://www.hatsushima.jp/",
    [640,720,780,840,960,1040],[640,680,780,840,880,1000,1070]);
  const parkTrips=Array.from({length:22},(_,i)=>600+i*15);
  link([35.032599,138.893299,"淡島 船のりば"],[35.034237,138.890584,"淡島船乗り場"],"ferry",
    "淡岛渡船 · 需购买园区门票",5,0,"https://marinepark.jp/enjoy/information/",
    parkTrips,[...parkTrips,930,945,960,980]);
  // Selected through services only. Express trips skipping Ogimachi are omitted.
  const village=[36.26176,136.90646,"白川郷"];
  const nouhi="https://www.nouhibus.co.jp/route_bus/shirakawago/";
  link([36.57826,136.64781,"金沢駅西口"],village,"coach","金沢・白川郷 · 需核对预约",85,0,nouhi,
    [490,520,550,580,670,780,800,840,960],[530,625,655,685,740,830,910,955,1050]);
  link(terminals.takayama,village,"coach","高山・白川郷 · 需核对预约",50,0,nouhi,
    [440,470,490,530,575,590,650,680,730,770,790,800,870,980,990],
    [575,605,630,670,700,755,795,810,840,945,995,1045]);
  link([35.42579,138.47247,"下部温泉駅"],[35.57595,138.3011,"奈良田温泉"],"bus",
    "はやかわ乗合バス · 需核对运营日",80,65,"https://www.town.hayakawa.yamanashi.jp/people/taffic.html");
  // Oshima's terminal is selected on the day. Both are conditional alternatives.
  for(const port of [[34.75176,139.35308,"元町港"],[34.78946,139.39196,"岡田港"]])
    link([35.65391,139.76342,"竹芝桟橋"],port,"ferry",
      "東海汽船 高速船 · 当日须确认元町港或岡田港",105,90,"https://www.tokaikisen.co.jp/schedule/");
  const wakkanai=[45.41519,141.6832,"稚内港"];
  link(wakkanai,[45.29911,141.04669,"香深港"],"ferry","礼文岛渡轮",115,75,"https://heartlandferry.jp/chinese/");
  link(wakkanai,[45.24134,141.22783,"鴛泊港"],"ferry","利尻岛渡轮",100,75,"https://heartlandferry.jp/chinese/");
  const ishigaki=[24.336,124.155,"石垣港"];
  link(terminals.ISG,ishigaki,"bus","石垣机场巴士",35,20,"https://ishigaki-airport.co.jp/access/bus-taxi/index.html");
  link(ishigaki,[24.336,124.094,"竹富港"],"ferry","竹富岛高速船",20,25,"https://aneikankou.co.jp/timetable/detail/3");
  link([34.31137,132.30435,"宮島口"],[34.302,132.322,"宮島"],"ferry","宮島渡輪",10,15,"https://jr-miyajimaferry.co.jp/timetable/");
  link([31.59828,130.56225,"鹿児島港"],[31.59289,130.5999,"桜島港"],"ferry","桜島渡輪",15,15,"https://www.city.kagoshima.lg.jp/sakurajima-ferry/howtouse/hajimete.html");
  link([37.92903,139.06223,"新潟港"],[38.08183,138.43767,"両津港"],"ferry","佐渡汽船 · 汽车渡轮",150,60,"https://www.sadokisen.co.jp/reservation/timetables/");
  link([40.84659,140.71636,"青森港"],[41.817,140.714,"函館港"],"ferry","津軽海峡渡輪",220,75,"https://www.tsugarukaikyo.co.jp/service/timetable/hakodate-aomori/");
  link([35.24669,139.0347,"早雲山"],[35.23781,138.99567,"桃源台"],"ropeway","箱根空中缆车 · 大涌谷换乘",30,15,"https://www.hakonenavi.jp/transportation/hakone-ropeway/");
  link([34.21897,134.01812,"高松空港"],[34.35056,134.04533,"高松駅"],"bus","高松机场巴士",45,20,"https://takamatsu-airport.com/access/takamatsu/");
}

const terminals={
  MYE:[34.07264,139.55817,"三宅岛机场"],RJTF:[35.6727,139.52963,"调布飞行场"],
  FUJ:[32.66838,128.8378,"五岛福江"],ISG:[24.39125,124.24665,"石垣机场"],HND:[35.5498,139.78602,"羽田"],CTS:[42.78754,141.68079,"新千岁"],
  NRT:[35.76573,140.3863,"成田"],KIX:[34.4359,135.2432,"关西"],
  ITM:[34.79121,135.44212,"大阪伊丹"],NGO:[34.8599,136.81598,"中部"],
  OKA:[26.20666,127.65229,"那霸"],SDJ:[38.13728,140.92976,"仙台"],
  FUK:[33.59737,130.44797,"福冈"],KMI:[31.87248,131.43958,"宫崎"],
  YGJ:[35.50199,133.24789,"米子"],TAK:[34.21897,134.01812,"高松"],
  shinjuku:[35.68924,139.70107,"新宿高速巴士总站"],fuji:[35.4982,138.7688,"河口湖站"],
  matsumoto:[36.2302,137.9669,"松本站"],takayama:[36.1417,137.2522,"高山巴士中心"],
  tokyo:[35.6802,139.769,"东京站"],nagoya:[35.171,136.881,"名古屋站"],
  osaka:[34.703,135.495,"大阪站"]
};
const corridors={
  air:[["RJTF","MYE",50],["FUK","FUJ",50],["HND","ISG",200],["OKA","ISG",65],["HND","CTS",100],["HND","ITM",75],["HND","KIX",85],["HND","OKA",175],
    ["HND","FUK",115],["HND","KMI",110],["HND","YGJ",85],["HND","TAK",85],
    ["NRT","CTS",105],["NRT","FUK",125],["NRT","OKA",185],["ITM","CTS",115],
    ["ITM","OKA",135],["ITM","SDJ",80],["NGO","CTS",110],["NGO","FUK",85],
    ["NGO","OKA",140],["FUK","OKA",105],["FUK","CTS",145],["SDJ","CTS",75]],
  coach:[["shinjuku","fuji",110],["shinjuku","matsumoto",200],["shinjuku","takayama",340],
    ["tokyo","nagoya",350],["tokyo","osaka",520]]
};

function setoNetwork() {
  const stops=[
    [34.4565,133.9741,"宮浦港（直島）"],[34.46074,133.99724,"農協前（本村）"],
    [34.35186,134.04977,"高松港"],[34.42199,134.05414,"男木港"],
    [34.4909,133.9537,"宇野港"],[34.43362,134.06072,"男木島灯台"],
    [34.3903,134.061,"女木港"]
  ];
  const routes=[];
  const shikoku="https://shikokukisen.com/";
  function pair(a,b,name,operator,url,minutes,out,back,fare,via=[]) {
    const parse=s=>s.split(" ").map(t=>Math.floor(+t/100)*60+(+t%100));
    for(const reverse of [false,true]) routes.push({
      name,operator,url,fare,from:reverse?b:a,to:reverse?a:b,mode:"ferry",
      duration:minutes[+reverse],departures:parse(reverse?back:out),via
    });
  }
  pair(0,2,"直島・高松 フェリー","四国汽船",shikoku+"takamatsu-miyanoura-ferry-unko/",
    [60,50],"700 907 1130 1420 1700","812 1014 1240 1535 1805",680);
  pair(0,2,"直島・高松 高速船","四国汽船",shikoku+"takamatsu-miyanoura-express-unko/",
    [30,30],"645 840 1945","720 920 2030",1590);
  pair(0,4,"直島・宇野 フェリー","四国汽船",shikoku+"uno-miyanoura-ferry-unko/",
    [20,20],"600 640 750 852 952 1110 1245 1455 1602 1635 1735 1902 2025",
    "610 630 720 822 922 1100 1215 1425 1530 1630 1705 1853 2025",370);
  const meon=["雌雄島海運","https://meon.co.jp/access"];
  const fromCity="800 1000 1200 1400 1600 1810", fromOgi="700 900 1100 1300 1500 1700";
  pair(2,3,"めおん · 経由女木島",...meon,[40,40],fromCity,fromOgi,510,[stops[6].slice(0,2)]);
  pair(2,6,"めおん · 女木島",...meon,[20,20],fromCity,"720 920 1120 1320 1520 1720",370);
  pair(6,3,"めおん · 男木島",...meon,[20,20],"820 1020 1220 1420 1620 1830",fromOgi,240);
  for(const reverse of [false,true]){
    routes.push({mode:"bus",name:"直島町営バス",operator:"直島町",url:"https://naoshima.net/ja/access/access_from/",
      from:reverse?1:0,to:reverse?0:1,duration:9,wait:15,fare:100});
    routes.push({mode:"bike",name:"男木岛电动自行车（需自租）",operator:"男木島",
      url:"https://www.my-kagawa.jp/shimatabi/feature/art/ogijima",
      from:reverse?5:3,to:reverse?3:5,duration:15,wait:5});
  }
  return {stops,routes};
}

// Static MLIT topology. Service directions, running times and waits are estimates.
function kantoNetwork(feeds,footpaths=[]) {
  const stops=[], lines=[], adjacent=[], grid=new Map();
  const cell=p=>[Math.floor(p[0]*111195/300),Math.floor(p[1]*90300/300)];
  const national=feeds.some(f=>f.id==="japanrail");
  const distance=(a,b)=>Math.hypot((a[0]-b[0])*111195,
    (a[1]-b[1])*(national?111195*Math.cos((a[0]+b[0])*Math.PI/360):90300));
  const names={"東京臨海新交通臨海線":"ゆりかもめ","臨海副都心線":"りんかい線","常磐新線":"つくばエクスプレス"};
  for (const f of feeds) {
    const start=stops.length, offset=lines.length;
    for (const p of f.stops) {
      const [x,y]=cell(p), key=x*100000+y;
      if (!grid.has(key)) grid.set(key,[]);
      grid.get(key).push(stops.length);
      stops.push(p);
      adjacent.push([]);
    }
    for (const [operator,name] of f.routes) {
      const bus=f.mode==="bus", slow=/鋼索|ケーブル/.test(name);
      const highSpeed=f.mode==="train" && name.includes("新幹線");
      const speed=highSpeed?(/のぞみ|はやぶさ/.test(name)?222:name.includes("かがやき")?188:165):operator==="東京BRT"?23:bus?19:slow?10:/快速|急行|特急|湘南新宿|上野東京/.test(name)?75:
        /モノレール|新交通|舎人|荒川|世田谷|江ノ島電鉄|ライトレール/.test(name)?27:
        /地下鉄|交通局|^東京都$/.test(operator)?40:55;
      lines.push({operator,name:names[name]||name.replace(/^\d+号線(?=.)/,""),
        speed,highSpeed,wait:f.mode==="ferry"?35:highSpeed?20:bus?9:slow?15:7,mode:f.mode,id:f.id});
    }
    for (const [l,a,b,m,path] of f.edges) {
      const line=l+offset, info=lines[line];
      const duration=info.mode==="ferry"?40:m*.06/info.speed+(info.highSpeed?2:0)+(info.mode==="bus" ? .28 : .55);
      adjacent[start+a].push({meters:m,line,to:start+b,duration,path});
      adjacent[start+b].push({meters:m,line,to:start+a,duration,path:path?.slice().reverse()});
    }
  }
  const seto=setoNetwork(),base=stops.length,pricedStops=new Set();
  if(national) {
    regionalLinks(seto);
    for(const p of seto.stops) {
      const [x,y]=cell(p),key=x*100000+y;
      if(!grid.has(key)) grid.set(key,[]);
      grid.get(key).push(stops.length);
      stops.push(p);
      adjacent.push([]);
    }
    for(const service of seto.routes){
      const line=lines.length;
      lines.push({id:"seto",...service});
      if(service.fare!=null) {
        pricedStops.add(base+service.from);
        pricedStops.add(base+service.to);
      }
      adjacent[base+service.from].push({line,to:base+service.to,duration:service.duration,path:service.via});
    }
  }
  function nearby(p,r) {
    const [x,y]=cell(p), span=Math.ceil((national?1.18:1)*r/300), hits=[];
    for(let i=x-span;i<=x+span;i++) for(let j=y-span;j<=y+span;j++) {
      const list=grid.get(i*100000+j);
      if (!list) continue;
      for(const id of list) {
        const d=distance(p,stops[id]);
        if(d<=r) hits.push([id,d]);
      }
    }
    return hits;
  }
  // The strait is narrower than the transfer radius. Keep both shores separate.
  function park([lat,lon]) {
    if(lat>34.66 && lat<34.81 && lon>139.33 && lon<139.46)return "oshima";
    if(lat>35.028 && lat<35.039 && lon>138.883 && lon<138.8915)return "awashima";
    if(lat>=34.373 && lat<=34.408 && lon>=134.035 && lon<=134.076)return "megi";
    if(lat>=34.414 && lat<=34.437 && lon>=134.048 && lon<=134.069)return "ogi";
    if(lat>=34.435 && lat<=34.477 && lon>=133.963 && lon<=134.01)return "nao";
    if(lat>35.03 && lat<35.055 && lon>139.15 && lon<139.19)return "hatsu";
    return "";
  }
  // A compact hub index belonging to the loaded revision and its prefecture shards.
  // Only materialize transfer lists for visited hubs. Reuse them across queries.
  const LOCAL=0, RAIL=1, TRUNK=2, PORT=3;
  const tier=new Uint8Array(stops.length), interchange=new Map();
  const terminalNames=new Set(Object.values(terminals).map(p=>p[2]));
  for(let id=0;id<stops.length;id++) {
    for(const e of adjacent[id]) {
      const s=lines[e.line];
      const rank=s.mode==="ferry" || /空港/.test(stops[id][2]) ? PORT :
        s.highSpeed || s.mode==="coach" || terminalNames.has(stops[id][2]) ? TRUNK :
        s.mode==="train" ? RAIL : LOCAL;
      tier[id]=Math.max(tier[id],rank);
    }
  }
  // Index verified interchanges by coordinates so prefecture shard order
  // never leaks into a precomputed stop identifier.
  const indexed=new Map();
  function exact(p){
    return nearby(p,1).filter(([i])=>adjacent[i].length && park(p)===park(stops[i])).map(([i])=>i);
  }
  for(const [a,b,meters] of footpaths){
    const left=exact(a),right=exact(b);
    for(const x of left)for(const y of right){
      if(park(stops[x])!==park(stops[y]))continue;
      for(const [u,v] of [[x,y],[y,x]]){
        if(!indexed.has(u))indexed.set(u,new Map());
        indexed.get(u).set(v,meters);
      }
    }
  }
  function connections(id) {
    if(interchange.has(id))return interchange.get(id);
    const list=nearby(stops[id],550).filter(([next,d])=>park(stops[id])===park(stops[next]) &&
      (d<=300 || stops[id][2]===stops[next][2] ||
      (id===base+2 && stops[next][2]==="高松") || (next===base+2 && stops[id][2]==="高松")))
      .sort(([a],[b])=>tier[b]-tier[a]);
    if(indexed.has(id)){
      const known=indexed.get(id);
      for(let i=list.length-1;i>=0;i--)if(known.has(list[i][0]))list.splice(i,1);
      for(const [next,meters] of known)list.push([next,meters*.8,true]);
    }
    if(interchange.size<6000)interchange.set(id,list);
    return list;
  }
  function access(p,limit,single=limit,verified=[]) {
    const candidates=nearby(p,Math.min(1600,limit*64,single*64)).filter(([i])=>park(p)===park(stops[i]));
    // The trail to the lighthouse takes longer than the straight-line port estimate.
    const lighthouse=national && distance(p,stops[base+5])<120;
    const hits=candidates.filter(([id,d])=>
      !(lighthouse && id===base+3) && adjacent[id].length && (d<=700 || tier[id]>=RAIL));
    if(lighthouse && Math.min(limit,single)>=40) hits.push([base+3,40*64]);
    // In rural areas a bus stop may be the only walkable connection.
    if(national && !hits.length)hits.push(...candidates.filter(([id])=>
      adjacent[id].some(e=>lines[e.line].mode==="bus")));
    if(verified.length){
      const costs=new Map(hits);
      for(const {geo,minutes} of verified){
        if(minutes>Math.min(limit,single) || park(geo)!==park(p) || distance(p,geo)>minutes*81)continue;
        for(const id of exact(geo))costs.set(id,minutes*64);
      }
      return [...costs];
    }
    return hits;
  }
  // Adult paper fares. Network edge lengths approximate billed distance.
  function metroFare(info,meters) {
    if(info.mode!=="train" || !(meters>0))return null;
    const bands=info.operator==="東京地下鉄"?[[6,180],[11,210],[19,260],[27,300],[40,330]]:
      /^(東京都|東京都交通局)$/.test(info.operator) && /^(浅草|三田|新宿|大江戸)線$/.test(info.name)?
      [[4,180],[9,220],[15,280],[21,330],[27,380],[46,430]]:[];
    return bands.find(([km])=>meters<=km*1000)?.[1]??null;
  }
  function ground(query,extended=false,diagnostic,full=false,fareBelow=null,comfort=false) {
    const {origin,destination,departure,estimates,walkLimit=60,islandBike=false}=query;
    const epoch=Date.parse(departure)+9*3600000;
    const local=new Date(epoch), hour=local.getUTCHours()+local.getUTCMinutes()/60;
    if(!estimates || !Number.isFinite(epoch) || hour<5 || hour>=23.5) return [];
    const offset=local.getUTCSeconds()*1000+local.getUTCMilliseconds();
    const startMinute=local.getUTCHours()*60+local.getUTCMinutes();
    const single=query.singleWalkLimit || walkLimit;
    const exits=new Map(access(destination,walkLimit,single,query.exitStops));
    if(!exits.size) return [];
    const entries=access(origin,walkLimit,single,query.entryStops);
    if(!entries.length)return [];
    const exitMin=Math.min(...Array.from(exits.values(),d=>Math.ceil(d/64)));
    if(entries.every(([,d])=>Math.ceil(d/64)+exitMin>walkLimit))return [];
    const weekday=local.getUTCDay()%6!==0;
    // Intercity searches use local buses as first/last-mile feeders.
    const tripDistance=distance(origin,destination);
    const intercity=tripDistance>35000;
    // A station outside the local search radius can still have a direct
    // bus to a walkable stop. Keep those lines eligible at the station.
    const guided=national && !full && tripDistance>6000;
    const arrivalBuses=new Set(),initialBuses=new Set();
    if(guided)for(const [id] of entries)for(const e of adjacent[id])
      if(lines[e.line].mode==="bus")initialBuses.add(e.line);
    if(intercity || guided) for(const [id,d] of exits) {
      if(Math.ceil(d/64)>walkLimit) continue;
      for(const {line} of adjacent[id])
        if(lines[line].mode==="bus") arrivalBuses.add(line);
    }
    // Partition bus lines by endpoints. Include a second feeder layer around
    // each access line, retaining rail/express/port links between partitions.
    const feederLines=new Set();
    if(national && query.expanded && intercity && guided){
      for(const point of [origin,destination]){
        for(const [id] of nearby(point,2200)){
          if(tier[id]>=RAIL || adjacent[id].length>=3)
            for(const e of adjacent[id])if(lines[e.line].mode==="bus")feederLines.add(e.line);
        }
      }
    }
    const islandLeg=national && [origin,destination].some(p=>distance(p,seto.stops[0])<15000);
    const limit=national && (intercity || islandLeg) ? 720 : 360;
    const heap=[], labels=new Map(), deferred=[];
    // Rural feeders at both ends can require two additional rides.
    const deep=national && query.expanded && intercity;
    const maxRides=deep ? (guided?8:10) : intercity && islandLeg ? 8 : extended || (guided && intercity) ? 7 : 5;
    let hitRideLimit=false;
    let expanded=false;
    let offered=0;
    let best=Infinity, bestScore=Infinity, goal, prefix;
    const multi=national && !query.feeder && query.expanded && !comfort && fareBelow==null && !islandLeg;
    const goals=[];
    const slack=multi?(intercity?12:20):0;
    const penalty=(walk,rides)=>comfort?walk*3+Math.max(0,rides-1)*24:0;
    let remaining=tripDistance*.5;
    // Keep alternative arrivals with fewer transfers or less walking.
    function offer(id,line,time,walk,rides,prev,edge) {
      const score=time+penalty(walk,rides)+distance(stops[id],destination)/(guided && !intercity?1450:national?3900:2850);
      if(score>=bestScore+slack || time>limit || walk+exitMin>walkLimit) return;
      // A cheaper connection may reach a shared transfer later. Only the
      // supplemental searches on the small priced network track paid fares.
      let fare=0;
      if(multi && prev){
        fare=prev.fare;
        if(line>=0 && prev.line!==line){
          const price=lines[line].fare;
          fare=price==null?Infinity:fare+price;
        }
      }
      if(fareBelow!=null) {
        if(!pricedStops.has(id)) return;
        fare=prev?.fare??0;
        if(line>=0 && prev.line!==line) {
          const price=lines[line].fare;
          if(price==null) return;
          fare+=price;
          if(fare>=fareBelow) return;
        }
      }
      const key=id*(lines.length+1)+line+1, bucket=labels.get(key)||[];
      if(bucket.some(a=>a.time<=time && a.walk<=walk && a.rides<=rides && ((!multi && fareBelow==null) || a.fare<=fare))) return;
      for(let i=bucket.length-1;i>=0;i--) {
        const a=bucket[i];
        if(time<=a.time && walk<=a.walk && rides<=a.rides && ((!multi && fareBelow==null) || fare<=a.fare)) {
          a.dead=true;
          bucket.splice(i,1);
        }
      }
      offered++;
      const item={id,line,time,walk,rides,prev,edge,score};
      if(multi || fareBelow!=null) item.fare=fare;
      bucket.push(item);
      labels.set(key,bucket);
      enqueue(item);
    }
    function enqueue(item) {
      const {score}=item;
      let i=heap.length;
      while(i && heap[(i-1)>>1].score>score) {
        heap[i]=heap[(i-1)>>1];
        i=(i-1)>>1;
      }
      heap[i]=item;
    }
    function pop() {
      const first=heap[0], last=heap.pop();
      if(heap.length) {
        let i=0;
        while(2*i+1<heap.length) {
          let j=i*2+1;
          if(heap[j+1]?.score<heap[j].score) j++;
          if(heap[j].score>=last.score) break;
          heap[i]=heap[j];
          i=j;
        }
        heap[i]=last;
      }
      return first;
    }
    // Only check completed Seto trips. Do not prune intermediate states
    // or reorder equal-time arrivals on unrelated journeys.
    function returnsToBoardingStop(a) {
      if(lines[a.line].id!=="seto" || a.rides<2) return false;
      let first=a;
      while(first.prev) first=first.prev;
      return first.id===a.id;
    }
    for(const [id,d] of entries) offer(id,-1,Math.ceil(d/64),Math.ceil(d/64),0);
    const stateBudget=deep && guided?65000:145000;
    while(offered<stateBudget) {
      // Reuse the settled rail/feeder search. Only revisit boarding states
      // with untried bus edges, retaining their walk, time and ride budgets.
      if(!heap.length && !goal && deferred.length) {
        expanded=true;
        for(const state of deferred) if(!state.dead) enqueue(state);
        deferred.length=0;
      }
      if(!heap.length || heap[0].score>=bestScore+slack) break;
      const a=pop();
      if(a.dead) continue;
      const {id,line,time,walk,rides}=a;
      if(diagnostic && line>=0 && tier[id]>=RAIL && (tier[id]===PORT || adjacent[id].length>2)) {
        const left=distance(stops[id],destination);
        if(left<remaining){remaining=left;prefix=a;}
      }
      const exit=Math.ceil(exits.get(id)/64);
      if(line>=0 && walk+exit<=walkLimit && !returnsToBoardingStop(a)) {
        const value=time+exit+penalty(walk+exit,rides);
        if(value<bestScore){
          best=time+exit;
          bestScore=value;
          goal=a;
        }
        if(multi && value<=bestScore+slack && goals.length<48)goals.push(a);
      }
      const deferBus=intercity && !expanded && line<0 &&
        distance(origin,stops[id])>5000 && distance(destination,stops[id])>5000;
      let pending=false;
      for(const e of adjacent[id]) {
        const service=lines[e.line];
        if(service.mode==="coach" && !query.coach)continue;
        if(service.name.startsWith("東海汽船") && ![origin,destination].some(p=>park(p)==="oshima"))continue;
        // First pass: access line → rail / long-distance services → exit line.
        // Do not truncate a ride already in progress.
        if(guided && line<0 && service.mode==="bus" && service.id!=="seto" &&
           service.id!=="regional" && !arrivalBuses.has(e.line) && !initialBuses.has(e.line) && !feederLines.has(e.line))continue;
        if(service.mode==="bike" && !islandBike) continue;
        if(!guided && intercity && line<0 && service.mode==="bus" && service.id!=="seto" && service.id!=="regional" &&
            !arrivalBuses.has(e.line)) {
          // A final bus must reach a walkable exit without another transfer.
          if(rides+1===maxRides) continue;
          if(deferBus) { pending=true; continue; }
        }
        if(line>=0 && line!==e.line) continue;
        let wait=0;
        if(line<0) {
          const now=startMinute+time;
          wait=service.wait;
          if(service.departures) {
            // Compare in milliseconds, including feeder time. A scheduled
            // sailing starts on the minute even for sub-minute requests.
            const ready=(startMinute+10)*60000+offset+Math.round(time*60000);
            const departure=service.departures.find(t=>t*60000>=ready);
            if(departure===undefined) {
              if(diagnostic && service.mode==="ferry" && (park(stops[e.to])===park(destination) && park(destination) ||
                  park(stops[id])===park(origin) && park(origin))) {
                diagnostic.missedBoat=stops[id][2]+" → "+stops[e.to][2]+" 已错过参考末班或不足 10 分钟登船";
              }
              continue;
            }
            wait=departure-now-offset/60000;
          }
          // Allow an early passenger to wait for the reference service window.
          if(!service.departures && service.mode!=="bike"){
            const opens=
              service.name.startsWith("東海汽船")?480:
              service.id==="regional" || (service.id==="seto" && service.mode==="bus")?420:
              service.id==="kantoferry"?378:0;
            wait=Math.max(wait,opens-now);
          }
          const board=(now+wait)/60;
          if(service.id==="seto" && service.mode==="bus" && (board<7 || board>18.5)) continue;
          if(service.id==="seto" && service.mode==="bike" && (board<8 || board>17)) continue;
          if(service.name.startsWith("東海汽船") && (board<8 || board>16))continue;
          if(service.id==="regional" && (board<7 || board>(service.mode==="ropeway"?16:19))) continue;
          if(board>=24 || (service.id==="kantoferry" && (board<6.3 || board>19.5))) continue;
        }
        if(!weekday && lines[e.line].name.includes("平日")) continue;

        offer(e.to,e.line,time+wait+e.duration,walk,rides+(line<0?1:0),a,e);
      }
      if(pending) deferred.push(a);
      if(line>=0 && rides===maxRides) hitRideLimit=true;
      if(line<0 || rides>=maxRides || time+7>=bestScore+slack) continue;
      for(const [next,d,indexedWalk] of connections(id)) {
        if(!adjacent[next].some(e=>e.line!==line)) continue;
        const minutes=Math.ceil(d/64);
        if(minutes>single)continue;
        const buffer=/^(新宿|東京|渋谷|池袋|横浜)$/.test(stops[id][2])?5:2;
        offer(next,-1,time+minutes+buffer,walk+minutes,rides,a,indexedWalk?{indexedWalk}:null);
      }
    }
    // Keep existing itineraries stable and pay for deeper searches only on misses.
    if(!goal && guided) return ground(query,false,diagnostic,true);
    if(!goal && fareBelow==null && national && intercity && maxRides===5 && hitRideLimit)
      return ground(query,true,diagnostic,true);
    if(!goal && diagnostic) {
      if(offered>=stateBudget) diagnostic.searchLimit=true;
      if(hitRideLimit) diagnostic.maxRides=maxRides;
    }
    if(!goal && diagnostic && prefix) {
      const rides=[];
      for(let a=prefix;a?.prev;) {
        const end=a.id, service=lines[a.line];
        while(a.line>=0)a=a.prev;
        rides.push({name:service.name,from:stops[a.id][2],to:stops[end][2]});
        a=a.prev;
      }
      diagnostic.partial={minutes:Math.round(prefix.time),geo:stops[prefix.id].slice(0,2),rides:rides.reverse()};
    }
    if(!goal) return [];
    const options=[unpack(goal,best)];
    for(const candidate of goals){
      if(candidate===goal || candidate.dead)continue;
      const duration=candidate.time+Math.ceil(exits.get(candidate.id)/64);
      if(duration<=best+slack)options.push(unpack(candidate,duration));
    }
    return pareto(options);
    function unpack(goal,best){
    const chain=[],segments=[],steps=[],path=[],used=new Set();
    for(let a=goal;a;a=a.prev) chain.push(a);
    chain.reverse();
    // Retain the usual rounded estimates relative to the request until
    // the first fixed departure. Later steps follow the timetable clock.
    let shift=0;
    const clock=t=>new Date(epoch-shift+Math.round(t+shift/60000)*60000)
      .toISOString().slice(0,19)+"+09:00";
    function foot(from,to,t,minutes,indexedWalk=false) {
      segments.push({mode:"walk",path:[from.slice(0,2),to.slice(0,2)]});
      if(minutes) steps.push({mode:"walk",name:(indexedWalk?"沿街换乘约 ":"步行约 ")+minutes+" 分",origin:from[2]||"出发地",
        destination:to[2]||"目的地",start:clock(t),end:clock(t+minutes)});
    }
    for(let i=0;i<chain.length;) {
      const a=chain[i++], from=stops[a.id], previous=a.prev;
      const walk=a.walk-(previous?.walk||0);
      foot(previous?stops[previous.id]:origin,from,previous?.time||0,walk,a.edge?.indexedWalk);
      const departureTime=chain[i].time-chain[i].edge.duration;
      const info=lines[chain[i].line], section=[from.slice(0,2)];
      let rideMeters=0;
      if(info.departures) shift=offset;
      used.add(info.id);
      while(i<chain.length && chain[i].line>=0) {
        const b=chain[i++];
        rideMeters+=b.edge.meters||0;
        if(b.edge.path) section.push(...b.edge.path);
        section.push(stops[b.id].slice(0,2));
      }
      const end=chain[i-1];
      const ticket=metroFare(info,rideMeters);
      steps.push({mode:info.mode,name:info.name,operator:info.operator,estimated:true,fare:info.fare??ticket,
        ...(ticket!=null?{fareEstimate:true,rideMeters}:{}),...(info.url?{checkUrl:info.url}:{}),
        ...(info.departures?{sailing:clock(departureTime).slice(11,16)}:{}),
        wait:Math.round(departureTime)-Math.round(previous?.time||0)-walk,origin:from[2],
        destination:stops[end.id][2],start:clock(departureTime),end:clock(end.time)});
      segments.push({mode:info.mode,estimated:true,path:section});
      path.push(...section);
    }
    const exit=Math.ceil(exits.get(goal.id)/64);
    foot(stops[goal.id],destination,goal.time,exit);
    const feedsUsed=[...used];
    const paid=steps.filter(s=>s.mode!=="walk");
    // Do not add a second boarding fare for an in-station metro change.
    let first;
    for(const step of paid){
      if(!step.fareEstimate){first=null;continue;}
      if(first && first.operator===step.operator && first.last===step.origin &&
          Date.parse(step.start)-Date.parse(first.until)<=3600000){
        first.rideMeters+=step.rideMeters;
        first.fare=metroFare(first,first.rideMeters);
        first.combined=true;step.continued=true;step.fare=0;
      }else first=step;
      first.last=step.destination;first.until=step.end;
    }
    const cost=paid.every(s=>s.fare!=null)?paid.reduce((sum,s)=>sum+s.fare,0):null;
    return {source:feedsUsed.join("+"),feedsUsed,mode:"transit",estimated:true,
      minutes:Math.round(best),cost,walk:goal.walk+exit,changes:goal.rides-1,steps,segments,path};
    }
  };
  function pareto(options){
    const front=[];
    const dominates=(a,b)=>a.minutes<=b.minutes && a.walk<=b.walk && a.changes<=b.changes &&
      (a.cost==null || b.cost==null?a.cost===b.cost:a.cost<=b.cost);
    for(const r of options){
      if(front.some(v=>dominates(v,r)))continue;
      for(let i=front.length-1;i>=0;i--)if(dominates(r,front[i]))front.splice(i,1);
      front.push(r);
    }
    return front.sort((a,b)=>a.minutes-b.minutes);
  }
  function route(q,diagnostic) {
    const results=ground(q,false,diagnostic);
    if(national && !results.length && diagnostic && park(q.origin)!==park(q.destination)){
      const shore=park(q.origin)||park(q.destination);
      const port=seto.stops.find((p,i)=>park(p)===shore && seto.routes.some(r=>r.mode==="ferry" && r.from===i));
      if(port){
        diagnostic.port=port[2];
        if(!park(q.origin) && !diagnostic.missedBoat)diagnostic.portHint="未能在可用班次内抵达港口或完成岛内接驳";
      }
    }
    // Preserve the ordinary fastest path. For Seto journeys, repeat the
    // timetable search with a strictly lower fare ceiling, at most twice.
    // A missing fare on the fastest path permits any fully priced alternative.
    if(results[0]?.feedsUsed.includes("seto")) {
      while(results.length<3) {
        const ceiling=results.at(-1).cost??Infinity;
        if(ceiling===0) break;
        const [cheaper]=ground(q,false,null,true,ceiling);
        if(!cheaper) break;
        results.push(cheaper);
      }
    }
    // Bound additional searches to short trips with a real comfort tradeoff.
    const fast=results[0];
    if(q.expanded && results.length===1 && fast && !fast.feedsUsed.includes("seto") &&
       (fast.walk>=7 || fast.changes) && distance(q.origin,q.destination)<35000){
      const [easy]=ground(q,false,null,false,null,true);
      if(easy && (easy.walk<fast.walk || easy.changes<fast.changes || easy.cost!=null && (fast.cost==null || easy.cost<fast.cost)))results.push(easy);
    }

    if(!national || !q.estimates || (!q.air && !q.coach)) return q.expanded?pareto(results):results;
    const {origin,destination,walkLimit=60}=q;
    const epoch=Date.parse(q.departure)+9*3600000;
    const start=new Date(epoch);
    if(!Number.isFinite(epoch)||start.getUTCHours()<5) return results;
    const clock=t=>new Date(epoch+t*60000).toISOString().slice(0,19)+"+09:00";
    function feeder(a,b,t,limit) {
      const d=distance(a,b),walk=Math.ceil(d/64);
      if(d>800 || walk>limit || walk>(q.singleWalkLimit||limit) || park(a)!==park(b))
        return ground({...q,origin:a,destination:b,departure:clock(t),walkLimit:limit,
          entryStops:a===origin?q.entryStops:[],exitStops:b===destination?q.exitStops:[],feeder:true})[0];
      return {walk,minutes:walk,feedsUsed:[],steps:walk?[{mode:"walk",start:clock(t),end:clock(t+walk)}]:[],
        segments:walk?[{mode:"walk",path:[a,b]}]:[]};
    }
    const direct=distance(origin,destination);
    for(const mode of ["air","coach"]) {
      const air=mode==="air";
      if(!q[mode] || direct<(air?120000:50000)) continue;
      const nearby=[],extended=[];
      for(const [u,v,duration] of corridors[mode]) for(const [i,j] of [[u,v],[v,u]]) {
        const a=terminals[i],b=terminals[j],x=distance(origin,a),y=distance(destination,b);
        const miyake=i==="MYE" || j==="MYE";
        const regional=miyake || i==="FUJ" || j==="FUJ";
        const islandDistance=(i==="FUJ" || i==="MYE")?x:y;
        if(regional ? islandDistance>(miyake?12000:40000) : air && direct<250000) continue;
        const pair={a,b,i,j,duration,score:x+y};
        if(Math.max(x,y)<=(air?80000:20000)) nearby.push(pair);
        // Longer rail feeders can be worthwhile when the flight covers most of the trip.
        else if(air && (x+y<=direct/2 || regional)) extended.push(pair);
      }
      const nearest=pairs=>pairs.sort((a,b)=>a.score-b.score).slice(0,2);
      const before=results.length;
      for(const pair of [...nearest(nearby),...nearest(extended)]) {
        if(extended.includes(pair) && results.length>before) break;
        const {a,b,i,j,duration}=pair;
        const from=a.slice(0,2),to=b.slice(0,2);
        // A fast feeder can spend the entire walking budget before the
        // flight/coach. Reserve at least the walk from the closest exit,
        // including the option to walk directly from the arrival terminal.
        const direct=distance(to,destination);
        let finalWalk=direct<=800?Math.ceil(direct/64):Infinity;
        for(const [,meters] of access(destination,walkLimit,q.singleWalkLimit||walkLimit,q.exitStops))
          finalWalk=Math.min(finalWalk,Math.ceil(meters/64));
        if(finalWalk>walkLimit) continue;
        const first=feeder(origin,from,0,walkLimit-finalWalk);
        if(!first) continue;
        const miyake=i==="MYE" || j==="MYE";
        let wait=miyake?45:air?75:25;
        const exit=air?25:0;
        // Reference flights only. Do not connect a late arrival to a fictitious evening flight.
        const fukue=i==="FUJ" || j==="FUJ";
        if(fukue || miyake) {
          const ready=start.getUTCHours()*60+start.getUTCMinutes()+first.minutes;
          // Selected reference services. Verify operating dates before travel.
          const slots=miyake ? (i==="MYE"?[590,740,910]:[520,670,840])
            : (i==="FUJ"?[580,650,740,860,1070]:[505,655,730,940,995]);
          const slot=slots.find(t=>t>=ready+wait);
          if(slot===undefined) continue;
          wait=slot-ready;
        }
        const board=first.minutes+wait,land=board+duration,leave=land+exit;
        const local=start.getUTCHours()*60+start.getUTCMinutes();
        if(local+board>21*60 || local+leave>=1440) continue;
        const last=feeder(to,destination,leave,walkLimit-first.walk);
        if(!last) continue;
        const segments=[...first.segments,{mode,path:[from,to],estimated:true},...last.segments];
        const steps=[...first.steps,{mode,estimated:true,origin:a[2],destination:b[2],wait,exit,
          name:air?"国内航班 "+i+" → "+j:"高速巴士 "+a[2]+" → "+b[2],
          checkUrl:miyake?"https://central-air.co.jp/":fukue?"https://www.fukuekuko.jp/contents/flite/":air?[i,j].includes("ISG")?"https://www.jal.co.jp/jp/en/dom/route/time/departure-arrival/index.html":"https://www.ana.co.jp/ja/jp/guide/plan/airinfo/dom-timetable/":
            [i,j].includes("tokyo")?"https://time.jrbuskanto.co.jp/":"https://www.highwaybus.com/",
          start:clock(board),end:clock(land)},...last.steps];
        const feedsUsed=[...new Set([...first.feedsUsed,mode,...last.feedsUsed])];
        results.push({source:feedsUsed.join("+"),feedsUsed,mode:"transit",estimated:true,
          minutes:leave+last.minutes,cost:null,walk:first.walk+last.walk,
          changes:steps.filter(s=>s.mode!=="walk").length-1,steps,segments,path:segments.flatMap(s=>s.path)});
      }
    }
    return q.expanded?pareto(results):results;
  }
  // Only inspect the endpoint shards after a miss. Never expose search nodes.
  const stationCache=new Map();
  return q=>{
    const diagnostic={};
    // Mountain shuttle calendar, Japan local date. Do not infer winter service
    // from summer topology. No assertion about weather or daily operations.
    const month=new Date(Date.parse(q.departure)+9*3600000).getUTCMonth()+1;
    const summit=[q.origin,q.destination].some(p=>distance(p,[36.12483,137.55517])<1800);
    const closed=national && summit && (month<7 || month>10);
    if(closed)diagnostic.season="乘鞍畳平接驳按 7–10 月参考季节规划，当前日期不提供山顶巴士。请核对运营日或改期";
    const routes=closed?[]:route(q,diagnostic);
    if(!q.diagnose || !national || routes.length) return routes;
    const accessInfo=p=>{
      const key=p.join(",");
      if(stationCache.has(key))return stationCache.get(key);
      const hits=nearby(p,10000).filter(([i])=>adjacent[i].length && park(p)===park(stops[i]))
        .sort((a,b)=>a[1]-b[1]);
      const stop=hit=>{
        if(!hit) return null;
        const [i,d]=hit;
        return {geo:stops[i].slice(0,2),name:stops[i][2],meters:Math.round(d),minutes:Math.ceil(d/64)};
      };
      const result={nearest:stop(hits[0]),rail:stop(hits.find(([i])=>adjacent[i].some(e=>lines[e.line].mode==="train")))};
      const candidates=hits[0]?.[1]>700?hits.filter(([,d])=>d<=4800):[];
      const ranked=[candidates[0],candidates.find(([i])=>tier[i]>=RAIL),...candidates];
      result.candidates=[];
      for(const hit of ranked){
        if(!hit)continue;
        const item=stop(hit);
        if(result.candidates.some(v=>v.name===item.name || distance(v.geo,item.geo)<100))continue;
        result.candidates.push(item);
        if(result.candidates.length===5)break;
      }
      if(stationCache.size>=128)stationCache.delete(stationCache.keys().next().value);
      stationCache.set(key,result);
      return result;
    };
    return {routes,diagnostic:{...diagnostic,origin:accessInfo(q.origin),destination:accessInfo(q.destination)}};
  };
}
if(typeof module!=="undefined") module.exports=kantoNetwork;
