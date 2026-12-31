// Geometry is local. Provider results live only for the active preview.
const planner = (() => {
  const names = {balanced:"综合推荐", time:"时间最短", price:"成本最低", transfer:"轻松巡礼"};
  const distance = (a,b) => 111195 * Math.hypot(a.geo[0]-b.geo[0],
    (a.geo[1]-b.geo[1])*Math.cos((a.geo[0]+b.geo[0])*Math.PI/360));
  const minutes = time => Number(time.slice(0,2))*60 + Number(time.slice(3));
  const duration = t => (t>=60 ? Math.floor(t/60)+"时" : "")+(t%60 || !t ? t%60+"分" : "");
  const stamp = (date,t) => new Date(Date.parse(date+"T00:00:00+09:00")+60000*t).toISOString();

  // Conservative coverage windows for the islands with curated links.
  function island({geo:[lat,lon]}) {
    if(lat>34.66 && lat<34.81 && lon>139.33 && lon<139.46)return "伊豆大岛";
    if(lat>35.03 && lat<35.055 && lon>139.15 && lon<139.19)return "初岛";
    if(lat>35.028 && lat<35.039 && lon>138.883 && lon<138.8915)return "淡岛";
    if(lat>34.02 && lat<34.14 && lon>139.46 && lon<139.59)return "三宅岛";
    if(lat>=24.31 && lat<=24.35 && lon>=124.07 && lon<=124.105) return "竹富岛";
    if(lat>=45.05 && lat<=45.28 && lon>=141.10 && lon<=141.36) return "利尻岛";
    if(lat>=45.24 && lat<=45.48 && lon>=140.93 && lon<=141.08) return "礼文岛";
    if(lat>=34.265 && lat<=34.306 && lon>=132.30 && lon<=132.35) return "宫岛";
    if(lat>=38.01 && lat<=38.36 && lon>=138.21 && lon<=138.58) return "佐渡";
    if(lat>=31.57 && lat<=31.62 && lon>=130.591 && lon<=130.68) return "樱岛";
    if(lat>=34.435 && lat<=34.477 && lon>=133.963 && lon<=134.01) return "直岛";
    if(lat>=34.414 && lat<=34.437 && lon>=134.048 && lon<=134.069) return "男木岛";
    if(lat>=34.373 && lat<=34.408 && lon>=134.035 && lon<=134.076) return "女木岛";
    return "";
  }
  const bySea=(a,b)=>island(a)!==island(b);
  const lighthouse=p=>distance(p,{geo:[34.43362,134.06072]})<120;
  // Match the Seto ferry access estimate in atlas-kanto.js only when
  // neither provider could supply a street path for this particular walk.
  const ogiPort=p=>distance(p,{geo:[34.42199,134.05414]})<120;
  const ogiWalk=(a,b)=>(ogiPort(a) && lighthouse(b)) || (ogiPort(b) && lighthouse(a));
  const ogiMinutes=40;
  function districts(stops) {
    const regions=[];
    for(const stop of stops) {
      const name=island(stop);
      let region=regions.find(r=>r.name===name && (name || distance(r.first,stop)<25000));
      if(!region) { region={name,first:stop}; regions.push(region); }
      stop.area=regions.indexOf(region);
    }
  }
  // Retain the solver's order inside each region and pin both endpoints.
  function contiguous(path,end) {
    const blocks=new Map(),last=path.length-Number(!!end);
    for(const p of path.slice(0,last)) {
      if(!blocks.has(p.area)) blocks.set(p.area,[]);
      blocks.get(p.area).push(p);
    }
    const tail=end && end.area!==path[0].area ? blocks.get(end.area) : null;
    if(tail) blocks.delete(end.area);
    return [...Array.from(blocks.values()).flat(),...(tail||[]),...(end?[end]:[])];
  }

  function group(points, radius) {
    const stops = [], zones = [];
    for (const p of points) {
      const found = radius && stops.find(s=>distance(s,p)<=radius);
      if (found) { found.items.push(p); continue; }
      let zone = zones.findIndex(s=>distance(s,p)<1200);
      if (zone<0) zone = zones.push(p)-1;
      stops.push({id:stops.length, label:p.label, geo:p.geo, items:[p], zone});
    }
    return stops;
  }

  // Fixed endpoints, nearest neighbour then bounded 2-opt. Penalize leaving a
  // neighbourhood for the cheaper and low-transfer candidate orders.
  function order(stops, start, end, preset, limit) {
    const pool = new Set(stops);
    pool.delete(start);
    pool.delete(end);
    const path = [start];
    const cost = (a,b) => {
      if (!b) return 0;
      const d = distance(a,b);
      return d + (a.zone!==b.zone ? {time:0,balanced:300,price:800,transfer:1600}[preset] : 0)
        + (d>limit*64 ? {time:0,balanced:200,price:1900,transfer:500}[preset] : 0);
    };
    while (pool.size) {
      let next, best = Infinity;
      for (const s of pool) {
        const score = cost(path.at(-1),s);
        if (score<best) { next=s; best=score; }
      }
      path.push(next);
      pool.delete(next);
    }
    if (end) path.push(end);
    for (let pass=0;pass<6;pass++) {
      let improved = false;
      for (let i=1;i<path.length-1;i++) {
        for (let j=i+1;j<path.length-Number(!!end);j++) {
          const a=path[i-1], b=path[i], c=path[j], d=path[j+1];
          if (cost(a,c)+cost(b,d)+1 < cost(a,b)+cost(c,d)) {
            path.splice(i,j-i+1,...path.slice(i,j+1).reverse());
            improved=true;
          }
        }
      }
      if (!improved) break;
    }
    return path;
  }

  function score(r, preset) {
    const fare = r.cost ?? 0;
    switch (preset) {
      case "time": return r.minutes;
      case "transfer": return r.minutes + r.walk*3 + r.changes*24;
      default: return r.minutes + (r.cost==null?8:0) + fare/28 + r.walk*.4 + r.changes*7;
    }
  }

  // Unknown totals cannot be compared with yen. Keep real zero fares and
  // use duration to break ties, including when neither total is known.
  function compareRoutes(a,b,preset) {
    if(preset!=="price") return score(a,preset)-score(b,preset);
    if(a.cost==null || b.cost==null)
      return Number(a.cost==null)-Number(b.cost==null) || a.minutes-b.minutes;
    return a.cost-b.cost || a.minutes-b.minutes;
  }

  function continuousWalk(steps){
    let running=0,longest=0;
    for(const step of steps){
      running=step.mode==="walk"?running+elapsed(step):0;
      longest=Math.max(longest,running);
    }
    return longest;
  }
  async function compute(points, cfg, provider, progress=()=>{}) {
    // Anchor a merged stop on the actual scene chosen for departure/arrival.
    const anchors=[cfg.from,cfg.to].map(id=>points.find(p=>p.key===id)).filter(Boolean);
    const stops = group([...new Set([...anchors,...points])],cfg.radius);
    if(cfg.schedule && !cfg.fixedPath) cfg={...cfg,fixedPath:dailyPath(stops,cfg.schedule)};
    const endpoint = id => id==="center" ? cfg.center :
      stops.find(s=>s.items.some(p=>p.key===id));
    const start=endpoint(cfg.from), end=cfg.to==="return" ? start : endpoint(cfg.to);
    if (!start || (cfg.to && !end)) throw Error("请重新选择起终点");
    const candidates = [], orders = new Map();
    const presets=[cfg.preset,...Object.keys(names).filter(k=>k!==cfg.preset)];
    const regional=cfg.transit && (stops.some(s=>island(s)) || stops.some(s=>distance(start,s)>80000));
    if(regional) districts([...new Set([start,...stops,...(end?[end]:[])])]);
    const trials=presets.map(preset=>{
      if(cfg.fixedPath) return {preset,path:cfg.fixedPath};
      const path=order(stops,start,end,preset,Math.min(cfg.limit,cfg.singleWalk||Infinity));
      return {preset,path:regional?contiguous(path,end):path};
    });
    // Nearby streets may be separated by a railway or river. Compare adjacent
    // swaps using real directed road times, within a small request budget.
    if (!cfg.fixedPath && ((!cfg.transit && cfg.online && stops.length<=10) ||
        (cfg.transit && (!cfg.demo || cfg.multiDay) && stops.length<=7))) {
      const main=trials[0].path;
      for (let i=1;i+1<main.length-Number(!!end);i++) {
        if(regional && main[i].area!==main[i+1].area) {
          if(island(main[i]) || island(main[i+1])) continue;
          if(main[i-1].area===main[i].area || main[i+2]?.area===main[i+1].area) continue;
        }
        const path=main.slice();
        [path[i],path[i+1]]=[path[i+1],path[i]];
        if (!cfg.transit || !trials.some(t=>t.path.every((s,k)=>s===path[k]))) {
          trials.push({preset:"time",path});
          if (cfg.transit && stops.length<=4) trials.push({preset:"price",path});
        }
      }
    }
    // Return the hired bicycle and finish the island crossing before the
    // overnight break. A gateway is a planning waypoint, never a saved scene.
    if(cfg.multiDay && cfg.transit && !cfg.fixedPath) {
      const port={id:-2,geo:[34.35186,134.04977],items:[],label:"高松港 · 换乘",gateway:true};
      // Test a night near the mainland airport without removing direct options.
      const naru={geo:[32.82252,128.93899]};
      const airport={id:-3,geo:[33.59737,130.44797],items:[],label:"福冈机场附近 · 过夜",gateway:true,overnight:true};
      if(cfg.air && stops.some(s=>distance(s,naru)<3500)) {
        for(const trial of trials.slice()) {
          const path=trial.path.flatMap((s,i,list)=>{
            const next=list[i+1];
            return next && distance(next,naru)<3500 && distance(s,airport)>80000 ? [s,airport] : [s];
          });
          if(path.length>trial.path.length) trials.push({...trial,path});
        }
      }
      for(const trial of trials) {
        trial.path=trial.path.flatMap((s,i,path)=>{
          const next=path[i+1];
          return next && island(s)==="男木岛" && !island(next) && distance(s,next)>100000?[s,port]:[s];
        });
      }
    }
    for (const {path} of trials) {
      const signature=path.map(s=>s.id).join("/");
      if (!orders.has(signature)) orders.set(signature,path);
    }
    // One shared road query per directed edge. Timetables are specific to
    // actual departure minute, including visits and earlier transfers.
    const roads = new Map(), transit = new Map();
    const edges=[];
    for (const path of orders.values()) for (let i=1;i<path.length;i++) {
      const a=path[i-1], b=path[i], key=a.id+"/"+b.id;
      if (!roads.has(key)) { roads.set(key,null); edges.push({a,b,key}); }
    }
    let finished=0, hasUnknownFare=false;
    async function worker() {
      while (edges.length) {
        const {a,b,key}=edges.shift();
        roads.set(key, await provider.road(a,b,cfg));
        progress(++finished,roads.size);
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    // Append at most two repairs after all original trials. A cached prefix
    // and at most four downstream legs bound new timetable queries to eight.
    let repairs=0;
    for (const {preset,path,retry} of trials) {
      const canRepair=preset==="price" && cfg.transit && !cfg.multiDay && !retry;
      let faster=[];
      const plan = {path,preset,legs:[],minutes:0,cost:0,walk:0,changes:0,gaps:0,excess:0,approx:0};
      let t=cfg.begin, reference=cfg.begin, day=0;
      for (let i=0;i<path.length;i++) {
        const a=path[i], b=path[i+1];
        const visit = a.items.length && !(i && a===start) ? cfg.stay : 0;
        const leg = {a,b,arrival:plan.gaps?null:reference,visit};
        plan.legs.push(leg);
        t+=visit;
        reference+=visit;
        if (!b) break;
        const key=a.id+"/"+b.id, road=roads.get(key);
        const manual=cfg.custom?.get(key);
        const nextVisit=b.items.length && b!==start ? cfg.stay : 0;
        async function compare(at) {
          const choices=manual?[{mode:"manual",cost:null,walk:0,changes:0,minutes:manual,path:[]}]:road ? [road] : [];
          if (!manual && cfg.transit && (!road || road.minutes>Math.min(5,cfg.limit))) {
            const sort=preset==="balanced"?"ekispert":preset;
            const token=key+"/"+at+"/"+(provider.sharedTransit?"shared":sort);
            if (!transit.has(token)) {
              progress(i+1,path.length-1,names[preset]);
              transit.set(token,await provider.transit(a,b,stamp(cfg.date,at),sort));
            }
            leg.diagnostic=transit.get(token).diagnostic;
            choices.push(...transit.get(token));
          }
          const valid=choices.filter(r=>r.walk<=cfg.limit && (!cfg.singleWalk ||
            (r.mode==="walk"?r.walk<=cfg.singleWalk:continuousWalk(r.steps||[])<=cfg.singleWalk)));
          const options=(valid.length || cfg.transit || cfg.expanded) ? valid : choices;
          if(options.some(r=>r.mode==="transit" && r.cost==null)) hasUnknownFare=true;
          // At a fixed day's last stop we know the exact deadline. Keep an
          // on-time priced route even if the cheapest option would be late.
          if(preset==="price" && !cfg.multiDay && !plan.gaps && (b.overnight || i===path.length-2)) {
            const remaining=day*1440+cfg.finish-at-nextVisit;
            const late=r=>Math.max(0,r.minutes-remaining);
            options.sort((x,y)=>late(x)-late(y) || compareRoutes(x,y,preset));
          } else options.sort((x,y)=>compareRoutes(x,y,preset));
          if(retry?.index===i) {
            const index=options.indexOf(retry.route);
            if(index>0) options.unshift(...options.splice(index,1));
          }
          return {choices,options,r:options[0]};
        }
        if(a.overnight){
          plan.late=Math.max(plan.late||0,reference-day*1440-cfg.finish);
          reference=++day*1440+cfg.begin;
          leg.resumeDay=day+1;
        }
        let {choices,options,r}=await compare(reference);
        // After a gap the arrival clock is unknown. A late estimate from a
        // previous independent leg must not rule out a daytime connection.
        if(!r && plan.gaps && cfg.transit && !cfg.schedule && reference>day*1440+cfg.finish) {
          const independent=await compare(day*1440+cfg.begin);
          if(independent.r) {
            reference=day*1440+cfg.begin;
            ({choices,options,r}=independent);
          }
        }
        if(!r && cfg.transit && !cfg.schedule && !plan.gaps && !leg.diagnostic?.season &&
            !leg.diagnostic?.unavailable && reference<day*1440+300 && cfg.finish>300){
          const at=day*1440+300, later=await compare(at);
          if(later.r){
            leg.waitBefore=at-reference;
            t+=leg.waitBefore;
            reference=at;
            ({choices,options,r}=later);
          }
        }
        if(!cfg.schedule && cfg.multiDay && day<30 && !plan.gaps && (reference>day*1440+cfg.begin || !r) &&
          (!r || reference+r.minutes+nextVisit>day*1440+cfg.finish)) {
          const tomorrow=(day+1)*1440+Math.max(cfg.begin,cfg.transit?300:0);
          const later=await compare(tomorrow);
          if(later.r && (!r || tomorrow%1440+later.r.minutes+nextVisit<=cfg.finish)) {
            day++;
            reference=tomorrow;
            leg.resumeDay=day+1;
            ({choices,options,r}=later);
          }
        }
        if(canRepair && !plan.gaps && repairs<2 && path.length-1-i<=4) {
          // Only reconsider the immediately preceding leg on this same day.
          // Try the cheapest faster option, then the fastest if distinct.
          if(!a.overnight && faster.length && (!r || reference+r.minutes+nextVisit>day*1440+cfg.finish)) {
            const fastest=faster.reduce((x,y)=>y.minutes<x.minutes?y:x);
            for(const route of new Set([faster[0],fastest])) {
              trials.push({preset,path,retry:{index:i-1,route}});
              if(++repairs===2) break;
            }
          }
        }
        if(canRepair && r && repairs<2) faster=options.filter(v=>v.minutes<r.minutes);
        if (!r && choices.length) plan.excess++;
        if (!r) {
          const ferryWalk=bySea(a,b) && (lighthouse(a)||lighthouse(b)) && !cfg.islandBike;
          leg.reason=cfg.singleWalk && choices.length?"请核对单次连续步行及每段累计步行上限":
            leg.diagnostic?.season ? leg.diagnostic.season :
            (road?.source==="ogijima" || ferryWalk) && cfg.limit<ogiMinutes?
            "男木港至灯塔单程步行约 "+ogiMinutes+" 分钟。可提高步行上限"+
              (cfg.transit && cfg.estimates && !cfg.islandBike?"，或在设置中允许租车。":"。"):
            [island(a),island(b)].includes("三宅岛") && bySea(a,b) ?
              (cfg.air?"未找到可衔接的三宅岛航班，请检查当日班次或尝试分天":"请启用国内航班或自行安排三宅岛交通"):
            bySea(a,b) && leg.diagnostic?.missedBoat ? leg.diagnostic.missedBoat+"，可尝试分天" :
            bySea(a,b) && leg.diagnostic?.port ? leg.diagnostic.port+" · "+(leg.diagnostic.portHint||"请核对岛内接驳和船班") :
            bySea(a,b)?"未找到可衔接的船班，请检查末班船、登船余量与岛内接驳。":
            gapReason(leg.diagnostic,cfg.limit,reference) || (choices.length?"步行超过 "+cfg.limit+" 分钟，未找到上限内的换乘方案":"当前数据和时段未找到可用路线");
          reference=day*1440+cfg.begin;
          plan.gaps++; leg.gap=true; plan.cost=null; continue; }
        leg.reference=plan.gaps>0;
        leg.route=r;
        leg.confirm=!!(r.taxiBudget || r.longAccess || r.walk>(cfg.originalLimit??cfg.limit) ||
          r.steps?.some(s=>["ferry","air","coach","ropeway","bike"].includes(s.mode) || s.checkUrl));
        if (cfg.transit) {
          const distinct=new Map();
          for (const other of options) {
            const key=(other.steps||[]).filter(s=>s.mode!=="walk").map(s=>s.name).join(" → ")||modeName[other.mode];
            if (!distinct.has(key)) distinct.set(key,other);
          }
          leg.remaining=day*1440+cfg.finish-reference-nextVisit;
          leg.walkExcluded=choices.length>options.length;
          leg.alternatives=[...distinct].filter(([,v])=>v!==r).slice(0,3);
        }
        if (r.estimated || r.street) plan.estimated=true;
        reference+=r.minutes;
        t+=r.minutes;
        if (r.approx) plan.approx++;
        plan.cost=plan.cost==null || r.cost==null ? null : plan.cost+r.cost;
        plan.walk+=r.walk;
        plan.changes+=r.changes;
      }
      plan.minutes=t-cfg.begin;
      // A stop with neither an inbound nor an outbound route is stranded.
      // Avoid rewarding an adjacent swap just because two long legs cost zero.
      plan.stranded=plan.legs.filter((leg,i)=>leg.gap && plan.legs[i-1]?.gap).length;
      plan.days=day+1;
      plan.late=Math.max(plan.late||0,reference-day*1440-cfg.finish);
      candidates.push(plan);
    }
    // Compare complete itineraries as well as individual transfers. A slower
    // cheap candidate should not win if another plan meets the deadline.
    return Object.keys(names).map(preset=>{
      // Offline walking is deliberately estimated. It must remain eligible
      // for the money-saving preset when compared with scheduled transport.
      const comparePlans=(a,b)=>a.gaps-b.gaps || a.stranded-b.stranded || a.excess-b.excess || a.late-b.late ||
        (cfg.online && !cfg.transit && a.approx-b.approx) || compareRoutes(a,b,preset);
      const best=candidates.reduce((a,b)=>comparePlans(b,a)<0?b:a);
      return {...best,preset,hasUnknownFare};
    });
  }

  // One local worker per page. Bound tile reads and reuse paths across presets.
  const streets=new Map(), accessPaths=new WeakMap();
  // One worker shares decoded tiles. Keep two outstanding walks so tile I/O
  // overlaps without duplicating the graph or flooding the map connection.
  let walker,idle,serial=0,retryAfter=0;
  const pending=new Map(),waiting=[];
  function pump(){
    clearTimeout(idle);
    while(waiting.length && pending.size<2){
      const task=waiting.shift();
      if(task.signal?.aborted || Date.now()<retryAfter){task.resolve(null);continue;}
      pending.set(task.id,task);
      try{
        if(!walker){
          walker=new Worker("/atlas-japan/atlas-walk.js?v=5");
          walker.onerror=workerFailed;
          walker.onmessageerror=workerFailed;
          walker.onmessage=({data})=>{
            const task=pending.get(data.id);
            if(!task)return;
            clearTimeout(task.timer);
            pending.delete(data.id);
            if(data.unavailable && retryRead(task)){pump();return;}
            Object.assign(task.detail,data.diagnostic);
            if(data.unavailable)task.detail.transient=true;
            task.resolve(data.result||null);
            pump();
          };
        }
        task.timer=setTimeout(()=>workerFailed(true),10000);
        walker.postMessage({id:task.id,a:task.a,b:task.b,drive:task.drive});
      }catch{workerFailed();return;}
    }
    if(!pending.size && walker)idle=setTimeout(()=>{walker.terminate();walker=null;},45000);
  }
  function retryRead(task){
    if(task.retried || task.signal?.aborted || task.drive)return false;
    task.retried=true;
    waiting.unshift(task);
    return true;
  }
  function workerFailed(timeout=false){
    const recover=timeout===true && [...pending.values()].some(t=>!t.retried && !t.drive && !t.signal?.aborted);
    retryAfter=recover?0:Date.now()+15000;
    walker?.terminate();walker=null;
    for(const task of pending.values()){
      clearTimeout(task.timer);
      if(recover && retryRead(task))continue;
      task.detail.transient=true;
      task.resolve(null);
    }
    pending.clear();
    if(recover){pump();return;}
    for(const task of waiting.splice(0))task.resolve(null);
  }
  function street(a,b,signal,drive=false,detail){
    const read=entry=>detail?entry.promise.then(value=>{
      Object.assign(detail,entry.detail);
      return value;
    }):entry.promise;
    if(typeof Worker==="undefined" || distance({geo:a},{geo:b})>10000)return Promise.resolve(null);
    const key=[drive,...a,...b].join(",");
    const cached=streets.get(key);
    if(cached && !cached.signal?.aborted)return read(cached);
    const entry={signal,detail:{}};
    entry.promise=new Promise(resolve=>waiting.push({id:++serial,a,b,drive,signal,detail:entry.detail,resolve})).then(value=>{
      entry.signal=null;
      if(!value && !entry.detail.failure && streets.get(key)===entry)streets.delete(key);
      return value;
    });
    if(streets.size>=256)streets.delete(streets.keys().next().value);
    streets.set(key,entry);
    pump();
    return read(entry);
  }

  // Only transfer geometry is cosmetic. Direct walks still determine order,
  // duration and feasibility and must be computed before ranking.
  let tracing;
  function traceAccess(plan){
    if(tracing?.plan===plan)return;
    tracing?.controller.abort();
    tracing=null;
    if(!plan)return;
    const segments=[...new Set(plan.legs.flatMap(l=>l.route?.segments||[]))].filter(s=>
      s.mode==="walk" && s.path.length===2 && !accessPaths.has(s) &&
      distance({geo:s.path[0]},{geo:s.path[1]})>=5).slice(0,64);
    if(!segments.length)return;
    const controller=new AbortController(),signal=controller.signal;
    const job=tracing={plan,controller,total:segments.length,done:0};
    const until=performance.now()+30000;
    async function consume(){
      while(!signal.aborted && segments.length && performance.now()<until){
        const s=segments.shift();
        const result=await street(...s.path,signal);
        if(signal.aborted || map.itinerary!==plan)return;
        if(result)accessPaths.set(s,result);
        job.done++;
        if(result)map.render();
        const note=document.getElementById("rpTracing");
        if(note)note.textContent="正在补全步行路线 "+job.done+" / "+job.total;
      }
    }
    Promise.all([consume(),consume()]).finally(()=>{
      if(signal.aborted || map.itinerary!==plan)return;
      job.done=job.total;
      document.getElementById("rpTracing")?.remove();
      const key=document.querySelector("#rpResults .rp-map-key");
      if(key)key.innerHTML=legend(plan);
    });
  }

  // Estimate only short, road-connected access. Never convert a straight line to a taxi ride.
  async function taxiLink(a,b,departure,diagnostic,bus,signal) {
    const ms=Date.parse(departure);
    const clock=t=>new Date(ms+t*60000).toISOString();
    const taxi=async(from,to)=>{
      if(bySea(from,to) || distance(from,to)>10000 || distance(from,to)<350)return null;
      const road=await street(from.geo,to.geo,signal,true);
      signal.throwIfAborted();
      if(!road || road.meters>10000 || road.offsets.some(d=>d>65))return null;
      const ride=Math.ceil(road.meters/400),minutes=ride+5;
      const fare=500+Math.ceil(Math.max(0,road.meters-1000)/250)*100;
      return {minutes,fare,segment:{mode:"taxi",path:road.path,estimated:true},
        step:t=>({mode:"taxi",estimated:true,name:"出租车接驳 · 预算约 ¥"+fare,wait:5,
          origin:from.label||from.name,destination:to.label||to.name,
          start:clock(t+5),end:clock(t+minutes)})};
    };
    const direct=await taxi(a,b);
    if(direct)return [{mode:"transit",estimated:true,minutes:direct.minutes,walk:0,changes:0,
      cost:null,taxiBudget:direct.fare,feedsUsed:[],steps:[direct.step(0)],segments:[direct.segment],path:direct.segment.path}];
    if(!diagnostic?.origin)return [];
    const candidates=[];
    for(const [side,first] of [[diagnostic.origin,true],[diagnostic.destination,false]]) {
      const seen=new Set();
      for(const stop of [side.nearest,side.rail]) {
        if(!stop || stop.meters<500 || stop.meters>10000 || seen.has(stop.geo.join()))continue;
        seen.add(stop.geo.join());
        candidates.push([stop,first,side.nearest?.meters||0]);
      }
    }
    // Start at the less accessible endpoint. A nearer bus may work where a
    // mountain, river or station forecourt prevents driving to the railway.
    candidates.sort((x,y)=>y[2]-x[2] || x[0].meters-y[0].meters);
    for(const [stop,first] of candidates) {
      const link=first?await taxi(a,stop):await taxi(stop,b);
      if(!link)continue;
      const rides=first?await bus(stop,b,clock(link.minutes)):await bus(a,stop,departure);
      if(!rides.length)continue;
      return rides.map(r=>{
        const step=link.step(first?0:r.minutes);
        const segments=first?[link.segment,...r.segments]:[...r.segments,link.segment];
        return {...r,estimated:true,minutes:r.minutes+link.minutes,changes:r.changes+1,
          cost:null,taxiBudget:link.fare,steps:first?[step,...r.steps]:[...r.steps,step],
          segments,path:segments.flatMap(s=>s.path)};
      });
    }
    return [];
  }

  // Only extend the normal 1.6 km station radius on a verified street path.
  // Reserve the walk before choosing a departure, and charge it exactly once.
  async function longAccess(a,b,departure,info,bus,signal,cfg,findStreet=street,notes={}) {
    if(!info?.origin || !info.destination || info.season || cfg.limit<45)return [];
    const cap=Math.min(cfg.limit,cfg.singleWalk||60,60);
    const jst=new Date(Date.parse(departure)+9*3600000);
    const minute=jst.getUTCHours()*60+jst.getUTCMinutes();
    if(minute<300 || minute>=1410)return [];
    function candidates(side){
      const list=[side.nearest].filter(Boolean);
      // The ordinary search already boards at all nearby urban stops.
      if(!side.nearest || side.nearest.meters<=700 || side.nearest.meters>cap*80)return list;
      for(const station of side.candidates||[]){
        if(station.meters>cap*80 || station.meters<=700 || list.some(v=>v.name===station.name))continue;
        list.push(station);
        if(list.length>=4)break;
      }
      return list;
    }
    // Give the national graph all verified access costs in one search.
    // Only coordinates and minutes go to the worker; keep geometry client-side.
    if(bus?.multiSource && info.origin.candidates && info.destination.candidates){
      const paths=new Map();
      async function sideStops(point,side,first){
        const result=[];
        for(const [i,station] of candidates(side).entries()){
          if((!i && station.meters<=1600) || bySea(point,station))continue;
          const label=(first?"起点":"终点")+"与「"+station.name+"」之间";
          if(station.meters>cap*80){
            notes.access=label+"直线距离已达 "+station.meters+" 米，超过 "+cap+" 分钟步行范围";
            break;
          }
          const [from,to]=first?[point,station]:[station,point],detail={};
          const path=await findStreet(from.geo,to.geo,signal,false,detail);
          signal.throwIfAborted();
          if(!path || path.offsets.some(d=>d>65)){
            notes.access??=label+(detail.transient?"步行数据暂不可用":"未找到连通的步行道路");
            continue;
          }
          const minutes=Math.ceil(path.meters/80);
          if(minutes>cap){
            notes.access??=label+"沿路约 "+path.meters+" 米，步行约 "+minutes+" 分钟，超过 "+cap+" 分钟上限";
            continue;
          }
          paths.set(first+":"+station.geo.join(","),path.path);
          result.push({geo:station.geo,minutes});
        }
        return result;
      }
      const [entryStops,exitStops]=await Promise.all([sideStops(a,info.origin,true),sideStops(b,info.destination,false)]);
      if(!paths.size || (info.origin.nearest?.meters>1600 && !entryStops.length) ||
          (info.destination.nearest?.meters>1600 && !exitStops.length))return [];
      const routes=await bus(a,b,departure,{entryStops,exitStops});
      if(!routes.length)notes.access="步行可达候选站，未找到满足步行和换乘条件的后续线路";
      return routes.map(r=>{
        const segments=r.segments.map((s,i)=>{
          const key=i===0?"true:"+s.path.at(-1).join(","):i===r.segments.length-1?"false:"+s.path[0].join(","):"";
          return paths.has(key)?{...s,path:paths.get(key)}:s;
        });
        return {...r,steps:r.steps.map((step,i)=>step.mode==="walk" &&
          (i===0 && entryStops.length || i===r.steps.length-1 && exitStops.length)?{...step,name:"沿街接驳"}:step),
          segments,path:segments.flatMap(s=>s.path),longAccess:true};
      });
    }
    const pairs=[];
    for(const [i,left] of candidates(info.origin).entries())
      for(const [j,right] of candidates(info.destination).entries())
        pairs.push({left,right,i,j});
    const cache=new Map();
    const lookup=(a,b,...args)=>{
      const key=[...a,...b].join(",");
      if(!cache.has(key))cache.set(key,findStreet(a,b,...args));
      return cache.get(key);
    };
    let attempts=0;
    for(const {left,right,i,j} of pairs.sort((a,b)=>a.i+a.j-b.i-b.j)){
      if(++attempts>5)break;
      signal.throwIfAborted();
      const result=await connectStations(a,b,departure,left,right,bus,signal,cfg,lookup,
        attempts===1?notes:{},cap,i>0,j>0);
      if(result.length)return result;
    }
    if(notes.access && pairs.length>1)notes.access+="。尝试其他候选站后仍未接通";
    return [];
  }

  async function connectStations(a,b,departure,left,right,bus,signal,cfg,findStreet,notes,cap,forceStart,forceEnd) {
    const clock=t=>new Date(Date.parse(departure)+60000*t).toISOString();
    const ends=[];
    let total=0;
    for(const [point,station,first,force] of [[a,left,true,forceStart],[b,right,false,forceEnd]]) {
      if(!station)return [];
      const label=(first?"起点":"终点")+"与「"+station.name+"」之间";
      if(station.meters>cap*80){
        notes.access=label+"直线距离已达 "+station.meters+" 米，超过 "+cap+" 分钟步行范围";
        return [];
      }
      if(!force && station.meters<=1600){ends.push({stop:point,minutes:0});continue;}
      if(bySea(point,station))return [];
      const [from,to]=first?[point,station]:[station,point];
      const detail={};
      const path=await findStreet(from.geo,to.geo,signal,false,detail);
      signal.throwIfAborted();
      if(!path || path.offsets.some(d=>d>65)){
        const why={start:"步行起点附近未匹配到道路",end:"步行终点附近未匹配到道路",
          tilelimit:"超出路网搜索范围",complexity:"路网过密，达到搜索上限",
          disconnected:"当前步行路网未连通",detour:"沿路绕行距离过长",snap:"未能匹配有效路段"};
        notes.access=label+"，"+(detail.transient?"步行数据暂时不可用，请稍后重试":why[detail.failure]||"未能验证步行路线");
        return [];
      }
      const minutes=Math.ceil(path.meters/80);
      total+=minutes;
      if(minutes>cap || total>cfg.limit){
        notes.access=minutes>cap?label+"沿路约 "+path.meters+" 米，步行约 "+minutes+" 分钟，超过 "+cap+" 分钟上限":
          "两端沿路接驳合计约 "+total+" 分钟，超过 "+cfg.limit+" 分钟上限";
        return [];
      }
      ends.push({stop:station,minutes,path,from,to});
    }
    if(!total)return [];
    const [start,end]=ends;
    const routes=await bus(start.stop,end.stop,clock(start.minutes));
    const answers=[];
    for(const r of routes) {
      if(r.walk+total>cfg.limit || !r.steps?.length || !r.segments)continue;
      const steps=r.steps.slice(),segments=r.segments.slice();
      for(const item of ends) {
        if(!item.minutes)continue;
        const first=item===start, at=first?0:start.minutes+r.minutes;
        const insert=first?"unshift":"push";
        steps[insert]({mode:"walk",name:"沿街接驳",origin:item.from.label||item.from.name,
          destination:item.to.label||item.to.name,start:clock(at),end:clock(at+item.minutes)});
        segments[insert]({mode:"walk",path:item.path.path});
      }
      let continuous=0;
      if(steps.some(s=>(continuous=s.mode==="walk"?continuous+elapsed(s):0)>cap))continue;
      answers.push({...r,steps,segments,longAccess:true,estimated:true,walk:r.walk+total,
        minutes:r.minutes+total,path:segments.flatMap(s=>s.path)});
    }
    if(!answers.length)notes.access="沿路接驳约 "+total+" 分钟，"+
      (routes.length?"加上换乘步行后未找到符合限制的方案":"未查到可衔接的交通线路");
    return answers;
  }

  function gapReason(info,limit,at) {
    if(info?.unavailable)return "交通计算暂不可用，请稍后重试";
    if(info?.coverage)return "所选地区或日期超出已加载的交通数据范围";
    if(info?.access)return info.access;
    if(!info?.origin)return "";
    for(const [label,side] of [["起点",info.origin],["终点",info.destination]]) {
      const n=side.nearest;
      if(!n)return label+"附近 10 公里内未找到已收录站点";
      if(n.meters>1600 || n.minutes>limit)
        return label+"距最近站「"+n.name+"」直线约 "+n.meters+" 米。"+
          (n.meters>1600?(limit<45 && n.meters<=4800?"可放宽至 45 或 60 分钟尝试沿街接驳，或选择出租车":"未找到可行接驳，可尝试出租车"):"超过步行上限，可尝试放宽限制");
    }
    if(info.origin.nearest.minutes+info.destination.nearest.minutes>limit)
      return "两端接驳合计至少需步行约 "+(info.origin.nearest.minutes+info.destination.nearest.minutes)+" 分钟，可尝试放宽限制";
    if(at%1440>=21*60 || at%1440<5*60)return "当前出发时段未查到衔接班次，可尝试分天";
    if(info.searchLimit)return "已达到路网搜索上限，可尝试在中途枢纽拆分行程";
    if(info.maxRides)return "已搜索到 "+info.maxRides+" 次乘车，仍未找到合适路线，可在中途枢纽分段规划";
    return "两端附近均有站点，当前条件下未查到可衔接的线路";
  }

  function providers(signal,warnings,settings) {
    let streetCalls=0, calls=0, tickets=0, disabled=false, noTransit=false;
    const bus=settings?.regions?.length ? hybridBus.router(settings,signal,warnings) : null;
    return {
      sharedTransit:!!settings && !settings.commercial,
      async road(a,b,cfg) {
        signal.throwIfAborted();
        const d=distance(a,b);
        if (bySea(a,b) && cfg.vehicle==="WALKING") return null;
        if (d<1) return {mode:"walk",minutes:0,cost:0,walk:0,changes:0,path:[],meters:0};
        if (cfg.transit && d>10000) return null;
        if (!disabled && cfg.online && calls<48) {
          calls++;
          try {
            const {Route}=await google.maps.importLibrary("routes");
            const coords=p=>({lat:p.geo[0],lng:p.geo[1]});
            const request=Route.computeRoutes({origin:coords(a),destination:coords(b),
              travelMode:cfg.vehicle,fields:["durationMillis","distanceMeters","path"]});
            const {routes}=await Promise.race([request,new Promise((_,reject)=>setTimeout(()=>reject(Error("timeout")),12000))]);
            const r=routes[0];
            if (!r || !r.path?.length || !Number.isFinite(r.durationMillis)) return null;
            const mins=Math.ceil(r.durationMillis/60000);
            return {mode:{WALKING:"walk",DRIVING:"drive",BICYCLING:"bike"}[cfg.vehicle],
              minutes:mins,meters:r.distanceMeters,path:Array.from(r.path,p=>
                typeof p.lat==="function" ? [p.lat(),p.lng()] : [p.lat,p.lng]),
              cost:cfg.vehicle==="DRIVING"?null:0,walk:cfg.vehicle==="WALKING"?mins:0,changes:0};
          } catch(e) {
            if (!String(e.code).includes("ZERO_RESULTS")) disabled=true;
            warnings.add("部分道路查询失败");
          }
        } else if (calls>=48) warnings.add("本次道路查询已达 48 段");
        if (cfg.vehicle!=="WALKING" || d>10000) return null;
        if (streetCalls++<96 && (!cfg.transit || d<=Math.min(cfg.limit,cfg.singleWalk||Infinity)*80)) {
          const reason={};
          const result=await street(a.geo,b.geo,signal,false,reason);
          signal.throwIfAborted();
          if(!result && reason.independent)return null;
          if(result) {
            const walk=Math.ceil(result.meters/80);
            return {...result,street:true,mode:"walk",minutes:walk,cost:0,walk,changes:0};
          }
        }
        if (ogiWalk(a,b)) return {mode:"walk",source:"ogijima",minutes:ogiMinutes,
          walk:ogiMinutes,path:[],cost:0,changes:0,approx:true};
        const meters=Math.round(d*1.25), walk=Math.ceil(meters/80);
        return {mode:"walk",minutes:walk,meters,path:[],cost:0,walk,changes:0,approx:true};
      },
      async transit(a,b,departure,sort) {
        signal.throwIfAborted();
        let local=bus ? await bus(a,b,departure) : [];
        if(bus && !local.length && settings.limit>=45 && settings.estimates) {
          const notes={};
          const linked=await longAccess(a,b,departure,local.diagnostic,bus,signal,settings,street,notes);
          if(linked.length)local=linked;
          else if(notes.access)local=Object.assign([],{diagnostic:{...local.diagnostic,...notes}});
        }
        if(settings?.taxi && !local.diagnostic?.season && bus && !local.length && !local.diagnostic?.unavailable) {
          const rides=await taxiLink(a,b,departure,local.diagnostic,bus,signal);
          if(rides.length)local=rides;
        }
        if (noTransit || (settings && (!settings.commercial || settings.engine==="local"))) return local;
        if (tickets++>=40) { warnings.add("本次公交查询已达 40 次"); return local; }
        try {
          const r=await fetch("/v1/pilgrimage/transit",{method:"POST",
            headers:{"Content-Type":"application/json","X-Atlas":"1"},
            body:JSON.stringify({origin:a.geo,destination:b.geo,departure,sort}),
            signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
          const data=await r.json();
          if (r.ok) {
            settings?.execution?.add("駅すぱあと");
            return [...data.routes,...local];
          }
          noTransit=[401,403,429,503].includes(r.status);
          warnings.add(typeof data.detail==="string"?data.detail:"未查到公共交通");
        } catch {
          signal.throwIfAborted();
          warnings.add("公共交通查询超时或不可用");
          noTransit=true;
        }
        return local;
      }
    };
  }

  let preview=null;
  const historyByTrip = new WeakMap();
  function currentPlan() {
    if (mode!=="route") { preview=null; return null; }
    if (preview && (preview.trip!==trip() || preview.signature!==trip().ids.join(","))) preview=null;
    return preview;
  }
  let draft;
  function prepareMap() {
    const state=currentPlan();
    map.itinerary=state ? state.results[state.index] : null;
    map.accessPaths=accessPaths;
    traceAccess(map.itinerary);
    const key=!state && mode==="route" && map.path.length>1 ? subset.map(p=>p.key).join(",") : "";
    if(draft?.key===key) return;
    draft?.controller.abort();
    map.draft=null;
    draft=null;
    if(!key) return;
    const current=draft={key,controller:new AbortController()};
    const legs=map.draft=subset.slice(1).map((b,i)=>({a:subset[i],b}));
    (async()=>{
      for(const leg of legs.slice(0,64)){
        if(current!==draft) return;
        if(bySea(leg.a,leg.b) || distance(leg.a,leg.b)>2500) continue;
        const result=await street(leg.a.geo,leg.b.geo,current.controller.signal);
        if(current!==draft) return;
        if(result) {
          leg.route={...result,mode:"walk",street:true};
          map.render();
        }
      }
    })();
  }
  async function demo(id) {
    const [title,region,begin,ids]={
      tachikawa:["立川","tama",513,["25444/51i51o9w4","604826/f05uc2j"]],
      tama:["多摩","tama",805,["272510/39zlm4qm","1195/2a2ee93e"]],
      subway:["都营地铁","tokyo",505,["3128/4uicc0ble","248175/8gsztlq"]],
      walk:["新宿街区步行","",540,["58949/6b517e1d","37897/kpwqugpxf","50814/l6jlcc5","448655/g4wyhmc"]],
      flight:["新宿至札幌","japan",480,["58949/6b517e1d","78544/lvxkmj3wi"]],
      islands:["夏日口袋 · 跨区巡礼","japan",480,["363957/unbkvzoht","363957/v3aappcio","363957/4qvzlvi","543360/d97w2xd","363957/p02bpg","543360/dh8obdd"]],
      seto:["夏日口袋 · 直岛与男木岛","japan",480,["363957/unbkvzoht","363957/v3aappcio","363957/4qvzlvi","363957/p02bpg"]],
      kansai:["京都、大阪与神户","japan",505,["525565/lf1g3w9","312429/ilehli1","491513/3y050xz"]],
      hokkaido:["札幌至小樽","japan",505,["78544/lvxkmj3wi","47276/35fmzv4"]],
      okinawa:["那霸机场至国际通","japan",505,["220375/f13c0c4d","85204/50cgj2ocs"]],
      kanto:["新宿至镰仓与腰越","kanto",505,["58949/6b517e1d","10227/kpx6oftxz","624186/nlz3ijj"]],
      tokyo:["东京跨区","tokyo",505,["509986/funggj","269235/3ezmz58","2463/kpx6ol5y8"]],
      tram:["巴士换都电","tokyo",505,["215158/51i53xiig","428735/renjis686"]]
    }[id];
    const pts=ids.map(key=>byId.get(key));
    if (!pts.every(Boolean)) return toast("当前快照缺少示例地标");
    switchMode("route");
    const source=trip(), signature=source.ids.join(",");
    const catalog=await hybridBus.catalog();
    const cfg={from:pts[0].key,to:"",date:"2026-12-28",begin,finish:1200,
      preset:"time",radius:35,stay:5,limit:60,vehicle:"WALKING",online:false,
      transit:id!=="walk",commercial:false,regions:catalog.regions.filter(r=>r.id===region),server:catalog.server,
      engine:"auto",air:id==="flight",coach:id==="flight",demo:title,multiDay:id==="islands",islandBike:id==="seto" || id==="islands",expanded:id==="tokyo",estimates:id==="tokyo" || id==="kanto" || region==="japan"};
    const warnings=new Set(), controller=new AbortController();
    try {
      const results=await compute(pts,cfg,providers(controller.signal,warnings,cfg));
      if (mode!=="route" || source!==trip() || signature!==source.ids.join(",")) return;
      preview={trip:source,signature,results,cfg,warnings,index:1};
      show();
    } finally {controller.abort();}
  }
  function normalizedDays(source) {
    const remaining=new Set(source.ids), days=[];
    for(const day of source.schedule?.days||[]) {
      const ids=day.ids.filter(k=>remaining.delete(k));
      if(ids.length || day.hotel) days.push({ids,...(day.hotel?{hotel:structuredClone(day.hotel)}:{})});
    }
    if(!days.length) days.push({ids:[]});
    days.at(-1).ids.push(...remaining);
    return days;
  }
  function planDays(p,cfg) {
    const days=[{ids:[]}],seen=new Set();
    for(const {a,resumeDay} of p.legs) {
      if(!seen.has(a)) days.at(-1).ids.push(...a.items.map(s=>s.key));
      seen.add(a);
      if(a.hotel || (a.gateway && resumeDay)) days.at(-1).hotel={name:a.label,geo:a.geo};
      if(resumeDay) days.push({ids:[]});
    }
    const valid=days.filter(d=>d.ids.length||d.hotel);
    return valid.length<=31 && (valid.length>1 || valid[0]?.hotel || cfg.schedule)?{date:cfg.date,days:valid}:undefined;
  }
  function dailyPath(stops,schedule) {
    const lookup=new Map(stops.map(s=>[s.items[0].key,s])),path=[];
    schedule.days.forEach(({ids,hotel},i)=>{
      for(const key of ids) path.push(lookup.get(key));
      if(hotel) path.push({id:-100-i,geo:hotel.geo,label:hotel.name,hotel:true,items:[]});
      if(i+1<schedule.days.length) path.at(-1).overnight=true;
    });
    return path;
  }
  function editDays() {
    if(batch) endBatch();
    const source=trip(),signature=source.ids.join(","),days=normalizedDays(source);
    if(!source.ids.length || source.ids.length>500 || source.ids.some(k=>!byId.has(k)))
      return toast("请添加 1 至 500 个已加载的地点");
    const box=$("plannerDialog");
    box.innerHTML=`<form><div class="rp-head">${icon("route")}<div><h2>分天与住宿</h2>
      <small>跨天从前一晚的住处出发。未填住处时，从上一站继续。</small></div>
      <button type="button" class="rp-close">×</button></div>
      <label>第一天<input required type="date" name="date" value="${esc(source.schedule?.date||new Date(Date.now()+32400000).toISOString().slice(0,10))}"></label>
      <div id="rpDays"></div><button type="button" data-add>＋ 增加一天</button>
      <div class="rp-controls"><button>保存</button><button class="rp-go" value="plan">保存并规划</button></div></form>`;
    const form=box.querySelector("form"),root=$("rpDays");
    function render(){
      root.innerHTML=days.map(({ids,hotel},i)=>`<section data-index="${i}">
        <header>第 ${i+1} 天 · ${ids.length} 站 <button type="button" data-remove ${days.length===1?"disabled":""}>合并到邻天</button></header>
        ${ids.map((key,j)=>`<div data-pos="${j}"><span>${esc(byId.get(key).label)}</span>
          <button type="button" data-up aria-label="上移" ${!j?"disabled":""}>↑</button><button type="button" data-down aria-label="下移" ${j===ids.length-1?"disabled":""}>↓</button>
          <select aria-label="移至其他天">${days.map((_,k)=>`<option value="${k}" ${i===k?"selected":""}>第 ${k+1} 天</option>`).join("")}</select></div>`).join("")}
        ${hotel?`<label>住宿或过夜中转点<input required maxlength="80" data-field="name" value="${esc(hotel.name)}"></label>
          <div class="rp-grid">${["纬度","经度"].map((label,k)=>`<label>${label}<input type="number" required step="any" min="-${k?180:90}" max="${k?180:90}" data-field="${k}" value="${hotel.geo[k]}"></label>`).join("")}</div>
          <button type="button" data-hotel>移除过夜点</button>`:'<button type="button" data-hotel>＋ 用地图中心添加住宿</button>'}
        </section>`).join("");
      form.querySelector("[data-add]").disabled=days.length>=31;
    }
    root.oninput=e=>{
      const field=e.target.dataset.field;
      if(field==null)return;
      const h=days[e.target.closest("section").dataset.index].hotel;
      if(field==="name") h.name=e.target.value;
      else h.geo[field]=e.target.value===""?"":Number(e.target.value);
    };
    root.onchange=e=>{
      if(!e.target.matches("select"))return;
      const day=days[e.target.closest("section").dataset.index];
      days[e.target.value].ids.push(...day.ids.splice(+e.target.parentElement.dataset.pos,1));
      render();
    };
    root.onclick=e=>{
      const button=e.target.closest("button");
      if(!button)return;
      const d=button.dataset,i=+button.closest("section").dataset.index,day=days[i];
      if("remove" in d){
        if(day.hotel)return toast("请先移除这一天的过夜点");
        if(i)days[i-1].ids.push(...day.ids);else days[1].ids.unshift(...day.ids);
        days.splice(i,1);
      }else if("hotel" in d){
        const c=map.getCenter();
        if(day.hotel)delete day.hotel;else day.hotel={name:"住宿",geo:[c.lat,c.lng]};
      }else{
        const j=+button.parentElement.dataset.pos;
        day.ids.splice(j+("up" in d?-1:1),0,...day.ids.splice(j,1));
      }
      render();
    };
    form.querySelector("[data-add]").onclick=()=>{days.push({ids:[]});render();root.lastElementChild.scrollIntoView();};
    form.querySelector(".rp-close").onclick=()=>box.close();
    form.onsubmit=e=>{
      e.preventDefault();
      if(source!==trip() || signature!==source.ids.join(","))return toast("行程已变化，请重新打开");
      if(days.some(d=>!d.ids.length&&!d.hotel || d.hotel&&!d.hotel.name.trim()))return toast("请补全每天的地点或住宿名称");
      source.ids=days.flatMap(d=>d.ids);
      source.schedule={date:form.elements.date.value,days};
      preview=null;historyByTrip.delete(source);save();draw();panel();
      box.close();
      if(e.submitter?.value==="plan")box.addEventListener("close",open,{once:true});
    };
    render();box.showModal();box.scrollTop=0;
  }

  function open() {
    if (batch) endBatch();
    const source=trip(), signature=source.ids.join(",");
    const points=source.ids.map(k=>byId.get(k)).filter(Boolean);
    if (points.length<2 && !(points.length && source.schedule?.days.some(d=>d.hotel))) return toast("请先在行程中添加至少两个地标");
    if (points.length>500) return toast("一次支持 500 个地标，请拆分行程");
    if (points.length!==source.ids.length) return toast("行程有未加载地标，请等数据加载完成再试");
    const box=$("plannerDialog"), controller=new AbortController(), signal=controller.signal;
    const center=map.getCenter(), date=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    const opts=points.map((p,i)=>`<option value="${esc(p.key)}">${i+1} · ${esc(p.label)}</option>`).join("");
    box.innerHTML=`<form>
      <div class="rp-head">${icon("route")}<div><h2>规划巡礼路线</h2><small>${esc(source.name)} · ${points.length} 个地点</small></div>
      <button type="button" aria-label="关闭" class="rp-close">×</button></div>
      <label class="rp-toggle" ${source.schedule?"":"hidden"}><input type="checkbox" name="daily" ${source.schedule?"checked":""}> 沿用分天顺序和住宿安排</label>
      <div class="rp-grid rp-ends">
        <label>起点<select name="from">${opts}<option value="center">地图中心</option></select></label>
        <label>终点<select name="to"><option value="">自动安排</option><option value="return">返回出发地</option><option value="center">地图中心</option>${opts}</select></label>
      </div>
      <fieldset><legend>规划偏好</legend><div class="rp-grid">
        ${Object.entries(names).map(([k,v],i)=>`<label class="rp-choice"><input type="radio" name="preset" value="${k}" ${i?"":"checked"}>${v}
        <small>${["平衡时间、票价和体力","缩短途中用时","优先节省交通费","减少步行与换乘"][i]}</small></label>`).join("")}
      </div></fieldset>
      <div class="rp-grid">
        <label>交通方式<select name="vehicle"><option value="WALKING">步行</option>${localJapan?"":'<option value="BICYCLING">全程骑行</option><option value="DRIVING">全程自驾</option>'}</select></label>
        <label>合并附近场景<select name="radius"><option value="35">35 米内</option><option value="70">70 米内</option><option value="0">不合并</option></select></label>
        <label>每站停留（分钟）<input name="stay" required type="number" min="0" max="240" value="5"></label>
        <label>每段累计步行（分钟）<input name="limit" required type="number" min="1" max="300" value="120"></label>
      </div>
      <label>单次连续步行上限（分钟）<input name="singleWalk" type="number" min="1" max="300" value="60" placeholder="默认同每段累计上限"></label>
      <label class="rp-toggle"><input name="transit" type="checkbox" disabled> 公共交通 <small id="rpService">检查中…</small></label>
      <div id="rpEngine" hidden>
        <label class="rp-toggle" id="rpEstimate"><input name="estimates" type="checkbox" checked> 纳入日本全国铁路、巴士及部分渡轮估算</label>
        <div id="rpLong" hidden>
          <label class="rp-toggle"><input name="air" type="checkbox" checked> 国内航班 · 含机场接驳</label>
          <label class="rp-toggle"><input name="coach" type="checkbox" checked> 高速巴士</label>
          <small>仅比较已收录区间的日间估算，不保证当日有班次。机票与巴士票价待查。</small>
        </div>
        <label class="rp-toggle"><input name="taxi" type="checkbox"> 无公交方案时尝试出租车接驳（10 公里内）</label>
        <label class="rp-toggle" id="rpBike" hidden><input name="islandBike" type="checkbox"> 允许男木岛租用电动自行车（需自行确认借还）</label>
        <small id="rpEstimateNote">铁路参考 2025 年路网，巴士参考 2022 年资料。方向、停站、耗时及换乘均需核实，票价不全时无法确认最低成本。</small>
      </div>
      <details class="rp-advanced"><summary>出行时段与高级设置${glyph("down")}</summary>
      <small>按日本时间筛选班次，默认使用今天的白天时段。</small>
      <label class="rp-toggle"><input type="checkbox" name="multiDay"> 当天赶不上时，尝试次日从上一地点出发</label>
      <div class="rp-times">
        <label>日期（日本时间）<input type="date" name="date" required min="${date}" value="${date}"></label>
        <label>出发<input type="time" name="begin" required value="09:00"></label>
        <label>结束<input type="time" name="finish" required value="20:00"></label>
      </div>
        <label id="rpCompute">公共交通计算<select name="engine"><option value="auto">自动选择</option>
          <option value="local">仅本机</option><option value="server">仅服务器</option></select></label>
        <small id="rpEngineNote"></small>
      <label class="rp-toggle" ${localJapan?"hidden":""}><input name="online" type="checkbox" ${localJapan?"":"checked"}> 使用 Google 实际道路</label>
      <small id="rpHint"></small></details>
      <p role="status"></p><div class="rp-controls"><button type="button" class="rp-cancel">取消</button>
      <button class="rp-go" type="submit">比较四种方案</button></div>
    </form>`;
    const form=box.querySelector("form"), f=form.elements, message=form.querySelector("[role=status]");
    let available=false, commercial=false, regions=[], catalog=null, touched=false, warmup;
    if(source.schedule) f.date.value=source.schedule.date;
    function adjust() {
      for(const field of [f.from,f.to,f.multiDay,f.radius]) field.disabled=f.daily.checked;
      const walk=f.vehicle.value==="WALKING";
      if (catalog) {
        const locations=points.map(p=>p.geo);
        if(f.daily.checked) for(const d of normalizedDays(source)) if(d.hotel)locations.push(d.hotel.geo);
        if ([f.from.value,f.to.value].includes("center")) locations.push([center.lat,center.lng]);
        const nearby=catalog.regions.filter(r=>locations.filter(g=>hybridBus.inside(r,g)).length>=2);
        regions=nearby.filter(r=>locations.filter(g=>hybridBus.inside(r,g,f.date.value)).length>=2);
        const relevant=[...new Map(nearby.flatMap(r=>r.sources).filter(s=>locations.some(g=>hybridBus.inside({sources:[s]},g))).map(s=>[s.id,s])).values()];
        const estimated=s=>s.id==="railguide" || s.id.startsWith("kanto") || s.id.startsWith("japan");
        const guide=relevant.some(estimated);
        if(regions.some(r=>r.id==="japan")) regions=regions.filter(r=>r.id!=="kanto");
        if (guide && f.estimates.checked && regions.some(r=>r.id==="tokyo"))
          regions=regions.filter(r=>r.id==="tokyo" || r.id==="kanto" || r.id==="japan");
        $("rpEstimate").hidden=!guide;
        $("rpEstimateNote").hidden=!guide || !f.estimates.checked;
        f.taxi.closest("label").hidden=!guide || !f.estimates.checked;
        f.estimates.disabled=!guide;
        $("rpLong").hidden=!regions.some(r=>r.id==="japan") || !f.estimates.checked ||
          !locations.some(geo=>distance({geo},{geo:locations[0]})>25000);
        $("rpBike").hidden=!guide || !f.estimates.checked || !locations.some(geo=>lighthouse({geo}));
        const inactive=relevant.filter(s=>!hybridBus.valid(s,f.date.value));
        if (!f.estimates.checked) {
          regions=regions.filter(r=>locations.filter(g=>hybridBus.inside({sources:r.sources.filter(s=>!estimated(s))},g,f.date.value)).length>=2);
        }
        const supported=regions.length && (catalog.server || hybridBus.canRun());
        available=!!(supported || commercial);
        $("rpService").textContent=supported ? regions.map(r=>r.name).join("、") :
          commercial?"駅すぱあと":nearby.length?"所选日期超出时刻表范围或设备不可用":"此区域暂无本地交通数据";
        if (!touched) f.transit.checked=available;
        if (!available) f.transit.checked=false;
        $("rpEngine").hidden=!(walk && ((supported && f.transit.checked) || (guide && !supported)));
        clearTimeout(warmup);
        if(walk && f.transit.checked && locations.some(geo=>distance({geo},{geo:locations[0]})>400))
          warmup=setTimeout(()=>hybridBus.preload(regions,locations,signal,f.engine.value),200);
        $("rpCompute").hidden=$("rpEngine").hidden;
        $("rpEngineNote").hidden=$("rpEngine").hidden;
        f.engine.options[1].disabled=!hybridBus.canRun();
        f.engine.options[2].disabled=!catalog.server;
        $("rpEngineNote").textContent=regions.length ? (
          f.engine.value==="server"?"将路段坐标和出发时间发送至本站。":
          "本机按需缓存约 "+Math.ceil(regions.reduce((n,r)=>n+r.size+hybridBus.localZones(r,locations).reduce((v,[,z])=>v+z.size,0),0)/1024)+" KB。"+
          (f.engine.value==="auto" && catalog.server?"本机不可用时由本站计算。":"")
        )+" "+inactive.map(s=>s.title+" 当日不可用").join("、"):"";
      }
      f.transit.disabled=!available || !walk;
      f.online.disabled=!walk;
      if (!walk) f.online.checked=true;
      f.limit.disabled=!walk;
      $("rpHint").textContent=f.online.checked ?
        "仅在生成时查询，最多 48 段道路、40 次公共交通。自驾不含油费及过路费。" :
        "优先沿日本底图街道估算步行，每分钟 80 米。未匹配路网时用灰色虚线标出，请核对实际通行条件。";
    }
    adjust();
    form.onchange=e=>{if(e.target===f.transit) touched=true;adjust();};
    box.onclose=()=>controller.abort();
    box.querySelectorAll(".rp-close,.rp-cancel").forEach(b=>b.onclick=()=>box.close());
    form.addEventListener("invalid",e=>{
      const section=e.target.closest("details");
      if (section) section.open=true;
    },true);
    box.showModal();
    box.scrollTop=0;
    const services=Promise.all([requestJSON("transit",{signal}).catch(()=>({available:false})),
      hybridBus.catalog().catch(()=>({regions:[],server:false}))]).then(([r,data])=>{
      if (signal.aborted || !box.open || !box.contains(form)) return;
      commercial=r.available && !!viewer.uid;
      catalog=data;
      adjust();
      if (!available && r.available && !viewer.uid) $("rpService").textContent="登录后可用駅すぱあと";
    }).catch(()=>{ if (box.contains(form)) $("rpService").textContent="暂不可用"; });
    form.onsubmit=async e=>{
      e.preventDefault();
      await services;
      if (!box.open || signal.aborted || form.querySelector(".rp-go").disabled) return;
      const cfg={multiDay:f.multiDay.checked,from:f.from.value,to:f.to.value,date:f.date.value,begin:minutes(f.begin.value),finish:minutes(f.finish.value),
        center:{geo:[center.lat,center.lng],label:"地图中心",items:[],id:-1,zone:-1},
        singleWalk:+f.singleWalk.value||null,originalLimit:+f.limit.value,
        preset:f.preset.value,radius:+f.radius.value,stay:+f.stay.value,limit:+f.limit.value,
        online:f.online.checked,transit:f.transit.checked && !f.transit.disabled,vehicle:f.vehicle.value,
        regions,server:catalog?.server,engine:f.engine.value,execution:new Set(),
        islandBike:!$("rpBike").hidden && f.islandBike.checked,estimates:!f.estimates.disabled && f.estimates.checked,expanded:true,
        commercial:commercial && (!regions.length || f.engine.value!=="local")};
      cfg.taxi=cfg.transit && f.taxi.checked && cfg.estimates;
      cfg.air=!$("rpLong").hidden && f.air.checked;
      cfg.coach=!$("rpLong").hidden && f.coach.checked;
      if(f.daily.checked) Object.assign(cfg,{schedule:{days:normalizedDays(source)},radius:0,from:points[0].key,to:"",multiDay:false});
      if(points.length<2 && !cfg.schedule){message.textContent="请勾选住宿安排，或再添加一个地标";return;}
      if (cfg.finish<=cfg.begin) { message.textContent="结束时间需晚于出发时间"; return; }
      const warnings=new Set();
      const inputs=form.querySelectorAll("input,select,.rp-go");
      inputs.forEach(el=>el.disabled=true);
      try {
        const results=await compute(points,cfg,providers(signal,warnings,cfg),(n,total,title)=>{
          message.textContent=`${title ? title+" · 查询班次" : "规划路段"} ${n} / ${total}`;
        });
        if (!box.open || signal.aborted) return;
        if (trip()!==source || signature!==trip().ids.join(",")) throw Error("行程已更新，请关闭后重新规划");
        preview={trip:source,signature,results,cfg,warnings,index:results.findIndex(r=>r.preset===cfg.preset)};
        box.close();
        $("q").value="";
        closeCard();
        show();
      } catch(err) {
        message.textContent=err.message;
        inputs.forEach(el=>el.disabled=false);
        adjust();
      }
    };
  }

  function show() {
    draw();
    panel();
    $("list").scrollTop=0;
    if (map.itinerary) {
      const {path,legs}=map.itinerary;
      const via=legs.flatMap(({route})=>(route?.path||[]).map(geo=>({geo})));
      fit([...path,...via]);
    }
  }
  const price = p=>p.cost==null?"费用未知":"¥"+p.cost.toLocaleString("zh-CN");
  const modeName={taxi:"出租车",air:"飞机",coach:"高速巴士",ropeway:"缆车",manual:"自行安排",walk:"步行",bike:"骑行",drive:"自驾",train:"电车",ferry:"渡轮",bus:"公交",transit:"公共交通"};
  const symbols={
    taxi:"M3 18v-6l3-6h12l3 6v6H3Zm0-6h18M7 15h1m8 0h1M5 18v3m14-3v3M10 6V3h4v3",
    air:"M2 13l8-5V4a2 2 0 014 0v4l8 5v2l-8-2v5l3 2v1l-5-1-5 1v-1l3-2v-5l-8 2Z",
    coach:"M5 19V5Q5 3 8 3h8q3 0 3 2v14H5ZM5 12h14M8 15v1m8-1v1M7 19v3m10-3v3",
    ropeway:"M2 6l20-4M12 4v5M5 9h14v11H5ZM5 15h14M12 9v6",
    walk:"M13 5a1.6 1.6 0 1 0 0-3.2A1.6 1.6 0 0 0 13 5M6 13l1-4 5-2 3 5 4 1M12 7l-2 8-5 6m5-7 5 2 2 5",
    ferry:"M3 13l9-4 9 4-3 6-6-2-6 2zM6 11V5h12v6M10 5V2h4v3M2 22l5-2 5 2 5-2 5 2",
    train:"M5 5Q5 2 12 2T19 5v11q0 2-2 2H7q-2 0-2-2ZM5 11h14M5 6h14M8 14.5h.6m6.8 0h.6M9 18l-3 4m9-4 3 4",
    bus:"M4 17V5q0-2 2-2h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2ZM4 7h16M4 13h16M7 16h1m8 0h1M7 19v2m10-2v2",
    time:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
    link:"M6 18 18 6M7 6h11v11",
    down:"m6 9 6 6 6-6"
  };
  const glyph=k=>symbols[k]? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[k]}"/></svg>`:icon("route");
  const elapsed=s=>(Date.parse(s.end)-Date.parse(s.start))/60000;
  const stayTime=p=>p.legs.reduce((sum,l)=>sum+l.visit,0);
  const travel=p=>p.minutes-stayTime(p);
  const pretty=n=>n>=60?Math.floor(n/60)+" 小时"+(n%60?" "+n%60+" 分钟":""):n+" 分钟";

  function totals(p,known) {
    const moving=travel(p), stay=stayTime(p);
    const other=moving-p.walk;
    const riding=p.legs.reduce((sum,l)=>sum+(l.route?.steps||[]).reduce((n,s)=>
      n+(s.mode!=="walk" && elapsed(s)>0?elapsed(s):0),0),0);
    const ride=Math.max(0,Math.min(other,Math.round(riding)));
    const waiting=p.legs.every(l=>!l.route || l.route.mode==="walk" || l.route.feedsUsed) ? other-ride : 0;
    const vehicle=p.legs.find(l=>l.route && l.route.mode!=="walk")?.route.mode;
    const parts=[["ride",vehicle==="drive"?"自驾":vehicle==="bike"?"骑行":p.legs.some(l=>l.route?.mode==="transit"&&!l.route.feedsUsed)?"乘车含候车":"乘车",other-waiting],
      ["foot","步行",p.walk],["wait","候车及进站",waiting]].filter(([,name,n])=>n>0);
    const amount=p.cost==null && known
      ? "已知 ¥"+known.toLocaleString("zh-CN")+"<small>总价未知</small>" : price(p);
    return `<div class="rp-totals">
      <div class="rp-cost"><span>${amount}</span>${p.changes?"换乘 "+p.changes+" 次":""}</div>
      <div class="rp-caption">${p.gaps?"已规划路段":"途中用时"}${p.estimated||p.approx?"（估算）":""}</div>
      <strong class="rp-number">${moving>=60?Math.floor(moving/60)+"<em>小时</em>":""}${moving%60||moving===0?moving%60+"<em>分钟</em>":""}</strong>
      ${parts.length?`<div class="rp-bar" aria-hidden="true">${parts.map(([c,,n])=>`<i class="${c}" style="flex:${n}"></i>`).join("")}</div>
      <div class="rp-key">${parts.map(([c,label,n])=>`<span class="${c}">${label} <b>${n}</b> 分</span>`).join("")}</div>`:""}
      <div class="rp-stay">${glyph("time")}${p.gaps?"路线不全，暂时无法计算总时长":"另有停留 "+pretty(stay)+"，全程约 "+pretty(p.minutes)}</div>
    </div>`;
  }

  function daySummary(p,cfg) {
    if(p.days<2)return "";
    const days=Array.from({length:p.days},()=>({ride:0,stay:0,gaps:0}));
    let index=0;
    for(const leg of p.legs) {
      days[index].stay+=leg.visit;
      if(leg.resumeDay)index=leg.resumeDay-1;
      days[index].ride+=(leg.route?.minutes||0)+(leg.waitBefore||0);
      if(leg.gap)days[index].gaps++;
    }
    return '<div class="rp-day-summary">'+days.map(({ride,stay,gaps},i)=>{
      const date=new Date(Date.parse(cfg.date)+i*86400000).toISOString().slice(5,10);
      const over=ride+stay+cfg.begin-cfg.finish;
      return `<div><b>第 ${i+1} 天 · ${date}</b><span>途中 ${duration(ride)} · 停留 ${duration(stay)}</span>
        ${gaps?`<em>缺 ${gaps} 段</em>`:over>0?`<em>超时 ${duration(over)}</em>`:""}</div>`;
    }).join("")+"</div>";
  }
  function partialRoute(info,b) {
    if(!info?.origin || info.season)return "";
    const part=info.partial, from=info.origin.nearest, to=info.destination.nearest;
    const hint=(label,s)=>s?`<div>${label} · ${esc(s.name)} · 直线约 ${s.meters} 米</div>`:"";
    const link=part?"https://www.google.com/maps/dir/?api=1&origin="+part.geo.join(",")+
      "&destination="+b.geo.join(",")+"&travelmode=transit":"";
    return `<details class="rp-partial"><summary>${part?"查看已找到的前半程":"查看附近站点"}</summary>
      ${part?`<strong>约 ${part.minutes} 分钟 · 仅供参考，不计入全程</strong>
        ${part.rides.map(s=>`<div>${esc(s.name)} · ${esc(s.from)} → ${esc(s.to)}</div>`).join("")}
        <a target="_blank" rel="noopener" href="${esc(link)}">查询剩余路段 ↗</a>`:hint("起点附近",from)}
      ${hint("终点附近",to)}</details>`;
  }

  function otherWays(leg,next,cfg) {
    if(!leg.alternatives?.length) return "";
    const stay=next.visit?"计入停留 "+pretty(next.visit)+"后，":"";
    const sailing=next.route?.steps?.find(s=>s.sailing && s.mode==="ferry");
    function caution(option) {
      if(leg.reference) return "独立估算，出发时间和后续衔接待确认";
      const late=option.minutes-leg.remaining;
      if(late>0) return stay+"超过当天结束时间 "+pretty(late);
      if(!next.b || next.resumeDay) return "";
      // Only flag a definite miss. A walk to the port or another transfer
      // can require more time, so never promise an unchecked connection.
      const ready=next.arrival+option.minutes-leg.route.minutes+next.visit;
      if(sailing && Date.parse(stamp(cfg.date,ready+10))>Date.parse(sailing.start))
        return stay+"赶不上下段 "+sailing.sailing+" 参考船班（需预留 10 分钟登船）";
      return "仅供本段比较，后续衔接需重新核实";
    }
    const rows=leg.alternatives.map(([name,v])=>{
      const note=caution(v);
      return `<small>${esc(name)} · ${v.estimated||v.approx?"约":""}${duration(v.minutes)} · ${price(v)} · 步行 ${v.walk} 分${note?`<strong>${esc(note)}</strong>`:""}</small>`;
    });
    return `<details class="rp-other"><summary>其他走法 · ${rows.length}</summary>
      ${rows.join("")}${leg.walkExcluded?`<small>已排除步行超过 ${cfg.limit} 分钟的走法</small>`:""}</details>`;
  }

  function timeline(p,cfg) {
    const changes=new Map(routeTransfers(p.legs).map(c=>[c.step,c]));
    return p.legs.map(({a,b,visit,reason,reference,resumeDay,waitBefore,alternatives,diagnostic,confirm,route:r},i)=>{
      const direction=b && "https://www.google.com/maps/dir/?api=1&origin="+a.geo.join(",")+
        "&destination="+b.geo.join(",")+"&travelmode="+({walk:"walking",bike:"bicycling",drive:"driving"}[r?.mode]||"transit");
      const steps=r?.steps||[];
      const rides=steps.filter(s=>s.mode!=="walk");
      const num=i && a===p.path[0]?"返":i+1, scene=a.items[0];
      const src=scene && safe(scene.image||scene.w.cover);
      const nav=b?`<a href="${esc(direction)}" target="_blank" rel="noopener" aria-label="导航至${esc(b.label)}">导航${glyph("link")}</a>`:"";
      const manual=`<div class="rp-custom"><input type="number" min="1" max="1440" required aria-label="自行安排用时（分钟）" placeholder="分钟" value="${r?.mode==="manual"?r.minutes:""}"><button data-custom="${i}">自行安排</button></div>`;
      const info=!b?"":!r?`<div class="rp-gap"><small class="rp-status missing">路线缺失</small>${esc(reason||"未找到路线")} ${nav}${partialRoute(diagnostic,b)}${manual}</div>`:
        `<div class="rp-leg" style="--line:${routeColors[r.approx?"gap":rides[0]?.mode||r.mode]}">

          <small class="rp-status ${confirm||reference||r.mode==="manual"?"check":r.estimated||r.approx?"estimate":"complete"}">${confirm||reference||r.mode==="manual"?"需要确认":r.estimated||r.approx?"估算路线":"完整路线"}</small>
          ${reference?'<small class="rp-reference">独立估算 · 上段抵达时间待定</small>':""}
          <div class="rp-segment"><b>${glyph(rides[0]?.mode||r.mode)}${r.estimated||r.approx||r.street?"约 ":""}${pretty(r.minutes)}</b>
            <span>${r.mode==="transit"?price(r):r.street?"沿街步行 · "+r.meters+" 米":r.source==="ogijima"?"步行参考用时":r.approx?"直线估算":modeName[r.mode]}${r.changes?" · 换乘 "+r.changes+" 次":""}</span>${nav}</div>
          ${r.mode==="manual"?manual:""}
          ${steps.map(s=>{
            const mins=elapsed(s);
            const [label,head]=s.mode==="walk"?["步行"]:(s.name||modeName[s.mode]).split(" · ");
            const wait=s.wait>0?(s.mode==="taxi"?"候车 ":s.mode==="air"?"值机及候机 ":s.mode==="ferry"?"候船及换乘 ":s.mode==="bike"?"取车及换乘 ":"进站及等候 ")+s.wait+" 分":"";
            const fare=s.continued?"联程":s.fare!=null?(s.fareEstimate?"约 ":"")+(s.combined?"联程 ":"")+"¥"+s.fare:"";
            const change=changes.get(s);
            const transfer=change?`<button class="rp-transfer" data-transfer="${change.num}" ${change.to&&change.from?'title="在地图上查看换乘站"':"disabled"}>
              <strong>换${change.num}</strong><span>${esc(change.exit&&change.exit!==change.name?change.exit+" → "+change.name:change.name)}</span>
              ${change.to&&change.from?icon("pin"):""}</button>`:"";
            return `${transfer}<div class="rp-step ${s.mode==="walk"?"foot":s.mode==="train"?"rail":"bus"}">
              ${glyph(s.mode)}<div><b>${esc(label)}</b>${s.estimated?'<em>估算</em>':""}
              ${s.estimated && s.operator?`<small>${esc(s.operator)}</small>`:""}
              ${head?`<small>${esc(head)}</small>`:""}
              ${s.mode!=="walk"?`<small>${esc(s.origin)} → ${esc(s.destination)}</small>`:""}
              ${s.sailing?`<small>参考${s.mode==="ferry"?"开船":"发车"} ${esc(s.sailing)}</small>`:""}
              ${s.checkUrl && /^https:\/\//.test(s.checkUrl)?`<small><a href="${esc(s.checkUrl)}" target="_blank" rel="noopener">核对${s.mode==="ferry"?"船班":s.mode==="air"?"航班":s.mode==="coach"?"巴士":s.mode==="ropeway"?"缆车":"接驳"} ↗</a></small>`:""}
              ${s.exit?`<small>抵达后出站 ${s.exit} 分</small>`:""}${wait?`<small>${wait}</small>`:""}</div>
              <div class="rp-step-time">${mins>0?Math.ceil(mins)+" 分":""}${fare?"<small>"+fare+"</small>":""}</div></div>`;
          }).join("")}
          ${otherWays(p.legs[i],p.legs[i+1],cfg)}
        </div>`;
      return `<div class="rp-stage"><div class="rp-stop"><span>${num}</span>
        <button data-stop="${i}"><span><b>${esc(a.label)}</b><small>${a.hotel?"过夜点":visit?"停留 "+visit+" 分钟":num==="返"?"返回起点":"不作停留"}</small></span>
        ${src?`<img src="${src}" loading="lazy" alt="">`:""}</button></div>
        ${a.items.length>1 && num!=="返"?`<details class="rp-scenes"><summary>${a.items.length} 个场景</summary>${a.items.map(s=>`<button data-scene="${esc(s.key)}">${esc(s.label)} · ${esc(s.w.title)}</button>`).join("")}</details>`:""}
        ${waitBefore?`<b class="rp-reference">等待运营时段 ${waitBefore} 分钟</b>`:""}${resumeDay?`<b class="rp-reference">第 ${resumeDay} 天 · 从此处继续</b>`:""}${info}</div>`;
    }).join("");
  }
  function legend(plan) {
    const modes=new Set();
    for(const {b,route:r} of plan.legs) {
      if(!b) continue;
      if(!r || r.approx) modes.add("gap");
      else if(r.segments) for(const s of r.segments) {
        if(s.mode==="walk" && s.path.length===2 && !accessPaths.has(s)) {
          if(distance({geo:s.path[0]},{geo:s.path[1]})>=5) modes.add("gap");
        } else modes.add(s.mode);
      } else modes.add(r.mode);
      if(r?.offsets?.some(d=>d>15) || r?.segments?.some(s=>accessPaths.get(s)?.offsets.some(d=>d>15))) modes.add("gap");
    }
    return [...modes].map(m=>`<span style="--line:${routeColors[m]}" class="rp-line-${m}">${m==="gap"?"示意连线":m==="train"?"轨道":modeName[m]}</span>`).join("");
  }
  function renderList() {
    const active=currentPlan();
    if (!active || $("q").value || batch) return false;
    $("pickTools").hidden=true;
    const {results,index,cfg,warnings}=active, p=results[index];
    const issues=[...warnings];
    const canRetry=p.gaps && cfg.transit && !cfg.schedule && !cfg.demo && !cfg.custom && !cfg.commercial;
    const walkRetry=[30,45,60].find(v=>v>cfg.limit);
    const longer=[30,45,60].filter(v=>v>walkRetry);
    const pending=p.legs.filter(l=>l.confirm).length;
    if(p.legs.some(l=>l.route?.steps?.some(s=>s.fareEstimate)))issues.push("东京地铁与都营地铁按成人普通票及线路里程估算，实际计费距离、联程和优惠可能不同。");
    if (p.preset==="price" && p.cost!=null && p.hasUnknownFare)
      issues.push("仅比较已知票价，部分候选路线票价未知");
    if (p.preset==="price" && p.cost==null) issues.push("缺少票价，无法确认最低成本");
    if (p.legs.some(l=>l.route?.estimated)) issues.push("含交通估算，请核实线路方向、停站、班次及票价");
    if (p.legs.some(l=>l.route?.feedsUsed?.includes("seto"))) issues.push("船班按常规航次预排，至少预留 10 分钟登船。请确认当日停航、返程末班及租车归还时间。");
    if (cfg.custom?.size) issues.push("自行安排的时长只用于本次预览。保持当前顺序，按本地交通数据重新估算后续路段。");
    if (p.gaps) issues.push(p.gaps+" 段缺少路线。后续从设定的起始时刻独立计算，实际衔接待确认。");
    if (p.late) issues.push("超出结束时间 "+duration(p.late));
    if (p.excess) issues.push(p.excess+" 段超出步行上限，可调高上限或更换起终点");
    if (p.preset!=="price" && p.legs.some(l=>l.route?.feedsUsed && !l.route.estimated && l.route.cost==null)) issues.push("部分公交未公布票价，无法确认总价");
    if (p.legs.some(l=>l.route?.street || l.route?.segments?.some(s=>accessPaths.has(s)))) issues.push("沿街步行根据 OpenStreetMap / Protomaps 底图估算，未验证通行权和站内通道。接驳时间沿用交通方案。");
    const ogiLegs=p.legs.filter(l=>l.route?.source==="ogijima").length;
    if (ogiLegs) issues.push("男木港与灯塔之间未匹配沿街路径，单程步行参考用时约 "+ogiMinutes+" 分钟");
    if (p.approx>ogiLegs) issues.push((p.approx-ogiLegs)+" 段为直线估算");
    if (cfg.transit) {
      if(p.days===31 && !cfg.schedule) issues.push("自动分天上限为 31 天，请拆分较长的行程");
      if (p.legs.some(l=>l.route?.feedsUsed?.includes("toei"))) issues.push("都营轨道票价按站间表估算，进站及换乘请预留时间");
      if (cfg.execution?.size) issues.push("交通查询 · "+[...cfg.execution].join("、"));
      if (p.legs.some(l=>l.route?.feedsUsed)) issues.push("站间为示意连线，换乘及步行时间为估算，请核实实际通道");
      else if (!p.legs.some(l=>l.route?.mode==="transit")) issues.push("当前方案未采用公共交通");
      else issues.push("班次及票价来自駅すぱあと，公交线路为示意连线");
    }
    else if (cfg.vehicle==="WALKING") issues.push("仅比较步行方案，不含公共交通");
    if (new Set(results.map(r=>r.path.map(s=>s.id).join()+"/"+r.minutes+"/"+r.cost+"/"+r.walk+"/"+r.changes)).size===1)
      issues.push("当前条件下四种偏好结果一致");
    if (cfg.vehicle==="DRIVING") issues.push("自驾不含油费、过路费和停车费");
    const feedsUsed=new Set(p.legs.flatMap(l=>l.route?.feedsUsed||[]));
    const credits=(cfg.regions||[]).flatMap(r=>r.sources).filter(s=>feedsUsed.has(s.id));
    const known=p.legs.reduce((sum,{route})=>sum+(route?.cost ??
      (route?.steps||[]).reduce((v,s)=>v+(s.continued?0:s.fare||0),0)),0);
    const list=$("list");
    $("summary").textContent="";
    if (cfg.demo) $("title").textContent=cfg.demo+" · 示例行程";
    list.innerHTML=`<section id="rpResults" class="${cfg.demo?"rp-demo":""}">
      <div class="rp-tabs" aria-label="切换方案">${results.map((r,i)=>`<button aria-pressed="${i===index}" data-preset="${i}">${names[r.preset]}
        <small>${r.gaps?"路线不全":duration(travel(r))}</small></button>`).join("")}</div>
      ${totals(p,known)}${daySummary(p,cfg)}
      ${p.legs.some(l=>l.route?.steps?.some(s=>s.name?.includes("British Hills")))?'<p class="rp-sea-note">British Hills 接驳车须提前预约。请在前一天 17:00 前联系设施，确认班次和乘车资格。</p>':""}
      ${p.legs.some(l=>l.route?.steps?.some(s=>s.name?.includes("TAIYO")))?'<p class="rp-sea-note">奈留岛需在福江港换船。航班和船班按参考时刻估算，请确认当日运营和换乘余量。</p>':""}
      ${p.legs.some(l=>l.route?.taxiBudget)?'<p class="rp-sea-note">出租车按道路估算，候车 5 分钟、时速 24 公里。预算按首公里 ¥500、之后每 250 米 ¥100 试算，不含附加费。请确认实际车费、车辆和通行方向。</p>':""}
      ${pending?`<p class="rp-sea-note">${pending} 段需要确认 · 请核对班次、预约或额外接驳。</p>`:""}
      ${cfg.retryWalk?`<p class="rp-sea-note">此方案每段最多步行 ${cfg.limit} 分钟。</p>`:""}
      ${canRetry && (!cfg.multiDay || walkRetry || (!cfg.taxi && cfg.estimates))?`<div class="rp-retry">
        ${!cfg.taxi && cfg.estimates?'<button data-retry-taxi>尝试出租车接驳</button>':""}
        ${!cfg.multiDay?'<button data-retry-days>尝试分天规划</button>':""}
        ${walkRetry?`<button data-retry-walk>放宽至每段步行 ${walkRetry} 分钟</button>`:""}
        ${!cfg.multiDay && walkRetry?`<button data-retry-both>分天并放宽至每段步行 ${walkRetry} 分钟</button>`:""}
        ${longer.length?`<details><summary>更多步行选项</summary>${longer.map(n=>`<button data-retry-long="${n}">允许每段累计步行 ${n} 分钟</button>`).join("")}</details>`:""}
      </div>`:""}
      ${p.days>1?`<p class="rp-sea-note">预计 ${p.days} 天 · 不含过夜时间。${cfg.schedule?"按已保存的分天顺序规划。":"应用顺序后，可在「分天与住宿」调整每天的地点。"}</p>`:""}
      ${p.gaps||p.late?`<p class="rp-alert">${p.gaps?p.gaps+" 段未找到合适路线":"超过预计结束时间 "+pretty(p.late)}</p>`:""}
      <div class="rp-route-heading"><b>巡礼路线</b><span>${new Set(p.path.filter(s=>!s.gateway && !s.hotel)).size} 个地点${p.path.some(s=>s.gateway)?" · 含换乘站":""}</span></div>
      ${p.legs.some(l=>l.route?.feedsUsed?.includes("seto"))?'<p class="rp-sea-note">离岛巡礼 · 请核对当日船班及返程末班。租车需自行确认并归还。</p>':""}
      ${p.legs.some(l=>l.route?.feedsUsed?.some(id=>["air","coach","regional"].includes(id)))?'<p class="rp-sea-note">跨区与特色交通为示意线路，候乘和耗时按经验估算，请核对运营时间与余票。</p>':""}
      <div class="rp-map-key">${legend(p)}</div>
      ${tracing?.plan===p && tracing.done<tracing.total?'<small id="rpTracing" role="status">正在补全步行路线…</small>':""}
      <div class="rp-timeline">${timeline(p,cfg)}</div>
      ${["localhost","127.0.0.1"].includes(location.hostname) && p.legs.some(l=>l.b)?'<details class="rp-history"><summary>离岛参考 · 查询历史航路</summary><p>国土交通省 N09（2012 年加工资料），仅供本地非商用参考。可能已停航，不参与路线计算。</p><button data-history>加载历史航路</button></details>':""}
      <details class="rp-notes"><summary>计算说明与数据来源</summary>
        <div class="rp-warning">${issues.map(t=>`<p>${esc(t)}</p>`).join("")}</div>
        ${credits.map(s=>`<small class="rp-credit"><a href="${esc(s.credit)}" target="_blank" rel="noopener">${esc(s.publisher)} ${esc(s.title)}（加工）</a> ${s.geometryCredit?`<a href="${esc(s.geometryCredit)}" target="_blank" rel="noopener">巴士路网</a>`:""} ${s.brtCredit?`<a href="${esc(s.brtCredit)}" target="_blank" rel="noopener">东京 BRT</a>`:""} ${s.ferryCredit?`<a href="${esc(s.ferryCredit)}" target="_blank" rel="noopener">东京湾渡轮</a>`:""} <a href="https://creativecommons.org/${s.license==="CC0 1.0"?"publicdomain/zero/1.0":"licenses/by/4.0"}/" target="_blank" rel="noopener">${esc(s.license)}</a></small>`).join("")}
        <p>${cfg.demo?"示例预览不会修改原行程。":"保存地标顺序、分天和过夜点，出行时请核对路线和道路通行情况。"}</p>
      </details>
      <div class="rp-controls"><button data-dismiss>返回列表</button><button class="rp-go" data-apply>${cfg.demo?"另存为新行程":active.applied===index?"已应用":"应用顺序"}</button></div>
    </section>`;
    const root=$("rpResults");
    root.onclick=async e=>{
      const target=e.target.closest("button");
      if (!target || active!==currentPlan()) return;
      const d=target.dataset;
      if ("retryLong" in d || "retryTaxi" in d || "retryDays" in d || "retryWalk" in d || "retryBoth" in d) {
        const walk="retryLong" in d || "retryWalk" in d || "retryBoth" in d, original=target.textContent;
        const buttons=root.querySelectorAll(".rp-retry button");
        const controller=new AbortController(), warnings=new Set();
        const next={...cfg,preset:p.preset,execution:new Set(),
          multiDay:cfg.multiDay || "retryDays" in d || "retryBoth" in d, taxi:cfg.taxi || "retryTaxi" in d,
          ...(walk?{limit:+d.retryLong||walkRetry,retryWalk:true}:{})};
        buttons.forEach(b=>b.disabled=true);
        target.textContent="正在重算…";
        try {
          const points=trip().ids.map(id=>byId.get(id));
          const results=await compute(points,next,providers(controller.signal,warnings,next),(n,total,title)=>{
            if(active!==currentPlan() || active.index!==index) controller.abort();
            target.textContent=(title||"重算")+" · "+n+" / "+total;
          });
          if(active===currentPlan() && active.index===index) {
            if(results[index].gaps>=p.gaps) return toast("未减少缺失路段，已保留原方案");
            preview={...active,results,cfg:next,warnings,applied:null};
            show();
          }
        } catch {if(!controller.signal.aborted)toast("重新规划失败，请重试");}
        finally {controller.abort();buttons.forEach(b=>b.disabled=false);target.textContent=original;}
        return;
      }
      if("history" in d){
        const section=target.parentElement;
        target.disabled=true;
        try {
          const {ports,routes}=await requestJSON("ferry-reference");
          section.insertAdjacentHTML("beforeend",`<select aria-label="参考路段">${p.legs.filter(l=>l.b).map(({a,b},i)=>`<option value="${i}" ${p.legs.findIndex(l=>l.gap)===i?"selected":""}>${esc(a.label)} → ${esc(b.label)}</option>`).join("")}</select>
            <input type="search" placeholder="港口、岛名或运营商" aria-label="查询历史航路"><div></div>`);
          target.remove();
          const update=()=>{
            const {a,b}=p.legs[section.querySelector("select").value];
            const keyword=section.querySelector("input").value.trim().toLowerCase();
            const hits=[];
            for(const [u,v,operator,name,mins] of routes){
              const x=ports[u],y=ports[v];
              if(![...x.slice(2),...y.slice(2),operator,name].join(" ").toLowerCase().includes(keyword))continue;
              const km=(distance(a,{geo:x})+distance(b,{geo:y}))/1000;
              if(keyword || km<100) hits.push({km,text:x[2]+" → "+y[2]+" · "+mins+" 分 · "+operator});
            }
            section.querySelector("div").innerHTML=hits.sort((x,y)=>x.km-y.km).slice(0,6).map(h=>
              `<p>${esc(h.text)}<small>两端直线接驳合计约 ${h.km.toFixed(1)} 公里</small></p>`).join("")||"未找到邻近航路";
          };
          section.oninput=update;update();
        } catch {target.textContent="本机未准备历史航路数据";}
        return;
      }
      if ("custom" in d) {
        const input=target.previousElementSibling;
        if(!input.reportValidity()) return;
        const {a,b}=p.legs[Number(d.custom)], controller=new AbortController();
        const custom=new Map(cfg.custom);
        custom.set(a.id+"/"+b.id,input.valueAsNumber);
        const next={...cfg,custom,fixedPath:p.path,online:false,commercial:false};
        const warnings=new Set();
        target.disabled=true;
        target.textContent="重算中…";
        try {
          const provider=providers(controller.signal,warnings,next);
          provider.road=async(a,b)=>{
            const route=p.legs.find(l=>l.a===a && l.b===b)?.route;
            return route && route.mode!=="transit"?route:null;
          };
          const results=await compute(p.path.flatMap(s=>s.items),next,provider);
          if(active===currentPlan() && active.index===index) {
            preview={...active,results,cfg:next,warnings};
            show();
          }
        } catch { toast("重算未完成，请重试"); }
        finally {controller.abort();target.disabled=false;target.textContent="自行安排";}
        return;
      }
      if ("transfer" in d) {
        const c=routeTransfers(p.legs)[Number(d.transfer)-1];
        if(c?.from&&c.to)fit([{geo:c.from},{geo:c.to}]);
        return;
      }
      if ("preset" in d) {active.index=Number(d.preset); show();}
      if ("dismiss" in d) {preview=null; show();}
      if ("scene" in d) selectFromList(byId.get(d.scene));
      if ("stop" in d) {
        const s=p.path[Number(d.stop)];
        if (s.items.length) selectFromList(s.items[0]); else fit([s]);
      }
      if ("apply" in d) {
        const next=[...new Set(p.path)].flatMap(s=>s.items.map(q=>q.key));
        const schedule=planDays(p,cfg);
        if (cfg.demo) {
          preview=null;
          return addPlan({name:cfg.demo+" · 取景地巡礼",ids:next,schedule});
        }
        if (next.length!==trip().ids.length) return toast("地标数量发生变化，请重新规划");
        if (!historyByTrip.has(trip())) historyByTrip.set(trip(),{ids:[...trip().ids],schedule:trip().schedule});
        trip().schedule=schedule;
        trip().ids=next;
        active.signature=next.join(",");
        active.applied=index;
        save(); draw(); panel(); toast("已保存顺序，可撤销");
      }
    };
    return true;
  }
  function canUndo() {
    const ids=historyByTrip.get(trip())?.ids;
    return ids && ids.length===trip().ids.length && trip().ids.every(k=>ids.includes(k));
  }
  function undo() {
    if (!canUndo()) return;
    Object.assign(trip(),historyByTrip.get(trip()));
    historyByTrip.delete(trip());
    preview=null; save(); show();
  }
  return {taxiLink,longAccess,gapReason,open,editDays,demo,prepareMap,renderList,undo,canUndo,compute,group,order,providers};
})();
if (typeof module!=="undefined") module.exports=planner;
