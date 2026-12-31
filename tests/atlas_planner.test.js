const {test} = require("node:test");
const assert = require("node:assert/strict");
const {compute,group,order} = require("../web/atlas-planner.js");
const point = (key,lat) => ({key,label:key,geo:[lat,139.6]});
const points=[point("A",35.61),point("B",35.63),point("C",35.62),point("D",35.62005)];
const cfg={from:"A",to:"",stay:5,begin:540,finish:1200,date:"2026-08-12",radius:35,
  preset:"balanced",limit:30,transit:true};
const walk={minutes:20,walk:20,changes:0,cost:0,mode:"walk"};
const train={minutes:8,walk:4,changes:1,cost:180,mode:"transit"};
const bus={minutes:11,walk:1,changes:0,cost:210,mode:"transit"};
const provider={road:async()=>walk,transit:async()=>[train,bus]};

test("merge scenes without losing ids, preserve fixed endpoints and the return leg",async()=>{
  const stops=group(points,35);
  assert.equal(stops.length,3);
  assert.deepEqual(order(stops,stops[0],null,"time",30).map(s=>s.label),["A","C","B"]);
  const [p]=await compute(points,{...cfg,to:"return"},provider);
  assert.deepEqual(p.path[0],p.path.at(-1));
  assert.equal(p.legs.at(-1).visit,0);
  assert.deepEqual([...new Set(p.path)].flatMap(s=>s.items.map(i=>i.key)).sort(),["A","B","C","D"]);
  const [fixed]=await compute(points,{...cfg,from:"B",to:"D"},provider);
  assert.equal(fixed.path[0].label,"B");
  assert.equal(fixed.path.at(-1).label,"D");
});

test("compare fares, time, transfers and recompute departure after visits",async()=>{
  const queries=[];
  const [balanced,fast,cheap,easy]=await compute(points,cfg,{
    ...provider,transit:async(a,b,t,sort)=>{queries.push([t,sort]);return [train,bus]}
  });
  assert.equal(fast.minutes,31);
  assert.equal(cheap.cost,0);
  assert.equal(cheap.minutes,55);
  assert.equal(easy.changes,0);
  assert.equal(easy.cost,420);
  assert.ok(balanced.minutes<=55);
  assert.ok(queries.some(([t,s])=>s==="time" && t==="2026-08-12T00:18:00.000Z"));
  const tight=await compute(points,{...cfg,finish:572},provider);
  assert.equal(tight[2].minutes,31);
});

test("missing fares, unavailable routes and no extra stay at an external origin",async()=>{
  const [p]=await compute(points,{...cfg,from:"center",center:{id:-1,items:[],geo:[35.6,139.6]}},{
    road:async()=>null,transit:async()=>[]});
  assert.equal(p.gaps,3);
  assert.equal(p.legs[0].visit,0);
  assert.equal(p.legs[1].arrival,null);
  assert.equal(p.cost,null);
  const [unknown]=await compute(points,cfg,{road:async()=>null,transit:async()=>[{...bus,cost:null}]});
  assert.equal(unknown.cost,null);
});

test("actual road detours can override nearest-neighbour order",async()=>{
  const [,fast]=await compute(points,{...cfg,online:true,transit:false},{
    road:async(a,b)=>a.label==="A" && b.label==="C"?{...walk,minutes:100,walk:100}:walk});
  assert.deepEqual(fast.path.map(s=>s.label),["A","B","C"]);
});

const busNetwork=require("../web/atlas-bus.js");
test("retain cheaper later trips, respect per-feed calendars and unpriced fares",()=>{
  const origin=[35.68,139.4], destination=[35.69,139.4];
  const feed=(id,fare,end,days=[1])=>({
    schema:1,id,fare,start:"2026-12-28",days,stops:[[...origin,"A"],[...destination,"B"]],
    trips:[[1,id,"",[[1,0,501,501,0,1],[2,1,end,end,1,0]]]]
  });
  const query=busNetwork({schema:2,feeds:[feed("late",180,530),feed("early",230,510),
    feed("unknown",null,505,[1,1]),feed("dominated",240,515)]});
  const run=day=>query({origin,destination,departure:"2026-12-"+day+"T08:20:00+09:00"});
  assert.deepEqual(run(28).map(r=>r.cost),[null,230,180]);
  assert.deepEqual(run(29).map(r=>r.cost),[null]);
  assert.deepEqual(run(30),[]);
});

