// Shared by a dedicated browser Worker and a short-lived Node subprocess.
// One scheduled day, independent service calendars, up to two transfers.
"use strict";
function busNetwork(feed) {
  const feeds=feed.schema===2 ? feed.feeds : [feed];
  if (feeds.some(f=>f.schema===3)) {
    if (typeof module!=="undefined") return require("./atlas-kanto.js")(feeds,require("./walk-data/transfers.json").links);
    importScripts("/atlas-kanto.js?v=16");
    return self.kantoNetwork(feeds,self.footpaths);
  }
  const stops=[],zones=[];
  for (const f of feeds) {
    if (f.schema!==1) throw Error("Unsupported transit pack");
    stops.push(...f.stops);
    zones.push(...(f.zones||f.stops.map(()=>null)));
  }
  const metres=(a,b)=>Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*90300);
  const walk=d=>Math.ceil(d/64);
  const radius=300, grid=new Map();
  const cell=([lat,lng])=>[Math.floor(lat*111195/radius),Math.floor(lng*90300/radius)];
  stops.forEach((s,i)=>{
    const key=cell(s).join(",");
    if (!grid.has(key)) grid.set(key,[]);
    grid.get(key).push(i);
  });
  const transfers=stops.map(a=>{
    const [x,y]=cell(a), nearby=[];
    for (let i=x-1;i<=x+1;i++) for (let j=y-1;j<=y+1;j++) {
      for (const id of grid.get(i+","+j)||[]) {
        const d=metres(a,stops[id]);
        if (d<=radius) nearby.push([id,walk(d)]);
      }
    }
    return nearby;
  });

  // Same-station changes between Toei subway lines share one OD fare.
  const subway=id=>zones[id] && /^[1-4]/.test(zones[id]);
  const through=(a,b)=>subway(a) && subway(b) && (stops[a][2]===stops[b][2] ||
    ["115/309","309/115"].includes(zones[a]+"/"+zones[b]));
  // Index boarding stops once. Trips sharing the same line and stop sequence
  // are grouped; within a pattern the relative timetable is identical.
  const rail=stops.map((_,i)=>!!zones[i]), board=stops.map(()=>[]);
  let base=0;
  for (const f of feeds) {
    if (f.mode==="train") for (let i=0;i<f.stops.length;i++) rail[base+i]=true;
    const groups=new Map();
    function add(line,head,service,calls,times,fare,code,operator) {
      const key=[line,head,code,...calls.map(c=>c[0]+":"+c[3]+":"+c[4])].join("|");
      if (!groups.has(key)) {
        const ids=calls.map(c=>base+c[0]);
        const g={f,line,head,ids,base,fare,code,operator,variants:[],daily:[]};
        groups.set(key,g);
        for (let i=0;i<ids.length-1;i++) if (!calls[i][3]) board[ids[i]].push([g,i]);
      }
      groups.get(key).variants.push({service,calls,times});
    }
    for (const [mask,line,head,cs] of f.trips) {
      const t=cs[0][2];
      add(line,head,mask,cs.map(([,id,a,b,p,q])=>[id,a-t,b-t,p,q]),[t],f.fare);
    }
    for (const pattern of f.patterns||[]) add(...pattern);
    for (const [operator,line,ids] of f.lines||[]) {
      for (const path of [ids,[...ids].reverse()]) {
        const loop=path[0]===path.at(-1);
        const route=loop?[...path,...path.slice(1,-1)]:path;
        let elapsed=0;
        const calls=route.map((id,i)=>{
          if (i) elapsed+=Math.max(2,Math.round(metres(f.stops[id],f.stops[route[i-1]])/550+0.65));
          return [id,elapsed,elapsed,loop && i>=path.length-1,0];
        });
        add(line,loop?"":f.stops[path.at(-1)][2],0,calls,[],null,null,operator);
      }
    }
    base+=f.stops.length;
  }

  function active(g,day) {
    if (g.day===day) return g.daily;
    g.day=day;
    g.daily=[];
    for (const v of g.variants) {
      const runs=i=>g.f.calendars?g.f.calendars[v.service][i]==="1":!!(g.f.days[i]&v.service);
      if (runs(day)) g.daily.push(v);
      if (v.times.at(-1)+v.calls.at(-1)[1]>=1440 && runs(day-1))
        g.daily.push({...v,times:v.times.map(t=>t-1440)});
    }
    if (g.daily.length>25) g.daily.sort((a,b)=>a.times[0]-b.times[0]);
    return g.daily;
  }
  function nextTime(times,t) {
    let l=0,r=times.length;
    while(l<r) {
      const m=(l+r)>>1;
      if (times[m]<t) l=m+1; else r=m;
    }
    return times[l];
  }
  function insert(list,label) {
    const better=(a,b)=>a.zone===b.zone && a.time<=b.time && a.walk<=b.walk &&
      (a.cost??Infinity)<=(b.cost??Infinity) && a.rides.length<=b.rides.length && (!a.estimate || b.estimate);
    if (list.some(x=>better(x,label))) return false;
    for (let i=list.length-1;i>=0;i--) if (better(label,list[i])) list.splice(i,1);
    list.push(label);
    return true;
  }
  return function query({origin,destination,departure,estimates=false,walkLimit=120,singleWalkLimit=null,expanded=false}) {
    const instant=new Date(Date.parse(departure)+9*3600000);
    const date=instant.toISOString().slice(0,10);
    const days=new Map(feeds.map(f=>[f,(Date.parse(date)-Date.parse(f.start))/86400000]));
    const begin=instant.getUTCHours()*60+instant.getUTCMinutes();
    const clock=t=>new Date(Date.parse(date)+t*60000).toISOString().slice(0,19)+"+09:00";
    const limit=expanded?walkLimit:Infinity;
    const range=expanded?Math.min((singleWalkLimit||limit)*64,limit*64,metres(origin,destination)>3500?1600:1000):650;
    const access=stops.map(s=>metres(s,origin)), exit=stops.map(s=>metres(s,destination));
    if (!access.some(d=>d<=range) || !exit.some(d=>d<=range)) return [];
    let ready=access.map((d,i)=>d<=range?[{time:begin+walk(d)+(rail[i]?3:1),walk:walk(d),cost:0,rides:[]}]:[]);
    const answers=[],seen=stops.map(()=>[]),alighted=stops.map(()=>[]);
    const lastExit=new Map();
    for (let round=0;round<3;round++) {
      const next=stops.map(()=>[]);
      for (let id=0;id<ready.length;id++) for (const label of ready[id]) {
        if (!insert(seen[id],label)) continue;
        for (const [g,i] of board[id]) {
          const f=g.f;
          if ((f.lines && !estimates) || (f.patterns && !expanded) || label.rides.at(-1)?.g===g) continue;
          if (round===2) {
            if (!lastExit.has(g)) lastExit.set(g,g.ids.findLastIndex(k=>exit[k]<=range));
            if (i>=lastExit.get(g)) continue;
          }
          const approx=!!f.lines;
          if (approx && (label.time<300 || label.time>=1410)) continue;
          const variants=approx?g.variants:active(g,days.get(f));
          const earliest=[];
          let bestStart=Infinity;
          for (const v of variants) {
            const offset=v.calls[i][2];
            const start=approx?label.time+5-offset:nextTime(v.times,label.time-offset);
            if (start===undefined || start>=bestStart) continue;
            bestStart=Math.min(bestStart,start+v.calls.at(-1)[1]);
            for (let j=i+1;j<v.calls.length;j++) {
              const [,a,,,drop]=v.calls[j], stop=g.ids[j], arrive=start+a;
              if (drop || arrive>=earliest[j] || (approx && arrive>=1440)) continue;
              earliest[j]=arrive;
              if (round===2 && exit[stop]>range) continue;
              const zone=label.zone||zones[id];
              const fare=f.prices?f.prices[zone+"/"+zones[stop]]:
                (g.fare??f.costs?.[g.code+"/"+(id-g.base)+"/"+(stop-g.base)]??null);
              const cost=label.cost==null || fare==null?null:label.cost+fare;
              const ride={g,first:i,last:j,depart:start+offset,arrive,fare,linked:!!label.zone};
              const rides=[...label.rides,ride],estimate=label.estimate||approx;
              const total=label.walk+walk(exit[stop]);
              if (exit[stop]<=range && total<=limit)
                insert(answers,{time:Math.ceil(arrive)+walk(exit[stop]),walk:total,rides,cost,estimate});
              if (round===2 || !insert(alighted[stop],{time:arrive,walk:label.walk,cost,rides,estimate,
                  zone:subway(stop)?zone:null})) continue;
              for (const [target,minutes] of transfers[stop]) {
                if (minutes>(singleWalkLimit||limit) || label.walk+minutes>limit || !board[target].length) continue;
                const linked=through(stop,target);
                const buffer=rail[stop]||rail[target]?5:2;
                insert(next[target],{time:arrive+minutes+buffer,walk:label.walk+minutes,rides,estimate,
                  cost:linked?label.cost:cost,zone:linked?zone:null});
              }
            }
          }
        }
      }
      if (!next.some(list=>list.length)) break;
      ready=next;
    }
    return answers.sort((a,b)=>a.time-b.time).map(({time,walk,rides,cost,estimate})=>{
      const path=[],steps=[],segments=[];
      let last=begin, from=origin;
      for (const [i,{g,first,last:to,fare,linked,depart,arrive}] of rides.entries()) {
        const {line,head,f,ids}=g;
        const fromName=stops[ids[first]][2], toName=stops[ids[to]][2];
        const accessTime=Math.ceil(metres(from,stops[ids[first]])/64);
        if (accessTime) steps.push({mode:"walk",name:"步行约 "+accessTime+" 分",origin:from[2]||"出发地",
          destination:fromName,start:clock(last),end:clock(last+accessTime)});
        steps.push({mode:f.mode||"bus",fare:fare??null,combined:linked,continued:!!rides[i+1]?.linked,estimated:!!f.lines,operator:g.operator||(f.mode==="train"||f.patterns?"東京都交通局":f.publisher),wait:depart-last-accessTime,name:line+(head && !line.includes(head)?" · "+head+"方向":""),origin:fromName,
          destination:toName,start:clock(depart),end:clock(arrive)});
        const section=ids.slice(first,to+1).map(id=>stops[id].slice(0,2));
        segments.push({mode:"walk",path:[path.at(-1)||origin,section[0]]},{mode:f.mode||"bus",estimated:!!f.lines,path:section});
        path.push(...section);
        last=arrive;
        from=stops[ids[to]];
      }
      if (time>Math.ceil(last)) steps.push({mode:"walk",name:"步行约 "+(time-Math.ceil(last))+" 分",origin:steps.at(-1).destination,
        destination:"目的地",start:clock(last),end:clock(time)});
      segments.push({mode:"walk",path:[path.at(-1),destination]});
      const feedsUsed=[...new Set(rides.map(r=>r.g.f.id))];
      return {source:feedsUsed.join("+"),feedsUsed,estimated:estimate,mode:"transit",segments,minutes:time-begin,cost,
        changes:rides.length-1,walk,steps,path};
    });
  };
}

if (typeof module!=="undefined") {
  module.exports=busNetwork;
  if (require.main===module && process.argv[2]==="--worker") {
    let route;
    require("node:readline").createInterface({input:process.stdin,crlfDelay:Infinity})
      .on("line",line=>{
        const {feed,query}=JSON.parse(line);
        if(feed)route=busNetwork(feed);
        process.stdout.write(JSON.stringify(route(query))+"\n");
      });
  } else if (require.main===module) {
    const {feed,query}=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
    process.stdout.write(JSON.stringify(busNetwork(feed)(query)));
  }
} else {
  let query;
  self.onmessage=async({data})=>{
    if (data.packs?.length) {
      const decode=buffer=>JSON.parse(new TextDecoder().decode(buffer));
      const pack=decode(data.packs[0]);
      for(const buffer of data.packs.slice(1)) pack.feeds.push(decode(buffer));
      if(pack.feeds.some(f=>f.id==="japanrail") && !self.footpaths){
        try{self.footpaths=(await (await fetch("/atlas-walk-data/transfers.json?v=1")).json()).links;}catch{}
      }
      query=busNetwork(pack);
    }
    self.postMessage(query(data.query));
  };
}
