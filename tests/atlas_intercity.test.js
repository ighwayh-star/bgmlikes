const test=require("node:test");
const assert=require("node:assert/strict");
const route=require("../web/atlas-kanto.js")([require("../web/japanrail.gtfs.json")]);
const shinjuku=[35.68924,139.70107],sapporo=[43.0686,141.35],haneda=[35.5498,139.78602];
function search(origin,destination,options={}){
  return route({origin,destination,departure:"2026-12-28T08:00:00+09:00",estimates:true,...options});
}
function nationalRouter(zones){
  const fs=require("node:fs"), zlib=require("node:zlib");
  const buses=zones.map(n=>JSON.parse(zlib.gunzipSync(
    fs.readFileSync(require.resolve("../web/japan-transit/jp"+n+".json.gz")))));
  return require("../web/atlas-kanto.js")([require("../web/japanrail.gtfs.json"),
    require("../web/kantoferry.gtfs.json"),...buses]);
}
test("Intercity search resumes distant multi-bus connections on the Noto Peninsula",()=>{
  const router=nationalRouter([16,17]);
  const kanazawa=[36.5781,136.6482];
  for(const stop of [[37.45275,137.0736],[37.44292,137.2704]]){
    for(const [origin,destination] of [[kanazawa,stop],[stop,kanazawa]]){
      const q={origin,destination,departure:"2026-12-30T09:05:00+09:00",estimates:true,walkLimit:25};
      const [result]=router(q);
      assert.ok(result && result.walk<=q.walkLimit && result.changes<=4);
      assert.ok(result.steps.filter(s=>s.mode==="bus").length>=2);
      assert.ok(result.steps.some(s=>s.mode==="train"));
      assert.deepEqual(router({...q,walkLimit:0}),[]);
    }
  }
});
test("Takasaki Arena and Yamanaka Onsen can use the distant Kaga bus interchange in either direction",()=>{
  const router=nationalRouter([10,11,17,18]);
  const onsen=[36.24552,136.372793];
  for(const arena of [[36.315591,139.012622],[36.316175,139.012701]]){
    for(const [origin,destination] of [[arena,onsen],[onsen,arena]]){
      const [result]=router({origin,destination,departure:"2026-12-30T09:05:00+09:00",estimates:true,walkLimit:25});
      assert.ok(result && result.walk<=25);
      const bus=result.steps.find(s=>s.mode==="bus");
      assert.equal(bus[origin===arena?"origin":"destination"],"加賀温泉駅");
      assert.ok(result.steps.some(s=>s.mode==="train"));
    }
  }
});
test("Takasaki Arena to Gushikawa via a distant airport, after the morning train",()=>{
  const router=nationalRouter([10,11,47]);
  const arena=[36.315591,139.012622], shop=[26.349002,127.870164];
  for(const [origin,destination] of [[arena,shop],[shop,arena]]){
    const q={origin,destination,departure:"2026-12-30T13:49:00+09:00",estimates:true,air:true,walkLimit:25};
    const flight=router(q).find(r=>r.feedsUsed.includes("air"));
    assert.ok(flight && flight.walk<=25);
    assert.ok(flight.steps.some(s=>s.mode==="train"));
    assert.ok(flight.steps.some(s=>s.mode==="bus"));
    assert.match(flight.steps.find(s=>s.mode==="air").name,origin===arena?/HND → OKA/:/OKA → HND/);
  }
});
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
test("Reserve the final walk before choosing an airport feeder in Okinawa",()=>{
  const {gunzipSync}=require("node:zlib"), {readFileSync}=require("node:fs");
  const bus=JSON.parse(gunzipSync(readFileSync(require.resolve("../web/japan-transit/jp47.json.gz"))));
  const query=require("../web/atlas-kanto.js")([require("../web/japanrail.gtfs.json"),bus]);
  const run=walkLimit=>query({origin:[26.19,127.678],destination:[24.336,124.088],
    departure:"2026-12-30T09:05:00+09:00",estimates:true,air:true,walkLimit})
    .find(r=>r.feedsUsed.includes("air"));
  // The fastest connection to OKA walks 21 min. Taketomi needs another 10.
  assert.equal(run(31).walk,31);
  const flight=run(25);
  assert.ok(flight);
  assert.deepEqual(flight.steps.filter(s=>s.mode!=="walk").map(s=>s.mode),
    ["bus","train","air","bus","ferry"]);
  assert.equal(flight.walk,14);
  assert.equal(flight.minutes,314);
  assert.equal(run(14).walk,14);
  assert.equal(run(13),undefined);
});
