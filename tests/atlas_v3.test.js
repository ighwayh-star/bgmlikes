"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const network=require("../web/atlas-kanto.js");
const {longAccess,compute}=require("../web/atlas-planner.js");

const departure="2026-12-30T09:00:00+09:00";
const cfg={departure,estimates:true,expanded:true,walkLimit:120,singleWalkLimit:60};
function graph(stops,edges,links=[],routes=edges.map((_,i)=>["operator","line"+i])){
  return network([{id:"japanrail",mode:"train",stops,routes,edges}],links);
}
const stop=(x,name)=>[35,135+x,name];
const coords=p=>p.slice(0,2);

test("verified origins and exits share one timetable query and charge two separate walks",async()=>{
  const stations=[stop(.03,"dead"),stop(.04,"good"),stop(.15,"exit"),stop(-.1,"wrong")];
  const route=graph(stations,[[0,0,3,12000],[1,1,2,11000]]);
  const a={geo:coords(stop(0))},b={geo:coords(stop(.19))};
  const side=ids=>{
    const candidates=ids.map(i=>({name:stations[i][2],meters:i?3700:2800,geo:coords(stations[i])}));
    return {nearest:candidates[0],candidates};
  };
  const info={origin:side([0,1]),destination:side([2])};
  let calls=0;
  const bus=Object.assign(async(x,y,t,access)=>{
    calls++;
    assert.equal(access.entryStops.length,2);
    return route({...cfg,...access,origin:x.geo,destination:y.geo,departure:t});
  },{multiSource:true});
  const find=async(x,y)=>({meters:4000,path:[x,[35.01,135.02],y],offsets:[5,7]});
  const [r]=await longAccess(a,b,departure,info,bus,new AbortController().signal,{limit:120,singleWalk:60},find);
  assert.equal(calls,1);
  assert.equal(r.walk,100);
  assert.equal(r.steps[1].origin,"good");
  assert.equal(r.steps[1].wait,7);
  assert.equal(r.segments[0].path.length,3);
  assert.equal(r.segments.at(-1).path.length,3);
  assert.equal(r.steps[1].start.slice(11,16),"09:57");
});

test("a verified long interchange respects the one-walk cap in both directions",()=>{
  const stations=[stop(0,"A"),stop(.08,"B"),stop(.089,"C"),stop(.18,"D")];
  const edges=[[0,0,1,8000],[1,2,3,8000]];
  const find=graph(stations,edges,[[coords(stations[1]),coords(stations[2]),960]]);
  for(const [a,b] of [[0,3],[3,0]]){
    const q={...cfg,origin:coords(stations[a]),destination:coords(stations[b])};
    assert.deepEqual(graph(stations,edges)(q),[]);
    assert.equal(find(q)[0].walk,12);
    assert.match(find(q)[0].steps[1].name,/沿街换乘/);
    assert.deepEqual(find({...q,singleWalkLimit:11}),[]);
  }
});

test("the intercity fallback can take nine rides while legacy callers retain their bound",()=>{
  const stations=Array.from({length:10},(_,i)=>stop(i*.1,"S"+i));
  const find=graph(stations,stations.slice(1).map((_,i)=>[i,i,i+1,9200]));
  const q={...cfg,origin:coords(stations[0]),destination:coords(stations[9])};
  assert.deepEqual(find({...q,expanded:false}),[]);
  assert.equal(find(q)[0].changes,8);
});

test("slower low fare and faster high fare survive, dominated fares are eliminated",()=>{
  const stations=[stop(0,"A"),stop(.09,"B")];
  const find=graph(stations,[[0,0,1,8100],[1,0,1,9500],[2,0,1,12000]],[],
    [["東京都","三田線"],["東京地下鉄","東西線"],["東京都","新宿線"]]);
  const rows=find({...cfg,origin:coords(stations[0]),destination:coords(stations[1])});
  assert.deepEqual(rows.map(x=>x.cost),[220,210]);
  assert.ok(rows[0].minutes<rows[1].minutes);
});

test("adjacent walking steps are a continuous walk even if individually under budget",async()=>{
  const steps=[0,1].map(i=>({mode:"walk",start:new Date(i*2400000).toISOString(),
    end:new Date((i+1)*2400000).toISOString()}));
  const provider={sharedTransit:true,road:async()=>null,transit:async()=>[
    {mode:"transit",cost:0,minutes:80,walk:80,steps,changes:0}]};
  const points=["A","B"].map((key,i)=>({key,label:key,geo:[35,135+i*.1]}));
  const [plan]=await compute(points,{limit:120,singleWalk:60,transit:true,from:"A",to:"B",
    date:"2026-12-30",begin:540,finish:1200,stay:0,radius:0,preset:"time"},provider);
  assert.equal(plan.gaps,1);
});
