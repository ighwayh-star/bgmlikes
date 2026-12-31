const test=require("node:test");
const assert=require("node:assert/strict");
const router=require("../web/atlas-kanto.js");
const route=router([require("../web/japanrail.gtfs.json")]);
const port=[34.4565,133.9741],taka=[34.35186,134.04977],ogi=[34.42199,134.05414],light=[34.43362,134.06072];
function at(origin,destination,time,options={}) {
  return route({origin,destination,departure:"2026-12-28T"+time+":00+09:00",estimates:true,...options})[0];
}
test("Sailing buffers, fares and last departure",()=>{
  const first=at(port,taka,"08:30");
  assert.equal(first.steps[0].sailing,"08:40");
  assert.equal(first.cost,1590);
  assert.equal(first.minutes,40);
  const later=at(port,taka,"08:31");
  assert.equal(later.steps[0].sailing,"09:07");
  assert.equal(later.cost,680);
  assert.equal(at(ogi,taka,"16:51"),undefined);
  assert.equal(at(taka,ogi,"18:01"),undefined);
  assert.equal(at(taka,ogi,"18:00").cost,510);
});
test("Ogijima walk budget is real and bicycle is opt-in",()=>{
  assert.equal(at(taka,light,"09:30").walk,40);
  assert.equal(at(taka,light,"09:30",{walkLimit:25}),undefined);
  const foot=at(taka,light,"09:30",{walkLimit:40});
  assert.equal(foot.walk,40);
  const bicycle=at(taka,light,"09:30",{islandBike:true});
  assert.ok(bicycle.steps.some(s=>s.mode==="bike"));
  assert.equal(bicycle.cost,null);
  assert.equal(at(taka,light,"09:30",{estimates:false,islandBike:true}),undefined);
});
test("Naoshima bus links to the port",()=>{
  const r=at([34.453656,133.976094],[34.456168,134.001522],"08:10");
  assert.equal(r.cost,100);
  assert.ok(r.steps.some(s=>s.name==="直島町営バス"));
});

const journeys=(origin,destination,time,options={})=>route({origin,destination,
  departure:"2026-12-30T"+time+":00+09:00",estimates:true,...options});
const sailings=r=>r.steps.filter(s=>s.sailing).map(s=>s.sailing);

test("retain a cheaper, later ferry without changing the fastest route or boarding cutoff",()=>{
  const choices=journeys(port,taka,"08:30");
  assert.deepEqual(choices.map(r=>[r.minutes,r.cost,...sailings(r)]),
    [[40,1590,"08:40"],[97,680,"09:07"]]);
  assert.deepEqual(journeys(taka,port,"09:10").map(sailings),[["09:20"],["10:14"]]);
  assert.deepEqual(journeys(port,taka,"08:31").map(sailings),[["09:07"]]);
  assert.deepEqual(journeys(port,taka,"19:35").map(sailings),[["19:45"]]);
  assert.deepEqual(journeys(port,taka,"19:36"),[]);
  assert.deepEqual(journeys(port,taka,"08:30",{estimates:false}),[]);
  assert.deepEqual(journeys(port,taka,"08:30",{departure:"2026-12-29T23:30:00Z"}),choices);
});

test("recompute both transfers and waits for a slower connection via Takamatsu",()=>{
  const village=[34.46074,133.99724];
  const choices=journeys(village,ogi,"08:04");
  assert.deepEqual(choices.map(r=>[r.minutes,r.cost,r.changes,...sailings(r)]),
    [[156,2200,2,"08:40","10:00"],[276,1290,2,"09:07","12:00"]]);
  assert.equal(choices[1].steps.at(-1).wait,113);
  assert.equal(choices[1].steps.at(-1).end,"2026-12-30T12:40:00+09:00");
  assert.deepEqual(journeys(village,ogi,"08:05").map(sailings),[["09:07","12:00"]]);
  // The ordinary ferry and later express both connect to the 10:00 sailing.
  assert.deepEqual(journeys(port,ogi,"06:36").map(sailings),[["07:00","10:00"]]);
});

test("an unpriced bike ride cannot undercut the priced ferry plus walking",()=>{
  const choices=journeys(taka,light,"09:30",{walkLimit:40,islandBike:true});
  assert.deepEqual(choices.map(r=>[r.minutes,r.cost,r.walk]),[[92,null,0],[110,510,40]]);
  assert.deepEqual(journeys(taka,light,"09:30",{walkLimit:39,islandBike:true}).map(r=>r.cost),[null]);
  assert.deepEqual(journeys(taka,light,"09:30",{walkLimit:39}),[]);
});

test("price uses the cheaper sailing only when the whole itinerary remains feasible",async()=>{
  const {compute}=require("../web/atlas-planner.js");
  const points=[port,taka].map((geo,i)=>({key:String(i),label:String(i),geo}));
  const run=finish=>compute(points,{from:"0",to:"1",stay:5,begin:505,finish,
    date:"2026-12-30",radius:35,preset:"price",limit:25,transit:true},{
    road:async()=>null,transit:async(a,b,departure)=>route({
      origin:a.geo,destination:b.geo,departure,estimates:true})
  });
  const [,fast,cheap]=await run(612);
  assert.equal(fast.cost,1590);
  assert.equal(cheap.cost,680);
  assert.equal(cheap.late,0);
  assert.equal(cheap.legs[1].arrival,607);
  const [,,tight]=await run(611);
  assert.equal(tight.cost,1590);
  assert.equal(tight.late,0);
});

