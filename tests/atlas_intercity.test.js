const test=require("node:test");
const assert=require("node:assert/strict");
const route=require("../web/atlas-kanto.js")([require("../web/japanrail.gtfs.json")]);
const shinjuku=[35.68924,139.70107],sapporo=[43.0686,141.35],haneda=[35.5498,139.78602];
function search(origin,destination,options={}){
  return route({origin,destination,departure:"2026-12-28T08:00:00+09:00",estimates:true,...options});
}
test("Compare door-to-door air with rail and honour opt-out",()=>{
  const results=search(shinjuku,sapporo,{air:true});
  assert.ok(results.some(r=>!r.feedsUsed.includes("air")));
  const air=results.find(r=>r.feedsUsed.includes("air"));
  assert.ok(air.minutes>200 && air.cost===null);
  assert.equal(air.steps.find(s=>s.mode==="air").exit,25);
  assert.ok(!search(shinjuku,sapporo).some(r=>r.feedsUsed.includes("air")));
  assert.deepEqual(search(shinjuku,sapporo,{air:true,estimates:false}),[]);
});
test("Airport transfer to island boat, day window and reverse",()=>{
  const island=[24.336,124.094];
  for(const [a,b] of [[haneda,island],[island,haneda]]){
    const result=search(a,b,{air:true}).find(r=>r.feedsUsed.includes("air"));
    assert.equal(result.minutes,402);
    assert.deepEqual(result.steps.map(s=>s.mode),a===haneda?["air","bus","ferry"]:["ferry","bus","air"]);
  }
  assert.equal(search(haneda,island,{air:true,departure:"2026-12-28T21:00:00+09:00"}).length,0);
});
test("Highway coach, ferry and mountain cable car",()=>{
  const lake=[35.4982,138.7688];
  assert.equal(search(shinjuku,lake,{coach:true}).find(r=>r.feedsUsed.includes("coach")).minutes,135);
  assert.ok(!search(shinjuku,lake).some(r=>r.feedsUsed.includes("coach")));
  assert.equal(search([34.31137,132.30435],[34.302,132.322])[0].steps[0].mode,"ferry");
  assert.equal(search([35.24669,139.0347],[35.23781,138.99567])[0].steps[0].mode,"ropeway");
});
