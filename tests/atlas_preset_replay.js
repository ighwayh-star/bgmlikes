/** Replay station pairs in Tokyo on the same national rail pack, with no API. */
const network=require("../web/atlas-kanto.js");
const {compute}=require("../web/atlas-planner.js");
const feed=require("../web/japanrail.gtfs.json");
const find=network([feed]);
const names=["浅草","上野","新宿","銀座","池袋","東京","押上","渋谷","秋葉原","六本木","神保町","中野"];
const points=names.map(name=>{
  const stop=feed.stops.find(([lat,lng,label])=>name===label && lat>35.6 && lat<35.8 && lng>139.6 && lng<139.9);
  if(!stop)throw Error(name);
  return {geo:stop.slice(0,2),label:name,key:name};
});

async function replay(expanded) {
  let distinct=0,priced=0,candidates=0,complete=0;
  const cases=[];
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
    const a=points[i],b=points[j];
    const cfg={from:a.key,to:b.key,stay:0,begin:540,finish:1200,date:"2026-12-30",radius:0,
      preset:"balanced",limit:60,transit:true};
    const plans=await compute([a,b],cfg,{road:async()=>null,sharedTransit:true,
      transit:async(x,y,departure)=>{
        const options=find({origin:x.geo,destination:y.geo,departure,expanded,estimates:true,walkLimit:60});
        candidates+=options.length;
        return options;
      }});
    if(plans.every(p=>!p.gaps))complete++;
    if(plans[2].cost!=null)priced++;
    const choices=plans.map(p=>({preset:p.preset,minutes:p.minutes,walk:p.walk,changes:p.changes,cost:p.cost,
      lines:p.legs[0].route?.steps.filter(s=>s.mode!=="walk").map(s=>s.name)}));
    if(new Set(choices.map(({preset,...r})=>JSON.stringify(r))).size>1)distinct++;
    cases.push({from:a.key,to:b.key,choices});
  }
  return {expanded,total:cases.length,complete,distinct,priced,candidates,cases};
}

(async()=>{
  const rows=[await replay(false),await replay(true)];
  console.log(JSON.stringify(rows,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