test("bounded priced search keeps a cheaper transfer label and excludes missed connections",()=>{
  // Load the same classic script as the browser worker with a synthetic
  // timetable. One unpriced express, two equal-fare boats and two transfers.
  const worker={};
  require("node:vm").runInNewContext(require("node:fs").readFileSync(
    require.resolve("../web/atlas-kanto.js"),"utf8"),worker);
  const stops=Array.from({length:6},(_,i)=>[34+i*.03,133,"P"+i]);
  const link=(from,to,duration,fare,departures)=>({
    from,to,duration,fare,departures,wait:0,mode:"ferry",name:from+"-"+to
  });
  worker.setoNetwork=()=>({stops,routes:[
    link(0,3,2,null),link(0,3,25,750),link(0,3,15,750),link(0,3,120,50),
    link(0,1,5,690),link(0,1,15,100),link(1,2,12,70),
    link(2,3,10,20,[575]),link(2,3,10,100,[590]),link(3,0,30,750)
  ]});
  const search=worker.kantoNetwork([{id:"japanrail",stops:[],edges:[],routes:[]}]);
  const choices=Array.from(search({origin:stops[0],destination:stops[3],
    departure:"2026-12-30T09:00:00+09:00",estimates:true}));
  // The 09:35 sailing is too early for the cheaper feeder. The later
  // 09:50 sailing is valid, and the third slower fallback is beyond the cap.
  assert.deepEqual(choices.map(r=>[r.cost,r.minutes]),[[null,2],[750,15],[270,60]]);
  assert.equal(choices[2].steps.at(-1).sailing,"09:50");
  assert.equal(choices[2].changes,2);
});

test("price selects the feasible middle fare when the cheapest boat finishes late",async()=>{
  const {compute}=require("../web/atlas-planner.js");
  const points=[port,light].map((geo,i)=>({key:String(i),label:String(i),geo}));
  const run=finish=>compute(points,{from:"0",to:"1",stay:5,begin:390,finish,
    date:"2026-12-30",radius:35,preset:"price",limit:40,transit:true},{
    road:async()=>null,transit:async(a,b,departure)=>route({
      origin:a.geo,destination:b.geo,departure,estimates:true,walkLimit:40,islandBike:true})
  });
  const [,fast,cheap]=await run(565);
  assert.equal(fast.cost,null);
  assert.equal(fast.minutes,157);
  assert.equal(cheap.late,0);
  assert.equal(cheap.cost,2100);
  assert.equal(cheap.minutes,175);
  assert.equal((await run(564))[2].cost,null);
  assert.equal((await run(685))[2].cost,1190);
});

test("a slower first leg must not force an unpriced fallback at the lighthouse",async()=>{
  const {compute}=require("../web/atlas-planner.js");
  const points=[port,light,taka].map((geo,i)=>({key:String(i),label:String(i),geo}));
  const run=finish=>compute(points,{from:"0",to:"2",stay:5,begin:390,finish,
    date:"2026-12-30",radius:35,preset:"price",limit:40,transit:true},{
    road:async()=>null,transit:async(a,b,departure)=>route({
      origin:a.geo,destination:b.geo,departure,estimates:true,walkLimit:40,islandBike:true})
  });
  const [,fast,cheap]=await run(720);
  assert.equal(fast.cost,null);
  assert.equal(cheap.cost,2610);
  assert.equal(cheap.gaps,0);
  assert.equal(cheap.late,0);
  assert.deepEqual(cheap.legs.slice(0,2).map(l=>sailings(l.route)),[["06:45","08:00"],["11:00"]]);
  assert.equal(cheap.legs[1].arrival,560);
  assert.equal(cheap.legs[2].arrival,700);
  // With enough time the cheaper ordinary ferry and the 13:00 return still win.
  const [,,relaxed]=await run(825);
  assert.equal(relaxed.cost,1700);
  assert.deepEqual(sailings(relaxed.legs[1].route),["13:00"]);
});

async function walkingPlan(origin,destination,limit,options={}) {
  const {compute,providers}=require("../web/atlas-planner.js");
  const cfg={from:"0",to:"1",stay:5,begin:565,finish:1200,date:"2026-12-30",radius:35,
    preset:"price",limit,transit:true,expanded:true,vehicle:"WALKING",...options};
  const points=[origin,destination].map((geo,i)=>({key:String(i),label:String(i),geo}));
  const provider=providers(new AbortController().signal,new Set(),cfg);
  provider.transit=async(a,b,departure)=>route({origin:a.geo,destination:b.geo,departure,
    estimates:true,walkLimit:limit,islandBike:cfg.islandBike});
  return compute(points,cfg,provider);
}

