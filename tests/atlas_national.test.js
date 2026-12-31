"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const network = require("../web/atlas-kanto.js");
const fixture = require("./atlas_cases.json");

function chain(mode, count) {
  const stops = Array.from({length:count+1}, (_,i)=>[35,135+i*.1,"stop"+i]);
  const routes = stops.slice(1).map((_,i)=>["operator","line"+i]);
  const edges = routes.map((_,i)=>[i,i,i+1,9200]);
  const route = network([{id:"japanrail",mode,stops,routes,edges}]);
  return (walking=25,offset=0)=>route({
    origin:[35-offset,135],destination:stops[count].slice(0,2),
    estimates:true,departure:"2026-12-30T09:05:00+09:00",walkLimit:walking
  });
}

test("national intercity search can recover seven rides but stops before eight",()=>{
  const result=chain("train",7)();
  assert.equal(result[0].changes,6);
  assert.deepEqual(chain("train",8)(),[]);
});

test("sparse bus access honors the walking budget and the distance cap",()=>{
  const trip=chain("bus",1);
  assert.equal(trip(25,.01)[0].walk,18);
  assert.deepEqual(trip(17,.01),[]);
  assert.deepEqual(trip(60,.02),[]);
});

test("fixed samples preserve all 26 original stops and both evening controls",()=>{
  const groups=Object.entries(fixture.cases).filter(([key])=>key.startsWith("group-"));
  assert.deepEqual(groups.map(([,g])=>g.length),[7,6,8,5]);
  const all=groups.flatMap(([,ids])=>ids);
  assert.deepEqual(all.sort(),Object.keys(fixture.points).sort());
  assert.deepEqual(fixture.cases.overnight,fixture.cases["group-1"]);
  for(const pair of [...fixture.known_gaps,...fixture.evening_gaps])
    assert.ok(Object.values(fixture.cases).some(ids=>ids.join()===pair.join()));
});

test("Naru ferries use directional departures and never invent a late crossing",()=>{
  const route=network([{id:"japanrail",mode:"train",stops:[],routes:[],edges:[]}]);
  const a=[32.69545,128.85112],b=[32.82252,128.93899];
  const query=(origin,destination,time)=>route({origin,destination,estimates:true,
    departure:"2026-12-30T"+time+":00+09:00"});
  assert.equal(query(a,b,"09:05")[0].steps.find(s=>s.mode==="ferry").sailing,"09:45");
  assert.equal(query(b,a,"09:05")[0].steps.find(s=>s.mode==="ferry").sailing,"10:50");
  assert.deepEqual(query(a,b,"16:00"),[]);
});

test("British Hills requires a clearly labeled reservation and verification link",()=>{
  const route=network([{id:"japanrail",mode:"train",stops:[],routes:[],edges:[]}]);
  const [result]=route({origin:[37.12321,140.18724],destination:[37.2586,140.0601],
    estimates:true,departure:"2026-12-30T09:05:00+09:00"});
  const step=result.steps.find(s=>s.mode==="bus");
  assert.match(step.name,/预约/);
  assert.equal(new URL(step.checkUrl).hostname,"www.british-hills.co.jp");
});

test("Hatsushima ferry respects boarding buffer and the last crossing",()=>{
  const route=network([{id:"japanrail",mode:"train",stops:[],routes:[],edges:[]}]);
  const query=time=>route({origin:[35.042869,139.169679],destination:[35.08936,139.07621],
    estimates:true,departure:"2026-12-30T"+time+":00+09:00"});
  assert.equal(query("17:30")[0].steps.find(s=>s.mode==="ferry").sailing,"17:50");
  assert.deepEqual(query("17:45"),[]);
});

test("Fukuoka to Fukue needs flight permission and an available reference departure",()=>{
  const route=network([{id:"japanrail",mode:"train",stops:[],routes:[],edges:[]}]);
  const query=(time,air)=>route({origin:[33.59737,130.44797],destination:[32.66838,128.8378],
    estimates:true,air,departure:"2026-12-30T"+time+":00+09:00"});
  assert.deepEqual(query("09:05",false),[]);
  assert.ok(query("09:05",true)[0].steps.some(s=>s.mode==="air"));
  assert.deepEqual(query("17:00",true),[]);
});

