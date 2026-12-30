// Directional departures in local time. These are planning references only.
// The operator's calendar and current sailing status take precedence.
// Representative services only. Times are planning allowances, not departures.
function regionalLinks(net) {
  function link(a,b,mode,name,duration,wait,url) {
    const i=net.stops.push(a,b)-2;
    for(const [from,to] of [[i,i+1],[i+1,i]])
      net.routes.push({id:"regional",from,to,mode,name,duration,wait,url});
  }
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
  ISG:[24.39125,124.24665,"石垣机场"],HND:[35.5498,139.78602,"羽田"],CTS:[42.78754,141.68079,"新千岁"],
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
  air:[["HND","ISG",200],["OKA","ISG",65],["HND","CTS",100],["HND","ITM",75],["HND","KIX",85],["HND","OKA",175],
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
function kantoNetwork(feeds) {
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
      adjacent[start+a].push({line,to:start+b,duration,path});
      adjacent[start+b].push({line,to:start+a,duration,path:path?.slice().reverse()});
    }
  }
  const seto=setoNetwork(),base=stops.length;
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
  function access(p,limit) {
    const hits=nearby(p,Math.min(1600,limit*64)).filter(([id,d])=>
      adjacent[id].length && (d<=700 || lines[adjacent[id][0].line].mode==="train"));
    if(national && distance(p,stops[base+5])<120 && limit>=40) hits.push([base+3,40*64]);
    return hits;
  }
  function ground({origin,destination,departure,estimates,walkLimit=25,islandBike=false}) {
    const epoch=Date.parse(departure)+9*3600000;
    const local=new Date(epoch), hour=local.getUTCHours()+local.getUTCMinutes()/60;
    if(!estimates || !Number.isFinite(epoch) || hour<5 || hour>=23.5) return [];
    const clock=t=>new Date(epoch+Math.round(t)*60000).toISOString().slice(0,19)+"+09:00";
    const exits=new Map(access(destination,walkLimit));
    if(!exits.size) return [];
    const weekday=local.getUTCDay()%6!==0;
    // Intercity searches use local buses as first/last-mile feeders.
    const tripDistance=distance(origin,destination);
    const intercity=tripDistance>35000;
    // A station outside the local search radius can still have a direct
    // bus to a walkable stop. Keep those lines eligible at the station.
    const arrivalBuses=new Set();
    if(intercity) for(const [id,d] of exits) {
      if(Math.ceil(d/64)>walkLimit) continue;
      for(const {line} of adjacent[id])
        if(lines[line].mode==="bus") arrivalBuses.add(line);
    }
    const islandLeg=national && [origin,destination].some(p=>distance(p,seto.stops[0])<15000);
    const limit=national && (intercity || islandLeg) ? 720 : 360;
    const heap=[], labels=new Map(), transfers=new Map(), deferred=[];
    const maxRides=intercity && islandLeg?8:5;
    let expanded=false;
    let offered=0;
    let best=Infinity, goal;
    // Keep alternative arrivals with fewer transfers or less walking.
    function offer(id,line,time,walk,rides,prev,edge) {
      const score=time+distance(stops[id],destination)/(national?3900:2850);
      if(score>=best || time>limit || walk>walkLimit) return;
      const key=id*(lines.length+1)+line+1, bucket=labels.get(key)||[];
      if(bucket.some(a=>a.time<=time && a.walk<=walk && a.rides<=rides)) return;
      for(let i=bucket.length-1;i>=0;i--) {
        const a=bucket[i];
        if(time<=a.time && walk<=a.walk && rides<=a.rides) {
          a.dead=true;
          bucket.splice(i,1);
        }
      }
      offered++;
      const item={id,line,time,walk,rides,prev,edge,score};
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
    for(const [id,d] of access(origin,walkLimit)) offer(id,-1,Math.ceil(d/64),Math.ceil(d/64),0);
    while(offered<145000) {
      // Reuse the settled rail/feeder search. Only revisit boarding states
      // with untried bus edges, retaining their walk, time and ride budgets.
      if(!heap.length && !goal && deferred.length) {
        expanded=true;
        for(const state of deferred) if(!state.dead) enqueue(state);
        deferred.length=0;
      }
      if(!heap.length || heap[0].score>=best) break;
      const a=pop();
      if(a.dead) continue;
      const {id,line,time,walk,rides}=a;
      const exit=Math.ceil(exits.get(id)/64);
      if(line>=0 && walk+exit<=walkLimit && time+exit<best) {
        best=time+exit;
        goal=a;
      }
      const deferBus=intercity && !expanded && line<0 &&
        distance(origin,stops[id])>5000 && distance(destination,stops[id])>5000;
      let pending=false;
      for(const e of adjacent[id]) {
        const service=lines[e.line];
        if(service.mode==="bike" && !islandBike) continue;
        if(intercity && line<0 && service.mode==="bus" && service.id!=="seto" && service.id!=="regional" &&
            !arrivalBuses.has(e.line)) {
          // A final bus must reach a walkable exit without another transfer.
          if(rides+1===maxRides) continue;
          if(deferBus) { pending=true; continue; }
        }
        if(line>=0 && line!==e.line) continue;
        let wait=0;
        if(line<0) {
          const now=hour*60+time;
          wait=service.wait;
          if(service.departures) {
            const departure=service.departures.find(t=>t>=now+10);
            if(departure===undefined) continue;
            wait=departure-now;
          }
          const board=(now+wait)/60;
          if(service.id==="seto" && service.mode==="bus" && (board<7 || board>18.5)) continue;
          if(service.id==="seto" && service.mode==="bike" && (board<8 || board>17)) continue;
          if(service.id==="regional" && (board<7 || board>(service.mode==="ropeway"?16:19))) continue;
          if(board>=24 || (service.id==="kantoferry" && (board<6.3 || board>19.5))) continue;
        }
        if(!weekday && lines[e.line].name.includes("平日")) continue;

        offer(e.to,e.line,time+wait+e.duration,walk,rides+(line<0?1:0),a,e);
      }
      if(pending) deferred.push(a);
      if(line<0 || rides>=maxRides || time+7>=best) continue;
      let neighbours=transfers.get(id);
      if(!neighbours) {
        neighbours=nearby(stops[id],550).filter(([next,d])=>d<=300 || stops[id][2]===stops[next][2] ||
          (id===base+2 && stops[next][2]==="高松") || (next===base+2 && stops[id][2]==="高松"));
        if(transfers.size<5000) transfers.set(id,neighbours);
      }
      for(const [next,d] of neighbours) {
        if(!adjacent[next].some(e=>e.line!==line)) continue;
        const minutes=Math.ceil(d/64);
        const buffer=/^(新宿|東京|渋谷|池袋|横浜)$/.test(stops[id][2])?5:2;
        offer(next,-1,time+minutes+buffer,walk+minutes,rides,a);
      }
    }
    if(!goal) return [];
    const chain=[],segments=[],steps=[],path=[],used=new Set();
    for(let a=goal;a;a=a.prev) chain.push(a);
    chain.reverse();
    function foot(from,to,t,minutes) {
      segments.push({mode:"walk",path:[from.slice(0,2),to.slice(0,2)]});
      if(minutes) steps.push({mode:"walk",name:"步行约 "+minutes+" 分",origin:from[2]||"出发地",
        destination:to[2]||"目的地",start:clock(t),end:clock(t+minutes)});
    }
    for(let i=0;i<chain.length;) {
      const a=chain[i++], from=stops[a.id], previous=a.prev;
      const walk=a.walk-(previous?.walk||0);
      foot(previous?stops[previous.id]:origin,from,previous?.time||0,walk);
      const departureTime=chain[i].time-chain[i].edge.duration;
      const info=lines[chain[i].line], section=[from.slice(0,2)];
      used.add(info.id);
      while(i<chain.length && chain[i].line>=0) {
        const b=chain[i++];
        if(b.edge.path) section.push(...b.edge.path);
        section.push(stops[b.id].slice(0,2));
      }
      const end=chain[i-1];
      steps.push({mode:info.mode,name:info.name,operator:info.operator,estimated:true,fare:info.fare??null,...(info.url?{checkUrl:info.url}:{}),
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
    const cost=paid.every(s=>s.fare!=null)?paid.reduce((sum,s)=>sum+s.fare,0):null;
    return [{source:feedsUsed.join("+"),feedsUsed,mode:"transit",estimated:true,
      minutes:Math.round(best),cost,walk:goal.walk+exit,changes:goal.rides-1,steps,segments,path}];
  };
  return function route(q) {
    const results=ground(q);
    if(!national || !q.estimates || (!q.air && !q.coach)) return results;
    const {origin,destination,walkLimit=25}=q;
    const epoch=Date.parse(q.departure)+9*3600000;
    const start=new Date(epoch);
    if(!Number.isFinite(epoch)||start.getUTCHours()<5) return results;
    const clock=t=>new Date(epoch+t*60000).toISOString().slice(0,19)+"+09:00";
    function feeder(a,b,t,limit) {
      const d=distance(a,b),walk=Math.ceil(d/64);
      if(d>800 || walk>limit)
        return ground({...q,origin:a,destination:b,departure:clock(t),walkLimit:limit})[0];
      return {walk,minutes:walk,feedsUsed:[],steps:walk?[{mode:"walk",start:clock(t),end:clock(t+walk)}]:[],
        segments:walk?[{mode:"walk",path:[a,b]}]:[]};
    }
    const direct=distance(origin,destination);
    for(const mode of ["air","coach"]) {
      const air=mode==="air";
      if(!q[mode] || direct<(air?250000:50000)) continue;
      const nearby=[],extended=[];
      for(const [u,v,duration] of corridors[mode]) for(const [i,j] of [[u,v],[v,u]]) {
        const a=terminals[i],b=terminals[j],x=distance(origin,a),y=distance(destination,b);
        const pair={a,b,i,j,duration,score:x+y};
        if(Math.max(x,y)<=(air?80000:20000)) nearby.push(pair);
        // Longer rail feeders can be worthwhile when the flight covers most of the trip.
        else if(air && x+y<=direct/2) extended.push(pair);
      }
      const nearest=pairs=>pairs.sort((a,b)=>a.score-b.score).slice(0,2);
      const before=results.length;
      for(const pair of [...nearest(nearby),...nearest(extended)]) {
        if(extended.includes(pair) && results.length>before) break;
        const {a,b,i,j,duration}=pair;
        const from=a.slice(0,2),to=b.slice(0,2);
        const first=feeder(origin,from,0,walkLimit);
        if(!first) continue;
        const wait=air?75:25,exit=air?25:0;
        const board=first.minutes+wait,land=board+duration,leave=land+exit;
        const local=start.getUTCHours()*60+start.getUTCMinutes();
        if(local+board>21*60 || local+leave>=1440) continue;
        const last=feeder(to,destination,leave,walkLimit-first.walk);
        if(!last) continue;
        const segments=[...first.segments,{mode,path:[from,to],estimated:true},...last.segments];
        const steps=[...first.steps,{mode,estimated:true,origin:a[2],destination:b[2],wait,exit,
          name:air?"国内航班 "+i+" → "+j:"高速巴士 "+a[2]+" → "+b[2],
          checkUrl:air?[i,j].includes("ISG")?"https://www.jal.co.jp/jp/en/dom/route/time/departure-arrival/index.html":"https://www.ana.co.jp/ja/jp/guide/plan/airinfo/dom-timetable/":
            [i,j].includes("tokyo")?"https://time.jrbuskanto.co.jp/":"https://www.highwaybus.com/",
          start:clock(board),end:clock(land)},...last.steps];
        const feedsUsed=[...new Set([...first.feedsUsed,mode,...last.feedsUsed])];
        results.push({source:feedsUsed.join("+"),feedsUsed,mode:"transit",estimated:true,
          minutes:leave+last.minutes,cost:null,walk:first.walk+last.walk,
          changes:steps.filter(s=>s.mode!=="walk").length-1,steps,segments,path:segments.flatMap(s=>s.path)});
      }
    }
    return results;
  };
}
if(typeof module!=="undefined") module.exports=kantoNetwork;
