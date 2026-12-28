const test=require("node:test");
const assert=require("node:assert/strict");
const network=require("../web/atlas-bus.js");
const feeds=["rail","bus","ferry"].map(id=>require("../web/kanto"+id+".gtfs.json"));
const find=network({schema:2,feeds});
function trip(origin,destination,options={}) {
  return find({origin,destination,departure:"2026-12-28T08:30:00+09:00",
    walkLimit:25,estimates:true,...options})[0];
}

test("Shonan Shinjuku and Enoden are continuous, with no fabricated price",()=>{
  const a=[35.690166,139.700089], b=[35.317975,139.550185];
  for(const r of [trip(a,b),trip(b,a)]) {
    assert.equal(r.changes,0);
    assert.equal(r.cost,null);
    assert.ok(r.estimated);
    assert.ok(r.steps.some(s=>s.name==="湘南新宿ライン"));
    assert.ok(r.path.length>50);
    assert.equal(r.minutes,r.walk+r.steps.filter(s=>s.mode!=="walk")
      .reduce((v,s)=>v+s.wait+(Date.parse(s.end)-Date.parse(s.start))/60000,0));
  }
  assert.equal(trip(a,b,{estimates:false}),undefined);
  assert.equal(trip(a,b,{walkLimit:1}),undefined);
  assert.equal(trip(a,b,{departure:"2026-12-28T02:30:00+09:00"}),undefined);
  assert.ok(trip(b,[35.307668,139.493868]).steps.some(s=>s.name==="江ノ島電鉄線"));
});
test("train and bus connections respect the total walking budget",()=>{
  const r=trip([35.66,139.7],[35.59,139.65]);
  assert.deepEqual(r.feedsUsed,["kantorail","kantobus"]);
  assert.ok(r.walk<=25 && r.changes>=1 && r.changes<=4);
  assert.equal(r.walk,r.steps.filter(s=>s.mode==="walk")
    .reduce((v,s)=>v+(Date.parse(s.end)-Date.parse(s.start))/60000,0));
});
test("BRT, ferry and high speed rail",()=>{
  assert.ok(trip([35.664973,139.760355],[35.64556,139.78404]).steps.some(s=>s.operator==="東京BRT"));
  const ferry=trip([35.22039,139.71504],[35.16914,139.81796]);
  assert.equal(ferry.steps[0].mode,"ferry");
  assert.equal(ferry.minutes-ferry.steps[0].wait,40);
  assert.ok(trip([35.68,139.76],[36.56,139.89]).steps.some(s=>s.name==="東北新幹線"));
});
test("long intercity connection stays within worker limits",()=>{
  const r=trip([35.69,139.7],[36.45,140.45]);
  assert.ok(r?.walk<=25 && r.changes<=4);
});