test("Miyake access requires a flight and rejects late connections",()=>{
  const route=network([{id:"japanrail",mode:"train",stops:[],routes:[],edges:[]}]);
  const query=(time,air)=>route({origin:[34.07264,139.55817],destination:[35.6727,139.52963],
    estimates:true,air,departure:"2026-12-30T"+time+":00+09:00"});
  assert.deepEqual(query("09:05",false),[]);
  assert.ok(query("09:05",true)[0].steps.some(s=>s.mode==="air" && s.name.includes("MYE")));
  assert.deepEqual(query("15:00",true),[]);
});

test("Awashima requires a ticketed boat even inside the walk radius",()=>{
  const route=network([{id:"japanrail",mode:"train",stops:[],routes:[],edges:[]}]);
  const query=time=>route({origin:[35.032599,138.893299],destination:[35.034237,138.890584],
    estimates:true,departure:"2026-12-30T"+time+":00+09:00"});
  assert.ok(query("10:05")[0].steps.some(s=>s.mode==="ferry" && s.name.includes("门票")));
  assert.deepEqual(query("17:00"),[]);
});

test("station diagnostics do not create routes or change the legacy response",()=>{
  const route=chain("train",1);
  assert.deepEqual(route(1,.05),[]);
  const {gapReason}=require("../web/atlas-planner.js");
  const near={nearest:{meters:64,minutes:1,name:"station"}};
  assert.match(gapReason({origin:near,destination:near,searchLimit:true},25,560),/搜索上限/);
  assert.match(gapReason({origin:{nearest:{meters:3601,minutes:57,name:"丹波和田"}},destination:near},25,560),/丹波和田/);
  assert.match(gapReason({coverage:true},25,560),/数据范围/);
});

const nationalOnly=()=>network([{id:"japanrail",mode:"train",stops:[],routes:[],edges:[]}]);
const day={estimates:true,departure:"2026-12-30T09:05:00+09:00"};
test("Megijima allows a 728m port walk, respects separate continuous walk cap and last boat",()=>{
  const search=nationalOnly();
  const q={...day,origin:[34.35186,134.04977],destination:[34.39685,134.061]};
  assert.equal(search(q)[0].walk,12);
  assert.deepEqual(search({...q,singleWalkLimit:10}),[]);
  assert.match(search({...q,diagnose:true,departure:"2026-12-30T18:01:00+09:00"}).diagnostic.missedBoat,/末班/);
});
test("Shirakawa express is opt-in and directional",()=>{
  const search=nationalOnly();
  const q={...day,origin:[36.57826,136.64781],destination:[36.26176,136.90646]};
  assert.deepEqual(search(q),[]);
  assert.equal(search({...q,coach:true})[0].steps[0].mode,"coach");
  assert.equal(search({...q,coach:true,origin:q.destination,destination:q.origin})[0].steps[0].sailing,"10:25");
});
test("Norikura winter gap is distinguished from a summer data gap",()=>{
  const search=nationalOnly();
  const q={...day,diagnose:true,origin:[36.127672,137.549542],destination:[35,139]};
  assert.match(search(q).diagnostic.season,/畳平/);
  assert.equal(search({...q,departure:"2026-08-05T09:00:00+09:00"}).diagnostic.season,undefined);
});

test("a reachable rail interchange is retained as a partial route, never a filled gap",()=>{
  const stops=[[35,135,"A"],[35,135.6,"B"],[35.1,135.6,"C"],[35.2,135.6,"D"],
    [35,136,"E"],[35.1,136,"F"]];
  const search=network([{id:"japanrail",mode:"train",stops,routes:[["operator","line"]],
    edges:[[0,0,1,54000],[0,1,2,11000],[0,1,3,22000],[0,4,5,11000]]}]);
  const result=search({...day,origin:[35,135],destination:[35,136],diagnose:true});
  assert.deepEqual(result.routes,[]);
  assert.deepEqual(result.diagnostic.partial.rides,[{name:"line",from:"A",to:"B"}]);
});
test("Oshima boat uses the island port and cannot depart late at night",()=>{
  const search=nationalOnly();
  const q={...day,origin:[35.65391,139.76342],destination:[34.75176,139.35308]};
  const ride=search(q)[0].steps.find(s=>s.mode==="ferry");
  assert.equal(ride.destination,"元町港");
  assert.match(ride.name,/当日/);
  assert.deepEqual(search({...q,departure:"2026-12-30T20:00:00+09:00"}),[]);
});
