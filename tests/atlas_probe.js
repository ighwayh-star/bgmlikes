// Offline probe of the same nationwide network and endpoint shards as the map.
const fs = require("node:fs");
const zlib = require("node:zlib");
const path = require("node:path");
const network = require("../web/atlas-kanto.js");
const fixture = require("./atlas_cases.json");
const zones = require("../web/japan-transit/index.json");
const core = ["japanrail","kantoferry"].map(id=>require("../web/"+id+".gtfs.json"));

function feedsFor(points) {
  const cells = new Set();
  for (const [x,y] of points)
    for(let i=Math.floor((x-.065)*5);i<=Math.floor((x+.065)*5);i++)
      for(let j=Math.floor((y-.085)*5);j<=Math.floor((y+.085)*5);j++) cells.add(i*1000+j);
  return core.concat(Object.entries(zones).filter(([,z])=>z.cells.some(c=>cells.has(c)))
    .map(([id])=>JSON.parse(zlib.gunzipSync(fs.readFileSync(
      path.join(__dirname,"../web/japan-transit",id+".json.gz"))))));
}

function nearest(feeds,[x,y]) {
  const best = {};
  for(const f of feeds) {
    const connected = new Set();
    for(const [,a,b] of f.edges) { connected.add(a); connected.add(b); }
    for(const i of connected) {
      const [lat,lon,name] = f.stops[i];
      const meters = Math.round(111195*Math.hypot(lat-x,(lon-y)*Math.cos((lat+x)*Math.PI/360)));
      if(!best[f.mode] || meters<best[f.mode].meters)
        best[f.mode]={name,meters,minWalk:Math.ceil(meters/64)};
    }
  }
  return best;
}

const results = [];
for(const [key,ids] of Object.entries(fixture.cases)) {
  if(!key.startsWith("pair-")) continue;
  const [a,b] = ids.map(id=>fixture.points[id]);
  const feeds = feedsFor([a.geo,b.geo]);
  const route = network(feeds);
  const row = {key,ids,origin:nearest(feeds,a.geo),destination:nearest(feeds,b.geo),checks:{}};
  for(const [label,reverse,walkLimit] of [["default",false,25],["reverse",true,25],["extended",false,60]]) {
    const [origin,destination] = reverse?[b.geo,a.geo]:[a.geo,b.geo];
    const options = route({origin,destination,walkLimit,departure:"2026-12-30T09:05:00+09:00",
      estimates:true,air:true,coach:true});
    if(options.some(r=>r.walk>walkLimit || !(r.minutes>0))) throw Error(key+" invalid route");
    row.checks[label] = options.map(r=>({minutes:r.minutes,walk:r.walk,lines:r.steps.map(s=>s.name).filter(Boolean)}));
  }
  const known = fixture.known_gaps.some(([x,y])=>x===ids[0] && y===ids[1]);
  const reverseGap = fixture.reverse_gaps.some(([x,y])=>x===ids[0] && y===ids[1]);
  if((!known && !row.checks.default.length) || (!reverseGap && !row.checks.reverse.length)) process.exitCode=1;
  if(key==="pair-3-1" && !row.checks.extended.length) process.exitCode=1;
  results.push(row);
  console.error(key,...Object.values(row.checks).map(o=>o[0]?.minutes??"-"));
}
const json = JSON.stringify(results,null,2);
if(process.argv[2]) fs.writeFileSync(process.argv[2],json);
else console.log(json);