test("two transfers use each previous stop and independent calendars",()=>{
  const feeds=["tachikawa","kunikko","aoyagikko","akishima"].map(k=>require("../web/"+k+".gtfs.json"));
  const query=busNetwork({schema:2,feeds});
  const run=date=>query({origin:[35.683103,139.412496],destination:[35.699434,139.447554],
    departure:date+"T13:30:00+09:00"});
  const [r]=run("2026-12-28");
  assert.equal(r.cost,610);
  assert.equal(r.changes,2);
  assert.equal(r.steps[4].origin,r.steps[3].destination);
  assert.equal(r.steps[4].destination,r.steps[5].origin);
  assert.deepEqual(r.steps.filter(s=>s.mode==="bus").map(s=>s.wait),[9,17,2]);
  assert.ok(run("2027-01-13").every(r=>!r.feedsUsed.includes("aoyagikko")));
});

test("GTFS 24:xx trains use yesterday's service, keep half minutes and round arrival up",()=>{
  const origin=[35.68,139.4],destination=[35.72,139.4];
  const query=busNetwork({id:"night",schema:1,mode:"train",start:"2026-12-28",days:[1,0,0],
    zones:["101","102"],prices:{"101/102":178},stops:[[...origin,"A"],[...destination,"B"]],
    trips:[[1,"Night","",[[1,0,1450.5,1450.5,0,1],[2,1,1460.5,1460.5,1,0]]]]});
  const run=departure=>query({origin,destination,departure});
  const [late]=run("2026-12-28T23:56:00+09:00");
  assert.equal(late.steps[0].start,"2026-12-29T00:10:30+09:00");
  assert.equal(late.minutes,25);
  const [early]=run("2026-12-29T00:01:00+09:00");
  assert.equal(early.minutes,20);
  assert.equal(early.cost,178);
  assert.deepEqual(run("2026-12-30T00:01:00+09:00"),[]);
});

test("Toei joint subway fare and separate bus to tram fares",()=>{
  const feeds=["toei","arakawa","katsushika"].map(k=>require("../web/"+k+".gtfs.json"));
  const query=busNetwork({schema:2,feeds});
  const run=(origin,destination)=>query({origin,destination,departure:"2026-12-28T08:30:00+09:00"});
  const [fast,cheap]=run([35.688371,139.698664],[35.646588,139.74659]);
  assert.deepEqual([fast.cost,cheap.cost],[272,220]);
  const rail=fast.steps.filter(s=>s.mode==="train");
  assert.ok(rail[0].continued && rail[1].combined);
  const [mixed]=run([35.733354,139.799008],[35.711819,139.719004]);
  assert.deepEqual(mixed.steps.filter(s=>s.mode!=="walk").map(s=>[s.mode,s.fare]),[["bus",220],["train",168]]);
});

test("a long walk is not a fallback when transit is unavailable",async()=>{
  const [p]=await compute(points.slice(0,2),{...cfg,limit:5},{
    road:async()=>walk,transit:async()=>[]});
  assert.equal(p.gaps,1);
  assert.equal(p.legs[0].route,undefined);
  assert.match(p.legs[0].reason,/步行超过 5 分钟/);
  assert.equal(p.legs[1].arrival,null);
});

test("actual scheduled connections can reverse the purely geographic order",async()=>{
  const [,p]=await compute(points,cfg,{
    road:async()=>null,
    transit:async(a,b)=>[{...train,minutes:a.label==="A" && b.label==="C"?80:7}]
  });
  assert.deepEqual(p.path.map(s=>s.label),["A","B","C"]);
});

test("Tokyo estimates can be disabled and never masquerade as a free train",()=>{
  const feeds=["toei","toeibus","railguide","arakawa","katsushika"].map(k=>require("../web/"+k+".gtfs.json"));
  const query=busNetwork({schema:2,feeds});
  const q={origin:[35.736332,139.762775],destination:[35.732936,139.713237],
    departure:"2026-12-28T08:30:00+09:00",expanded:true,walkLimit:25};
  const [rail]=query({...q,estimates:true});
  assert.ok(rail.estimated && rail.steps.some(s=>s.estimated && s.name==="JR山手線"));
  assert.equal(rail.cost,null);
  const scheduled=query(q);
  assert.ok(scheduled.length && scheduled.every(r=>!r.estimated && r.walk<=25));
  assert.equal(scheduled[0].cost,420);
  assert.deepEqual(query({...q,estimates:true,walkLimit:1}),[]);
});

test("a missing first leg allows a daytime reference but never makes the plan complete",async()=>{
  const [a,b,c,d]=points;
  const fixed=group([a,b,c,d],0);
  const [plan]=await compute(points,{...cfg,radius:0,fixedPath:fixed},{
    road:async()=>null,
    transit:async(from,to,stamp)=>{
      if(from===fixed[0]) return [];
      if(from===fixed[1]) return [{...train,minutes:730}];
      return stamp.includes("T00:")?[train]:[];
    }
  });
  assert.equal(plan.gaps,1);
  assert.equal(plan.legs[0].gap,true);
  assert.equal(plan.legs[2].reference,true);
  assert.equal(plan.legs[2].arrival,null);
  assert.equal(plan.legs[2].route.minutes,8);
});

