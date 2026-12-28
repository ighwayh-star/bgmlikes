const test=require("node:test");
const assert=require("node:assert/strict");
const {separateRoutes,routeTransfers}=require("../web/atlas-google.js");

function lanes(...paths){
  const lines=paths.map(path=>({mode:"train",pts:path.map(([x,y])=>({x,y}))}));
  separateRoutes(lines,p=>p.x,p=>p.y,800,600,1);
  return lines.map(l=>l.pts);
}
test("Shared section splits on partial reverse overlap, including intermediate vertices",()=>{
  const [out,back]=lanes([[0,100],[400,100]],[[350,100],[200,100],[50,100]]);
  assert.equal(out[0].y,100);
  assert.equal(out.at(-1).y,100);
  assert.equal(Math.abs(out[2].y-back[0].y),10);
  assert.ok(back.every(p=>p.y===back[0].y));
});
test("Crossings stay put and three coincident lines separate",()=>{
  const a=[[0,100],[400,100]],b=[[200,0],[200,200]];
  assert.deepEqual(lanes(a,b).map(ps=>ps.map(p=>[p.x,p.y])),[a,b]);
  assert.equal(new Set(lanes(a,a,a).map(ps=>ps[0].y)).size,3);
});
test("Transfer keeps both platforms and ignores access walks and trip breaks",()=>{
  const steps=[{mode:"train",destination:"A"},{mode:"walk"},{mode:"bus",origin:"B"}];
  const route={steps,path:[[0,0],[1,1],[2,2],[3,3]]};
  const changes=routeTransfers([{route},{route}]);
  assert.deepEqual(changes.map(c=>c.num),[1,2]);
  assert.deepEqual(changes[0].from,[1,1]);
  assert.deepEqual(changes[0].to,[2,2]);
  assert.equal(changes[0].name,"B");
});