test("Ogijima direct walks and ferry access share the 40 minute limit in both directions",async()=>{
  for(const limit of [25,39,40,41]) {
    for(const [a,b] of [[ogi,light],[light,ogi],[taka,light],[light,taka]]) {
      for(const p of await walkingPlan(a,b,limit)) {
        const l=p.legs[0];
        assert.equal(p.gaps,Number(limit<40));
        if(limit<40) {
          assert.match(l.reason,/40 分钟/);
          assert.ok(!l.route);
        } else {
          assert.equal(l.route.walk,40);
          if(a!==taka && b!==taka) {
            assert.equal(l.route.minutes,40);
            assert.equal(l.route.cost,0);
            assert.equal(l.route.approx,true);
            assert.deepEqual(l.route.path,[]);
            assert.equal(l.route.meters,undefined);
          } else assert.equal(l.route.source,"seto");
        }
      }
    }
  }
  const [,,bike]=await walkingPlan(ogi,light,25,{islandBike:true});
  assert.equal(bike.cost,null);
  assert.equal(bike.legs[0].route.steps[0].mode,"bike");
});

test("Ogijima walk fallback needs both landmarks and also covers walking-only plans",async()=>{
  const north=(p,m)=>[p[0]+m/111195,p[1]];
  const walk=async(a,b,limit=40)=>(await walkingPlan(a,b,limit,{transit:false}))[0].legs[0];
  assert.equal((await walk(north(ogi,119),north(light,-119))).route.minutes,40);
  assert.ok((await walk(light,ogi,39)).gap);
  for(const [a,b] of [[north(ogi,121),light],[ogi,north(light,-121)],[light,north(light,-200)],
    [port,north(port,1427)],[[35.68,139.69],[35.692,139.69]]]) {
    const r=(await walk(a,b)).route;
    assert.equal(r.minutes,Math.ceil(r.meters/80));
    assert.ok(r.approx && r.minutes<25);
  }
  assert.doesNotMatch((await walk(light,north(light,-200),1)).reason,/男木港/);
  assert.ok((await walk(ogi,taka)).gap);
});

test("a local walk is not a ferry trip back to the same port",()=>{
  for(const [a,b] of [[ogi,light],[light,ogi]]) {
    const options={walkLimit:40};
    assert.deepEqual(journeys(a,b,"09:05",options),[]);
    assert.deepEqual(journeys(a,b,"06:35",{...options,islandBike:true}),[]);
    const bike=journeys(a,b,"09:05",{...options,islandBike:true});
    assert.deepEqual(bike.map(r=>r.steps.map(s=>s.mode)),[["bike"]]);
    assert.equal(bike[0].cost,null);
  }
  // A genuine connection at Takamatsu still needs two ferry services.
  assert.deepEqual(journeys(port,ogi,"08:30").map(sailings),[["08:40","10:00"],["09:07","12:00"]]);
});

test("Seto boarding uses the exact instant but sailing times stay on the timetable",()=>{
  const from=(departure,origin=port,destination=taka)=>route({
    origin,destination,departure,estimates:true,walkLimit:40});
  const jst=t=>"2026-12-30T"+t+"+09:00";
  for(const t of ["19:34:59","19:35","19:35:00"]) {
    const [last]=from(jst(t));
    assert.equal(last.steps[0].start,jst("19:45:00"));
    assert.equal(last.steps[0].wait,10);
  }
  for(const t of ["19:35:00.001","19:35:01","19:35:59","23:59:59"])
    assert.deepEqual(from(jst(t)),[]);
  assert.deepEqual(from("2026-12-30T10:35:01Z"),[]);
  assert.deepEqual(from("2026-12-30T02:35:01-08:00"),[]);
  assert.deepEqual(from("2026-12-29T23:30:01Z").map(sailings),[["09:07"]]);
  assert.equal(from("2026-12-30T23:30:01Z")[0].steps[0].start,"2026-12-31T09:07:00+09:00");
  assert.deepEqual(from("2026-12-30T15:00:00Z"),[]);
});

test("Seto access consumes the boarding margin and a scheduled departure resets seconds",()=>{
  const at=(origin,destination,t)=>route({origin,destination,estimates:true,walkLimit:40,
    departure:"2026-12-30T"+t+"+09:00"})[0];
  const village=[34.46074,133.99724];
  assert.deepEqual(sailings(at(village,ogi,"08:04:00")),["08:40","10:00"]);
  const later=at(village,ogi,"08:04:01");
  assert.deepEqual(sailings(later),["09:07","12:00"]);
  assert.equal(later.steps[0].end,"2026-12-30T08:28:01+09:00");
  assert.equal(later.steps.at(-1).end,"2026-12-30T12:40:00+09:00");
  assert.equal(later.minutes,276);
  assert.equal(at(light,taka,"16:10:00").steps.at(-1).sailing,"17:00");
  assert.equal(at(light,taka,"16:10:01"),undefined);
  const early=at(port,ogi,"08:29:59");
  assert.deepEqual(sailings(early),["08:40","10:00"]);
  assert.equal(early.steps[1].start,"2026-12-30T10:00:00+09:00");
  assert.equal(early.steps[1].wait,50);
});