test("a complete prefix must not silently switch to a different day",async()=>{
  const fixed=group(points,0);
  const [plan]=await compute(points,{...cfg,radius:0,fixedPath:fixed},{
    road:async()=>null,
    transit:async(from,to,stamp)=>from===fixed[0]?[{...train,minutes:730}]:
      stamp.includes("T00:")?[train]:[]
  });
  assert.equal(plan.legs[1].gap,true);
});

test("a continuous walk cap remains binding after the cumulative budget is relaxed",async()=>{
  const provider={road:async()=>walk,transit:async()=>[]};
  const [blocked]=await compute(points.slice(0,2),{...cfg,limit:60,singleWalk:15},provider);
  assert.equal(blocked.gaps,1);
  const [accepted]=await compute(points.slice(0,2),{...cfg,limit:60,originalLimit:15},provider);
  assert.equal(accepted.gaps,0);
  assert.equal(accepted.legs[0].confirm,true);
});

test("after a gap on day two, use that day's timetable for independent estimates",async()=>{
  const schedule={days:[{ids:["A"]},{ids:["B","C"]}]};
  const departures=new Set();
  const [plan]=await compute(points.slice(0,3),{...cfg,date:"2026-12-30",radius:0,schedule},{
    road:async()=>null,
    transit:async(a,b,departure)=>{
      if(a.label==="A") return [];
      departures.add(departure);
      return departure.startsWith("2026-12-31")?[train]:[];
    }
  });
  assert.deepEqual([...departures],["2026-12-31T00:05:00.000Z"]);
  assert.equal(plan.gaps,1);
  assert.equal(plan.legs[0].resumeDay,2);
  assert.equal(plan.legs[1].arrival,null);
  assert.equal(plan.legs[1].reference,true);
  assert.equal(plan.legs[1].route,train);
});

const quote=(cost,minutes)=>({...train,cost,minutes});
const prices=async(routes,settings={})=>compute(points.slice(0,2),{...cfg,...settings},{
  road:async()=>null,transit:async()=>routes
});

test("price compares actual fares before duration, with unknown fares last",async()=>{
  for(const fare of [0,999,1000,1590,150000]){
    const [,fast,cheap]=await prices([quote(null,5),quote(fare,35),quote(fare,30),quote(fare+1,10)]);
    assert.equal(fast.cost,null);
    assert.equal(cheap.cost,fare);
    assert.equal(cheap.legs[0].route.minutes,30);
  }
  const [,,unknown]=await prices([quote(null,35),quote(null,18)]);
  assert.equal(unknown.cost,null);
  assert.equal(unknown.legs[0].route.minutes,18);
});

test("price compares known totals across days and never treats a subtotal as the fare",async()=>{
  const schedule={days:[{ids:["A"]},{ids:["B","C"]}]};
  const plans=await compute(points.slice(0,3),{...cfg,radius:0,schedule},{
    road:async()=>null,
    transit:async a=>a.label==="A"?[quote(800,20)]:[quote(null,5),quote(790,30)]
  });
  const [,fast,cheap]=plans;
  assert.equal(fast.cost,null);
  assert.equal(fast.legs[0].route.cost,800);
  assert.equal(cheap.days,2);
  assert.equal(cheap.cost,1590);
  assert.deepEqual(cheap.legs.slice(0,2).map(l=>l.route.cost),[800,790]);
});

test("price still favours complete, on-time itineraries",async()=>{
  const [,,onTime]=await prices([quote(null,5),quote(0,35)],{finish:560});
  assert.equal(onTime.cost,null);
  assert.equal(onTime.late,0);
  const [,,expensive]=await prices([quote(150000,5),quote(0,11)],{finish:560});
  assert.equal(expensive.cost,150000);
  assert.equal(expensive.late,0);
  const [,,complete]=await compute(points.slice(0,3),{...cfg,radius:0,
    schedule:{days:[{ids:["A","B","C"]}]}},{
    road:async()=>null,
    transit:async(a,b,departure)=>{
      if(a.label==="A") return [quote(null,5),quote(0,35)];
      return departure.endsWith("T00:15:00.000Z")?[quote(300,10)]:[];
    }
  });
  assert.equal(complete.gaps,0);
  assert.equal(complete.cost,null);
  assert.equal(complete.legs[0].route.minutes,5);
});

test("long multi-day durations do not outweigh a one-yen fare difference",async()=>{
  const stops=Array.from({length:13},(_,i)=>point("stop"+i,35.6+i*.01));
  const schedule={days:stops.map(s=>({ids:[s.key]}))};
  const [,fast,cheap]=await compute(stops,{...cfg,from:"stop0",radius:0,schedule,begin:300,finish:1300},{
    road:async()=>null,
    transit:async(a,b,t,sort)=>[sort==="price"?quote(0,900):quote(a.label==="stop0"?1:0,10)]
  });
  assert.equal(cheap.late,0);
  assert.equal(fast.cost,1);
  assert.equal(cheap.cost,0);
  assert.ok(cheap.minutes-fast.minutes>10000);
});

