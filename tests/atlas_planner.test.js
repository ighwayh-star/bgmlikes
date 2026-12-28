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
