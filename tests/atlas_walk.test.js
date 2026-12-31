const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const src=fs.readFileSync(require.resolve("../web/tokyo/atlas-walk.js"),"utf8");

// Two cul-de-sacs are joined by a track just north of the initial tile.
async function route(properties={},drive=false){
  let reply;
  const context=vm.createContext({
    URL,location:{href:"https://example.org/"},importScripts(){},
    self:{postMessage(data){reply=data;}},
    pmtiles:{PMTiles:class{
      getHeader(){return {maxZoom:15};}
      getZxy(z,x,y){return {data:[x,y]};}
    }},
    atlasVector:{decode([x,y]){
      if(x!==16384 || ![16383,16384].includes(y))return null;
      const north=y===16383;
      return {length:1,feature:()=>({type:2,extent:4096,
        properties:north?{kind_detail:"track",...properties}:{kind_detail:"residential"},
        loadGeometry:()=>north?[[{x:600,y:4096},{x:3400,y:4096}]]:
          [600,3400].map(x=>[{x,y:0},{x,y:1500}])
      })};
    }}
  });
  vm.runInContext(src,context);
  await vm.runInContext("self.onmessage({data:{a:unproject([600,1500].map(v=>v+2**26),2**27),b:unproject([3400,1500].map(v=>v+2**26),2**27),drive:"+drive+"}})",context);
  return reply;
}
test("walking retries across tile boundaries without opening private tracks or driving on trails",async()=>{
  const {result}=await route();
  assert.ok(result.meters>1700 && result.meters<1750);
  for(const restriction of [{access:"private"},{foot:"no"},{foot:"private"}])
    assert.equal((await route(restriction)).diagnostic.failure,"disconnected");
  assert.equal((await route({},true)).result,null);
});

test("station access reports actual detours and distinguishes missing roads",async()=>{
  const {longAccess,gapReason}=require("../web/atlas-planner.js");
  const a={geo:[35.6,139.6]},b={geo:[35.9,139.6]};
  const info={origin:{nearest:{name:"内畑",meters:2264,geo:[35.62,139.6]}},destination:{nearest:{meters:0}}};
  for(const [path,reason] of [[{meters:6362,offsets:[0,0]},/6362 米.*80 分钟.*60 分钟/],[null,/未连通/]]){
    const notes={};
    await longAccess(a,b,null,info,null,new AbortController().signal,{limit:60},
      async(a,b,signal,drive,detail)=>{detail.failure="disconnected";return path;},notes);
    assert.match(gapReason({...info,...notes},60,500),reason);
  }
});
