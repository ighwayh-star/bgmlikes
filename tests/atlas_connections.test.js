const {test}=require("node:test");
const assert=require("node:assert/strict");
const {compute,longAccess}=require("../web/atlas-planner.js");
const network=require("../web/atlas-kanto.js");
const a={key:"A",label:"A",geo:[35,139]}, b={key:"B",label:"B",geo:[35.1,139]};
const cfg={date:"2026-12-30",begin:540,finish:1200,from:"A",to:"",radius:0,
  stay:0,limit:60,transit:true,preset:"balanced"};
const trip={mode:"transit",minutes:20,walk:3,changes:0,cost:180,steps:[{mode:"train"}],segments:[]};
const start="2026-12-30T09:00:00+09:00";

test("fallback station replaces a dead end and respects both walk budgets",async()=>{
  const bad={geo:[35.02,139],name:"bad",meters:2200};
  const good={geo:[35.029,139],name:"good",meters:3300};
  const info={origin:{nearest:bad,candidates:[bad,good]},destination:{nearest:{meters:5}}};
  const bus=async(from,to,at)=>{
    if(from===bad)return [];
    assert.equal(from,good);
    assert.equal(at,"2026-12-30T00:50:00.000Z");
    return [trip];
  };
  const street=async(x,y)=>({meters:y===bad.geo?2450:4000,path:[x,y],offsets:[3,2]});
  const run=limit=>longAccess(a,b,start,info,bus,new AbortController().signal,{limit},street);
  assert.deepEqual(await run(52),[]);
  const [r]=await run(53);
  assert.equal(r.walk,53);
  assert.equal(r.minutes,70);
  assert.equal(r.steps[0].destination,"good");
});

test("early departures account for waiting and next-day boarding is opt-in",async()=>{
  const run=(begin,multiDay,available)=>compute([a,b],{...cfg,begin,multiDay},{
    road:async()=>null,sharedTransit:true,
    transit:async(x,y,at)=>Date.parse(at)>=Date.parse(available)?[trip]:[]
  });
  const [early]=await run(270,false,"2026-12-30T05:00:00+09:00");
  assert.equal(early.minutes,50);
  assert.equal(early.legs[0].waitBefore,30);
  const tomorrow="2026-12-31T09:00:00+09:00";
  assert.equal((await run(540,false,tomorrow))[0].gaps,1);
  const [next]=await run(540,true,tomorrow);
  assert.equal(next.gaps,0);
  assert.equal(next.legs[0].resumeDay,2);
  assert.equal(next.minutes,20);
});

function search(stops,routes,edges,expanded=true){
  return network([{id:"japanrail",mode:"train",stops,routes,edges}])({
    origin:stops[0].slice(0,2),destination:stops.at(-1).slice(0,2),
    estimates:true,departure:start,walkLimit:60,expanded
  });
}

test("Tokyo adult metro fare bands combine same-station transfers, unknown operators remain unknown",()=>{
  const stops=[[35,139,"A"],[35,139.04,"B"],[35,139.08,"C"]];
  const route=(op,n,m)=>search(stops,[[op,n]],[[0,0,2,m]])[0];
  assert.equal(route("東京地下鉄","銀座線",6000).cost,180);
  assert.equal(route("東京地下鉄","銀座線",6001).cost,210);
  assert.equal(route("東京都","三田線",9001).cost,280);
  assert.equal(route("東京都","荒川線",7000).cost,null);
  const [r]=search(stops,[["東京地下鉄","銀座線"],["東京地下鉄","東西線"]],[[0,0,1,4000],[1,1,2,4000]]);
  assert.equal(r.cost,210);
  assert.equal(r.steps.at(-1).continued,true);
});

test("expanded pool preserves the fastest path and finds a slower low-walk option",()=>{
  const stops=[[35,139,"A"],[35,139.009,"B"],[35,139.1,"C"]];
  const routes=[["rail","slow"],["rail","fast"]];
  const edges=[[0,0,2,24000],[1,1,2,8500]];
  const fast=search(stops,routes,edges,false)[0];
  const [first,easy]=search(stops,routes,edges);
  assert.equal(fast.minutes,first.minutes);
  assert.ok(easy.walk<first.walk && easy.minutes>first.minutes);
});

test("a transient worker read is retried once, disconnected streets never are",async()=>{
  const {providers}=require("../web/atlas-planner.js");
  const original=global.Worker;
  let calls=0;
  global.Worker=class {
    postMessage({id,a,b}){
      calls++;
      const response=calls===1?{unavailable:true}:calls===2?
        {result:{meters:240,path:[a,b]}}:{diagnostic:{independent:true,failure:"disconnected"}};
      queueMicrotask(()=>this.onmessage({data:{id,...response}}));
    }
    terminate(){}
  };
  const timeout=global.setTimeout;
  global.setTimeout=(fn,ms,...args)=>timeout(fn,ms===45000?1:ms,...args);
  try{
    const provider=providers(new AbortController().signal,new Set(),{});
    const from={geo:[35.512,139.4]},to={geo:[35.514,139.4]},cfg={vehicle:"WALKING",transit:true,limit:60};
    assert.equal((await provider.road(from,to,cfg)).minutes,3);
    assert.equal(calls,2);
    assert.equal(await provider.road(to,from,cfg),null);
    assert.equal(calls,3);
  }finally{
    global.setTimeout=timeout;
    if(original)global.Worker=original;
    else delete global.Worker;
  }
});