test("price checks the overnight stop and the next day's separate deadline",async()=>{
  const schedule={days:[{ids:["A","B"]},{ids:["C"]}]};
  const [,,cheap]=await compute(points.slice(0,3),{...cfg,radius:0,schedule,finish:570},{
    road:async()=>null,
    transit:async()=>[quote(null,5),quote(200,20),quote(100,25)]
  });
  // B needs a visit before the overnight break. Day two starts directly
  // from B, leaving an extra five minutes for the ride to C.
  assert.equal(cheap.days,2);
  assert.equal(cheap.late,0);
  assert.deepEqual(cheap.legs.slice(0,2).map(l=>l.route.cost),[200,100]);
});

test("price can recover a known fare when a slower feeder misses the last trip",async()=>{
  const calls=[];
  const result=await compute(points.slice(0,3),{...cfg,radius:0,to:"C",preset:"price",limit:25},{
    road:async()=>null,
    transit:async(a,b,t,sort)=>{
      calls.push([a.label,t,sort]);
      if(a.label==="A") return [quote(100,40),quote(300,20),quote(null,10),{...quote(1,15),walk:26}];
      return t<="2026-08-12T00:30:00.000Z"?[quote(500,15)]:[];
    }
  });
  const [,fast,cheap]=result;
  assert.equal(fast.cost,null);
  assert.equal(cheap.cost,800);
  assert.equal(cheap.gaps,0);
  assert.equal(cheap.legs[1].arrival,565);
  assert.equal(cheap.legs[2].arrival,585);
  assert.deepEqual(cheap.path.map(s=>s.label),["A","B","C"]);
  assert.ok(calls.some(([,t,s])=>s==="price" && t==="2026-08-12T00:30:00.000Z"));
  assert.ok(calls.length<=10); // Four original two-leg trials, two retries at most.
});

test("price retries are bounded even with many feeders and an unreachable stop",async()=>{
  const calls=[];
  const [,,cheap]=await compute(points.slice(0,3),{...cfg,radius:0,to:"C",preset:"price"},{
    road:async()=>null,transit:async(a,b,t,sort)=>{
      if(a.label==="A") return Array.from({length:50},(_,i)=>quote(i,60-i));
      calls.push([t,sort]);
      return [];
    }
  });
  assert.equal(cheap.gaps,1);
  assert.equal(cheap.legs[1].gap,true);
  assert.equal(cheap.cost,null);
  assert.equal(calls.filter(([,s])=>s==="price").length,3);
  assert.equal(calls.length,6);
});

test("a missed service after an overnight stop never changes yesterday's feeder",async()=>{
  const schedule={days:[{ids:["A","B"]},{ids:["C"]}]};
  const [,,cheap]=await compute(points.slice(0,3),{...cfg,radius:0,schedule},{
    road:async()=>null,transit:async(a,b,t)=>{
      if(a.label==="A") return [quote(100,40),quote(300,20)];
      assert.equal(t,"2026-08-13T00:00:00.000Z");
      return [];
    }
  });
  assert.equal(cheap.gaps,1);
  assert.equal(cheap.legs[1].resumeDay,2);
});

test("extended access reserves road time and never substitutes a straight crossing",async()=>{
  const {longAccess}=require("../web/atlas-planner.js");
  const origin=point("A",35.6),dest=point("B",35.9);
  const info={origin:{nearest:{geo:[35.62,139.6],meters:2200}},
    destination:{nearest:{geo:[35.9,139.6],meters:0}}};
  const t="2026-12-30T09:00:00+09:00",signal=new AbortController().signal;
  let queries=0;
  const bus=async(a,b,at)=>{
    queries++;
    assert.equal(at,"2026-12-30T00:30:00.000Z");
    return [{minutes:34,walk:3,steps:[{mode:"train"}],segments:[]}];
  };
  const street=async(a,b)=>({meters:2400,offsets:[0,0],path:[a,b]});
  const run=(cfg,find=street)=>longAccess(origin,dest,t,info,bus,signal,cfg,find);
  assert.deepEqual(await run({limit:30}),[]);
  assert.deepEqual(await run({limit:45,singleWalk:25}),[]);
  assert.deepEqual(await run({limit:45},async()=>null),[]);
  assert.equal(queries,0);
  const [r]=await run({limit:45});
  assert.equal(r.walk,33);
  assert.equal(r.minutes,64);
  assert.equal(r.steps[0].mode,"walk");
  assert.equal(queries,1);
});
