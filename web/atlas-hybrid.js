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

  const downloads=new Map(),buffers=new Map();
  let bytes=0;
  const maxBytes=(navigator.deviceMemory<=2?8:32)*1024*1024;
  function readPack(url,signal){
    signal.throwIfAborted();
    const cached=buffers.get(url);
    if(cached) {
      buffers.delete(url);
      buffers.set(url,cached);
      return Promise.resolve(cached.slice(0));
    }
    let task=downloads.get(url);
    if(!task || task.signal.aborted){
      task={signal,promise:download(url,signal).then(buffer=>{
        if(!signal.aborted && buffer.byteLength<=maxBytes && !buffers.has(url)) {
          while(bytes+buffer.byteLength>maxBytes) {
            const first=buffers.keys().next().value;
            bytes-=buffers.get(first).byteLength;
            buffers.delete(first);
          }
          buffers.set(url,buffer);
          bytes+=buffer.byteLength;
        }
        return buffer;
      }).finally(()=>{
        if(downloads.get(url)===task)downloads.delete(url);
      })};
      downloads.set(url,task);
    }
    // Each worker transfers ownership of its buffers.
    return task.promise.then(buffer=>buffer.slice(0));
  }
  function preload(regions,locations,signal,engine){
    if(signal.aborted || !canRun() || engine==="server" || navigator.connection?.saveData)return;
    // A direct local service can satisfy short trips without the national feed.
    const local=regions.find(r=>r.id==="tokyo")||regions.find(r=>!["kanto","japan"].includes(r.id));
    const region=local||regions.find(r=>r.id==="japan")||regions[0];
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
  // A worker belongs to exactly one request until its response arrives.
  // The cache key includes the specific bus shards, even across map revisions.
  const idle=new Map(),capacity=navigator.deviceMemory<=2?1:2;
  function discard(key){
    const item=idle.get(key);
    if(!item)return;
    clearTimeout(item.timer);
    item.worker.terminate();
    idle.delete(key);
  }
  function release(key,worker){
    worker.onmessage=worker.onmessageerror=worker.onerror=null;

    discard(key);
    if(idle.size>=capacity)discard(idle.keys().next().value);
    idle.set(key,{worker,timer:setTimeout(()=>discard(key),45000)});
  }
  // Separate from the two live graphs so a trip through several regions
  // can reuse its legs after the graph has been evicted.
  const recent=new Map();
  let catalogTask,validUntil=0;
  function catalog(){
    if(!catalogTask || performance.now()>=validUntil){
      validUntil=performance.now()+60000;
      catalogTask=requestJSON("bus").catch(err=>{validUntil=0;throw err;});
    }
    return catalogTask;
  }
  window.addEventListener("pagehide",()=>{
    for(const key of idle.keys())discard(key);
    recent.clear();buffers.clear();bytes=0;
    validUntil=0;
  });
  function inBrowser(url,signal,region) {
    return async query=>{
      signal.throwIfAborted();
      const zones=localZones(region,[query.origin,query.destination]);
      const urls=[url,...zones.map(([id,z])=>base+id+"/"+z.version)];
      const key=urls.join("|");
      const exact=key+JSON.stringify(query);
      const hit=recent.get(exact);
      if(hit && hit.engine===Worker && hit.until>performance.now())return hit.routes;
      const item=idle.get(key);
      if(item && !(item.worker instanceof Worker))discard(key);
      const warm=idle.get(key);
      if(warm){
        clearTimeout(warm.timer);
        idle.delete(key);
      }
      if(!warm && idle.size>=capacity)discard(idle.keys().next().value);
      const packs=warm?[]:await Promise.all(urls.map(path=>readPack(path,signal)));
      signal.throwIfAborted();
      const worker=warm?.worker || new Worker("/atlas-bus.js?v=21");
      return new Promise((resolve,reject)=>{
        function finish(ok,value){
          clearTimeout(timer);
          signal.removeEventListener("abort",fail);
          worker.onmessage=worker.onmessageerror=worker.onerror=null;
          if(ok){
            release(key,worker);
            if(recent.size>=128)recent.delete(recent.keys().next().value);
            recent.set(exact,{routes:value,engine:Worker,until:performance.now()+300000});
            resolve(value);
          }
          else {worker.terminate();reject(Error("本机计算不可用"));}
        }
        const fail=()=>finish(false);
        const timer=setTimeout(fail,12000);
        signal.addEventListener("abort",fail,{once:true});
        worker.onerror=worker.onmessageerror=fail;
        worker.onmessage=event=>finish(true,event.data);
        try{worker.postMessage({packs,query},packs);}catch{fail();}
      });
    };
  }

  function router(cfg,signal,warnings) {
    const clients=new Map(),memo=new Map();
    const used=cfg.execution=new Set();
    let count=0;
    const router=async (a,b,departure,access)=>{
      const date=new Date(Date.parse(departure)+9*3600000).toISOString().slice(0,10);
      const matches=cfg.regions.filter(r=>inside(r,a.geo,date) && inside(r,b.geo,date));
      const network=cfg.estimates && matches.find(r=>r.id==="japan" || r.id==="kanto");
      const region=(cfg.estimates && matches.find(r=>r.id==="tokyo")) || matches.find(r=>r.id!=="kanto" && r.id!=="japan");
      if (network) {
        if(access && network.id==="japan")return calculate(network,a,b,departure,access);
        const original=region ? await calculate(region,a,b,departure) : [];
        if (original.some(x=>!x.estimated && x.minutes<=16 && !x.changes)) return original;
        const extra=await calculate(network,a,b,departure);
        if(!original.length) return extra;
        // Prefer scheduled connections for comparable journeys.
        return original.concat(extra.filter(x=>!original.some(y=>y.minutes<=x.minutes+5 && y.walk<=x.walk+3)));
      }
      if (!region) {
        warnings.add("部分路段超出已接入的交通范围或时刻表日期");
        return Object.assign([],{diagnostic:{coverage:true}});
      }
      return calculate(region,a,b,departure);
    };
    router.multiSource=true;
    return router;
    async function calculate(region,a,b,departure,access) {
      const url=base+region.id+"/"+region.version;
      const query={...access,origin:a.geo,destination:b.geo,departure,sort:"time",diagnose:region.id==="japan",
        expanded:cfg.expanded!==false,estimates:!!cfg.estimates,air:!!cfg.air,coach:!!cfg.coach,islandBike:!!cfg.islandBike,walkLimit:cfg.limit,singleWalkLimit:cfg.singleWalk||null};
      const key=url+JSON.stringify(query);
      if (memo.has(key)) return memo.get(key);
      if (!clients.has(url)) {
        const local=inBrowser(url,signal,region);
        const server=async value=>{
          if (++count>40) throw Error("本次服务器公共交通查询已达 40 次");
          const result=await requestJSON(url.slice("/v1/pilgrimage/".length),{
            method:"POST",headers:{"Content-Type":"application/json","X-Atlas":"1"},
            signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),body:JSON.stringify(value)});
          return result.diagnostic ? result : result.routes;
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
          const cacheKey="server:"+cfg.engine+":"+key;
          const cached=name==="server" && recent.get(cacheKey);
          const hit=cached && cached.until>performance.now();
          const data=hit?cached.data:await options[name](query);
          if(name==="server" && !hit) {
            if(recent.size>=128) recent.delete(recent.keys().next().value);
            recent.set(cacheKey,{data,until:performance.now()+300000});
          }
          const routes=Array.isArray(data)?data:Object.assign(data.routes,{diagnostic:data.diagnostic});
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
      return Object.assign([],{diagnostic:{unavailable:true}});
    };
  }
  return {inside,valid,canRun,router,localZones,preload,catalog};
})();
