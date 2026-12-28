// Public feeds can run on either side. Commercial providers remain server-only.
const hybridBus=(()=>{
  const base="/v1/pilgrimage/bus/";
  const inside=(region,[lat,lng],date)=>region.sources.some(({bounds:[s,w,n,e],start,end})=>
    (!date || (start<=date && date<=end)) && lat>=s && lat<=n && lng>=w && lng<=e);
  const valid=(region,date)=>date>=region.start && date<=region.end;
  const canRun=()=>typeof Worker!=="undefined";
  function preferServer(region) {
    return !canRun() || (navigator.deviceMemory<=2 && region.size>1024*1024)
      || (navigator.connection?.saveData && region.size>512*1024);
  }

  const downloads=new Map();
  function readPack(url,signal){
    let task=downloads.get(url);
    if(!task || task.signal.aborted){
      task={signal,promise:download(url,signal).finally(()=>{
        if(downloads.get(url)===task)downloads.delete(url);
      })};
      downloads.set(url,task);
    }
    // Each worker transfers ownership of its buffers.
    return task.promise.then(buffer=>buffer.slice(0));
  }
  function preload(regions,locations,signal,engine){
    if(signal.aborted || !canRun() || engine==="server" || navigator.connection?.saveData)return;
    const region=regions.find(r=>r.id==="japan")||regions[0];
    if(!region || (engine!=="local" && preferServer(region)))return;
    const urls=[base+region.id+"/"+region.version];
    for(const [id,z] of localZones(region,locations).slice(0,4))urls.push(base+id+"/"+z.version);
    for(const url of urls)readPack(url,signal).catch(()=>{});
  }
  async function download(url,signal) {
    // A versioned URL also works with the normal HTTP cache when the browser
    // disallows Cache Storage (e.g. private mode).
    let cache,hit;
    try {
      cache=await caches.open("atlas-public-bus-v1");
      hit=await cache.match(url);
      if (hit) return await hit.arrayBuffer();
    } catch { if (hit) await cache.delete(url).catch(()=>{}); }
    const response=await fetch(url,{signal});
    if (!response.ok) throw Error("无法下载公共交通数据");
    const pack=await response.clone().arrayBuffer();
    if (cache) {
      try {
        await cache.put(url,response);
        const prefix=url.slice(0,url.lastIndexOf("/")+1);
        for (const req of await cache.keys()) {
          const path=new URL(req.url).pathname;
          if (path.startsWith(prefix) && path!==url) await cache.delete(req);
        }
      } catch { /* Storage quota is optional. */ }
    }
    return pack;
  }

  function localZones(region,points) {
    const cells=new Set();
    for(const [lat,lon] of points)
      for(let x=Math.floor((lat-.065)*5);x<=Math.floor((lat+.065)*5);x++)
        for(let y=Math.floor((lon-.085)*5);y<=Math.floor((lon+.085)*5);y++) cells.add(x*1000+y);
    return Object.entries(region.zones||{}).filter(([,z])=>z.cells.some(c=>cells.has(c)));
  }
  function inBrowser(url,signal,region) {
    let worker,loaded;
    const close=()=>{worker?.terminate();worker=null;};
    signal.addEventListener("abort",close,{once:true});
    // The planner asks legs sequentially, so a single worker needs one pending reply.
    return async query=>{
      const zones=localZones(region,[query.origin,query.destination]);
      const selected=zones.map(([id])=>id).join(",");
      if(loaded!==selected) close();
      const packs=worker ? [] : await Promise.all([url,...zones.map(([id,z])=>base+id+"/"+z.version)]
        .map(path=>readPack(path,signal)));
      loaded=selected;
      signal.throwIfAborted();
      worker ||= new Worker("/atlas-bus.js?v=10");
      return new Promise((resolve,reject)=>{
        const finish=(fn,value)=>{
          clearTimeout(timer);
          signal.removeEventListener("abort",fail);
          fn(value);
        };
        const fail=()=>{close();finish(reject,Error("本机计算不可用"));};
        const timer=setTimeout(fail,12000);
        signal.addEventListener("abort",fail,{once:true});
        worker.onerror=fail;
        worker.onmessageerror=fail;
        worker.onmessage=event=>finish(resolve,event.data);
        worker.postMessage({packs,query},packs);
      });
    };
  }

  function router(cfg,signal,warnings) {
    const clients=new Map(),memo=new Map();
    const used=cfg.execution=new Set();
    let count=0;
    return async (a,b,departure)=>{
      const date=new Date(Date.parse(departure)+9*3600000).toISOString().slice(0,10);
      const matches=cfg.regions.filter(r=>inside(r,a.geo,date) && inside(r,b.geo,date));
      const network=cfg.estimates && matches.find(r=>r.id==="japan" || r.id==="kanto");
      const region=(cfg.estimates && matches.find(r=>r.id==="tokyo")) || matches.find(r=>r.id!=="kanto" && r.id!=="japan");
      if (network) {
        const original=region ? await calculate(region,a,b,departure) : [];
        if (original.some(x=>!x.estimated && x.minutes<=16 && !x.changes)) return original;
        const extra=await calculate(network,a,b,departure);
        // Prefer scheduled connections for comparable journeys.
        return original.concat(extra.filter(x=>!original.some(y=>y.minutes<=x.minutes+5 && y.walk<=x.walk+3)));
      }
      if (!region) {
        warnings.add("部分路段超出已接入的交通范围或时刻表日期");
        return [];
      }
      return calculate(region,a,b,departure);
    };
    async function calculate(region,a,b,departure) {
      const url=base+region.id+"/"+region.version;
      const query={origin:a.geo,destination:b.geo,departure,sort:"time",
        expanded:cfg.expanded!==false,estimates:!!cfg.estimates,air:!!cfg.air,coach:!!cfg.coach,islandBike:!!cfg.islandBike,walkLimit:cfg.limit};
      const key=url+JSON.stringify(query);
      if (memo.has(key)) return memo.get(key);
      if (!clients.has(url)) {
        const local=inBrowser(url,signal,region);
        const server=async value=>{
          if (++count>40) throw Error("本次服务器公共交通查询已达 40 次");
          const result=await requestJSON(url.slice("/v1/pilgrimage/".length),{
            method:"POST",headers:{"Content-Type":"application/json","X-Atlas":"1"},
            signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),body:JSON.stringify(value)});
          return result.routes;
        };
        const options={};
        if (canRun() && cfg.engine!=="server") options.local=local;
        if (cfg.server && cfg.engine!=="local") options.server=server;
        const order=preferServer(region)?["server","local"]:["local","server"];
        clients.set(url,{options,order});
      }
      const {options,order}=clients.get(url);
      for (const name of order) {
        if (!options[name]) continue;
        try {
          const routes=await options[name](query);
          used.add(name==="server"?"服务器":"本机");
          memo.set(key,routes);
          return routes;
        } catch(e) {
          signal.throwIfAborted();
          delete options[name];
          warnings.add((name==="server"?"服务器":"本机")+"公共交通计算失败"+
            (Object.keys(options).length?"，已尝试切换":"，未纳入该来源"));
        }
      }
      return [];
    };
  }
  return {inside,valid,canRun,router,localZones,preload};
})();
