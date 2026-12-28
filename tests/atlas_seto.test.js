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
  assert.equal(at(taka,light,"09:30"),undefined);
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
