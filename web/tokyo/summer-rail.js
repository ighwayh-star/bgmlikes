// 晴空电车. Only undo our own style changes so density and camera stay intact.
export function installSummerRail(atlas,season,effects) {
  const undo=[];
  const dispose=()=>{while(undo.length)undo.pop()()};
  try {
    if(season==='auto') season=['winter','spring','summer','autumn'][Math.floor((new Date().getMonth()+1)%12/3)];
    summerRail(atlas.native,season,undo);
    decorate(atlas,effects,undo);
    return dispose;
  } catch(error) {
    dispose();
    throw error;
  }
}

function summerRail(m,season,undo) {
  const z=(...s)=>['interpolate',['linear'],['zoom'],...s];
  const paint=(id,props)=>Object.entries(props).forEach(([k,v])=>{
    const prev=m.getPaintProperty(id,k);
    undo.push(()=>m.setPaintProperty(id,k,prev ?? null));
    m.setPaintProperty(id,k,v);
  });
  function layer(spec,before){
    m.addLayer(spec,before);
    undo.push(()=>m.removeLayer(spec.id));
  }
  const leaves={
    spring:['#c8ecba','#ffaec9','#ffe6ee','#d782a8'],
    summer:['#a8e7ae','#52be96','#ceef93','#479b83'],
    autumn:['#ffe2a0','#f48e57','#ffcb6f','#ce6550'],
    winter:['#d5edf2','#9ec5d6','#ffffff','#7996ae']
  }[season];
  const aqua='#59cde7';
  paint('paper',{'background-color':aqua});
  paint('land',{'fill-color':'#fff1db'});
  paint('forest',{'fill-color':'#8bdbb5','fill-opacity':z(6,.3,11,.9)});
  paint('green',{'fill-color':['match',['get','kind'],
    ['park','garden','grass','recreation_ground','pitch'],leaves[0],
    ['forest','wood'],'#81d6b4','hospital','#ffcdda',['school','university'],'#e0dbfa',
    ['retail','commercial'],'#ffdac7','industrial','#e7dfea','transparent']});
  paint('water',{'fill-color':aqua});
  const c=document.createElement('canvas');
  c.width=c.height=512;
  const ctx=c.getContext('2d');
  let seed=107;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  for(let i=0;i<135;i++){
    const x=rand()*512,y=rand()*512,r=rand()*10+2;
    ctx.fillStyle=i<70?'#ffffff4d':'#189ac025';
    ctx.beginPath();ctx.ellipse(x,y,r*1.7,r*.26,-.08,0,Math.PI*2);ctx.fill();
  }
  for(const [x,y,r] of [[76,27,8],[191,248,12],[411,382,6],[388,113,10],[63,428,4]]){
    ctx.save();ctx.translate(x,y);ctx.scale(r*.7,r);ctx.fillStyle='#ffffffed';
    ctx.fill(new Path2D('M0 -1 Q0 0 1 0 Q0 0 0 1 Q0 0 -1 0 Q0 0 0 -1'));ctx.restore();
  }
  m.addImage('ramune',ctx.getImageData(0,0,512,512),{pixelRatio:1});
  undo.push(()=>m.removeImage('ramune'));
  c.width=c.height=192;
  for(const [x,y] of [[19,27],[45,39],[135,39],[91,90],[115,101],[38,145],[158,157]]){
    ctx.save();ctx.translate(x,y);
    ctx.fillStyle=leaves[3];ctx.beginPath();ctx.ellipse(3,6,9,6,0,0,7);ctx.fill();
    for(const [dx,dy,r,color] of [[0,0,9,1],[-5,-1,5,1],[4,0,6,1],[-2,-5,5,2],[-6,-3,3,2],[5,-5,2,2]]){
      ctx.fillStyle=leaves[color];ctx.beginPath();ctx.arc(dx,dy,r,0,7);ctx.fill();
    }
    ctx.restore();
  }
  m.addImage('summer-grove',ctx.getImageData(0,0,192,192),{pixelRatio:1});
  undo.push(()=>m.removeImage('summer-grove'));
  layer({id:'park-trees',type:'fill',source:'osm','source-layer':'landuse',minzoom:12,
    filter:['in',['get','kind'],['literal',['park','garden','forest','wood']]],
    paint:{'fill-pattern':'summer-grove','fill-opacity':z(12,0,14,.68,16,.94)}},'water');
  for(const [d,alpha] of [[18,.25],[8,.42]]){
    const width=z(10,1,13,d*.45,16,d,18,d*1.5);
    layer({id:'lagoon-'+d,type:'line',source:'osm','source-layer':'water',
      filter:['==',['geometry-type'],'Polygon'],layout:{'line-join':'round'},
      paint:{'line-color':'#a1ffe5','line-opacity':alpha,'line-width':width,
        'line-blur':2,'line-offset':z(10,.5,13,d*.225,16,d*.5,18,d*.75)}},'buildings');
  }
  layer({id:'glints',type:'fill',source:'osm','source-layer':'water',
    paint:{'fill-pattern':'ramune','fill-opacity':.85}},'buildings');
  layer({id:'surf',type:'line',source:'osm','source-layer':'water',
    filter:['==',['geometry-type'],'Polygon'],paint:{'line-color':'#f9ffff',
      'line-width':z(10,1,15,3,18,5),'line-opacity':.83}},'buildings');
  const roofOpacity=z(12,0,13,.25,15,.8,16,.96);
  layer({id:'shade',type:'fill',source:'osm','source-layer':'buildings',
    paint:{'fill-translate':[1.4,2.4],'fill-color':'#b8a0bf','fill-opacity':roofOpacity}},'buildings');
  paint('buildings',{'fill-color':['step',['coalesce',['get','height'],0],
    '#ffd5c1',6,'#ffe2c1',9,'#ffbdab',12,'#d2d5f2',18,'#c0deec'],
    'fill-outline-color':'#d1abba','fill-opacity':roofOpacity});
  for(const [layer,tone] of Object.entries({
    footway:'#fffaf5',local:'#fffefd',secondary:'#fffefd',primary:'#ffc578',
    'primary-edge':'#fffdfb',motorway:'#ff9e7e','motorway-edge':'#fffefd',
    borders:'#897eae',rail:'#eb6492',tracks:'#fffaf5'
  }))paint(layer,{'line-color':tone});
  paint('rail',{'line-width':z(8,.55,12,1.8,15,3.5,18,6)});
  paint('tracks',{'line-width':z(11,.6,15,1.5,18,2.6),'line-dasharray':[3,2]});
  m.setLayerZoomRange('tracks',11,24);
  undo.push(()=>m.setLayerZoomRange('tracks',14,24));
  for(const [layer,tone] of Object.entries({cities:'#303465',district:'#3d4474',
    quarter:'#706492',station:'#214c7e',neighbourhood:'#786582',avenue:'#976343',
    street:'#82687f','line-name':'#bd3b6d',numbers:'#806e92'})){
    paint(layer,{'text-color':tone,'text-halo-color':'#fffefa','text-halo-width':1.8});
  }
  for(const prop of ['text-font','text-size','icon-size']){
    const original=m.getLayoutProperty('station',prop);
    undo.push(()=>m.setLayoutProperty('station',prop,original));
  }
  m.setLayoutProperty('station','text-font',['Microsoft YaHei Bold','sans-serif']);
  m.setLayoutProperty('station','text-size',z(11,12,15,15,18,17));
  m.setLayoutProperty('station','icon-size',1.05);
}

// Original miniature illustrations. The map overlay, including all hit targets,
// sits above these decorations.
const art={
  train:`<path d="M19 12l6-7 9 6m-14-7h12" fill="none"/>
    <rect x="3" y="12" width="58" height="22" rx="6" fill="#3caa99"/>
    <path d="M4 18h56v10H4z" fill="#fff0be" stroke="none"/>
    <path d="M8 18h7v7H8zm10 0h7v7h-7zm10 0h7v7h-7zm10 0h7v7h-7zm10 0h8v7h-8z" fill="#356280"/>
    <path d="M10 14h44" stroke="white"/><path d="M9 36h9m27 0h9" stroke-width="4"/>
    <circle cx="56" cy="30" r="2" fill="#ffdf58"/>`,
  boat:`<path d="M4 46q22 5 55-1l-9 11H15Z" fill="#fc827a"/>
    <path d="M32 45V5M28 11L9 40h19zm8 7l17 21H36Z" fill="#fffbed"/>
    <path d="M33 6l14 4-14 4" fill="#ff7094"/><path d="M5 59q9-5 18 0t18 0t18 0" stroke="#fff" fill="none"/>`,
  fuji:`<path d="M2 47Q15 42 26 17h12q12 23 24 30Z" fill="#79a6ed"/>
    <path d="M26 17h12l8 14-9-4-3 6-6-7-10 6z" fill="#fff"/>
    <path d="M7 47h50M12 52h37" stroke="#559c99" stroke-width="4"/>
    <circle cx="51" cy="12" r="7" fill="#ff8690" stroke="none"/>`,
  tokyo:`<path d="M32 2v11m-2 0h4q2 30 17 46h-9q-10-18-20 0h-9q15-16 17-46Z" fill="#ff7053"/>
    <path d="M22 46l16-10m4 10L26 36m2-8h8" stroke="#fff8df"/>
    <path d="M21 31h22v6H21zM28 15h8v5h-8z" fill="#ffe6af"/>`,
  skytree:`<path d="M32 1v14M30 14h4l6 46H24z" fill="#d1f6fc"/>
    <path d="M24 17h16l-3 6H27zM20 27h24l-5 9H25z" fill="#8dbbf4"/>
    <path d="M27 56l9-9-7-8m8 17-9-9 7-8" fill="none" stroke="#8499cd"/>`,
  candle:`<path d="M32 2v9M18 55h28l-6-33H24Z" fill="#fffbee"/>
    <path d="M22 45l18-12-15-4m17 19L24 37l15-9" fill="none" stroke="#6997b6"/>
    <path d="M19 12h26l-3 11H22Z" fill="#7ad8e9"/><path d="M15 12h34L32 6Z" fill="#ffb769"/>
    <path d="M9 57q0-10 13-5 7-10 17-2 14-5 16 7Z" fill="#74c38a"/>`
};
const landmarks=[
  ['fuji',138.7274,35.3606,7,14],['tokyo',139.74543,35.65858,11,17],
  ['skytree',139.8107,35.71006,11,17],['candle',139.4796,35.2997,13,17]
];

function decorate(atlas,effects,undo){
  const m=atlas.native, host=atlas.host;
  const layer=document.createElement('div');
  layer.className='rail-art';
  layer.setAttribute('aria-hidden','true');
  host.insertBefore(layer,atlas.root);
  host.classList.add('summer-rail');
  host.classList.toggle('rail-motion',effects);
  const css=document.createElement('style');
  css.textContent=skinCSS;
  document.head.append(css);
  function sticker(kind,x,y,width){
    const el=document.createElement('span');
    el.className='rail-'+kind;
    el.style.left=x+'px';
    el.style.top=y+'px';
    el.style.width=width+'px';
    el.innerHTML='<svg viewBox="0 0 64 '+(kind==='train'?40:64)+'" stroke="#343b68" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">'+art[kind]+'</svg>';
    layer.append(el);
    return el;
  }
  const pins=landmarks.map(([kind,lng,lat,min,max])=>({
    el:sticker(kind,0,0,kind==='fuji'?68:49),lng,lat,min,max
  }));
  let frame=0,dirty=true,train;
  const water=[];
  function follow(){
    const zoom=m.getZoom();
    for(const {el,lng,lat,min,max} of pins){
      el.hidden=zoom<min || zoom>=max;
      if(el.hidden)continue;
      const {x,y}=m.project([lng,lat]);
      el.style.transform='translate('+x+'px,'+(y-32)+'px)';
    }
    for(const {el,anchor} of water){
      const {x,y}=m.project(anchor);
      el.style.left=x+'px';
      el.style.top=y+'px';
    }
    if(train)train.follow();
  }
  follow();
  function schedule(){
    if(!dirty || frame || m.isMoving() || atlas.isMoving() || !m.loaded())return;
    frame=requestAnimationFrame(redraw);
  }
  function redraw(){
    frame=0;
    if(m.isMoving() || atlas.isMoving())return;
    dirty=false;
    for(const {el} of water)el.remove();
    water.length=0;
    const zoom=m.getZoom(), w=host.clientWidth,h=host.clientHeight;
    if(train && !train.inView(w,h)){
      train.el.remove();
      train=null;
    }
    if(zoom<8 || zoom>17)return;
    // Check the edges too, to keep boats out of narrow canals and off land.
    const wet=(x,y)=>m.queryRenderedFeatures([x,y],{layers:['water']}).length>0;
    let glints=0,boats=0;
    function* sampleWater(){
      for(let y=98;y<h-50 && glints<12;y+=132){
        for(let x=62+(y%91);x<w-45 && glints<12;x+=176){
          yield;
          if(!wet(x,y))continue;
          if(boats<2 && x>w*.2 && y>h*.25 && [[-48,0],[48,0],[0,-45],[0,45]].every(([a,b])=>wet(x+a,y+b))){
            water.push({el:sticker('boat',x,y,32),anchor:m.unproject([x,y])});
            boats++;
          }else{
            const star=document.createElement('i');
            star.style.cssText='left:'+x+'px;top:'+y+'px;animation-delay:-'+glints*.47+'s';
            layer.append(star);
            water.push({el:star,anchor:m.unproject([x,y])});
            glints++;
          }
        }
      }
    }
    const samples=sampleWater();
    function advance(){
      frame=0;
      const end=performance.now()+3;
      do {
        if(samples.next().done)return;
      } while(performance.now()<end);
      frame=requestAnimationFrame(advance);
    }
    if(!train && zoom>=11 && w>110 && h>130)train=placeTrain(m,w,h,sticker);
    frame=requestAnimationFrame(advance);
  }
  function pauseSampling(){
    cancelAnimationFrame(frame);
    frame=0;
    dirty=true;
  }
  m.on('movestart',pauseSampling);
  m.on('move',follow);
  m.on('idle',schedule);
  undo.push(()=>{
    cancelAnimationFrame(frame);
    m.off('idle',schedule);
    m.off('movestart',pauseSampling);
    m.off('move',follow);
    host.classList.remove('summer-rail','rail-motion');
    layer.remove();
    css.remove();
  });
  schedule();
}

function placeTrain(m,w,h,sticker){
  const routes=m.queryRenderedFeatures([[30,50],[w-30,h-30]],{layers:['rail']});
  let best=0, path;
  for(const feature of routes.slice(0,180)){
    const {type,coordinates}=feature.geometry;
    if(type!=='LineString' && type!=='MultiLineString')continue;
    if(feature.properties.is_tunnel || ['subway','disused'].includes(feature.properties.kind_detail))continue;
    for(const line of type==='LineString'?[coordinates]:coordinates){
      let run=[],length=0;
      for(const xy of line){
        const p=m.project(xy);
        if(p.x<25 || p.x>w-25 || p.y<50 || p.y>h-35){run=[];length=0;continue}
        if(run.length)length+=run[run.length-1].dist(p);
        run.push(p);
        if(length>best && length>95){best=length;path=run}
      }
    }
  }
  if(!path)return;
  if(path[0].x>path[path.length-1].x)path.reverse();
  const train=sticker('train',0,0,39);
  // Translate the existing route on pans without restarting the CSS animation.
  const origin=m.unproject([0,0]), zoom=m.getZoom();
  let scale=0;
  function follow(){
    const {x,y}=m.project(origin);
    train.style.translate=x+'px '+y+'px';
    const next=2**(m.getZoom()-zoom);
    if(next===scale)return;
    scale=next;
    train.style.offsetPath='path("M'+path.map(p=>(p.x*scale).toFixed(1)+' '+(p.y*scale).toFixed(1)).join(' L')+'")';
  }
  follow();
  train.style.animationDuration=Math.max(6,best/24)+'s';
  return {el:train,follow,inView(w,h){
    const {x,y}=m.project(origin);
    return zoom===m.getZoom() && path.every(p=>p.x+x>0 && p.x+x<w && p.y+y>0 && p.y+y<h);
  }};
}

const skinCSS=`
.rail-art{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.rail-art span[hidden]{display:none}
.rail-art span,.rail-art i{position:absolute;display:block;filter:drop-shadow(0 1px 1px #45406740)}
.rail-art span:not(.rail-train){translate:-50% -50%}
.rail-art svg{display:block;width:100%;height:auto;overflow:visible;filter:drop-shadow(1px 0 white) drop-shadow(-1px 0 white) drop-shadow(0 1px white) drop-shadow(0 -1px white)}
.rail-art i{color:white;font:22px/1 sans-serif}
.rail-art i::before{content:"✦"}
.rail-train{offset-distance:48%}
.summer-rail .scene-preview{border:3px solid #fffdf7;border-bottom-width:8px;border-radius:3px;box-shadow:0 1px 2px #50437740,0 4px 10px #42355335;background:#fffdf7}
.summer-rail .scene-preview img{border-radius:1px}
.summer-rail .scene-preview:not([data-count])::before{content:"";position:absolute;left:calc(50% - 5px);top:-7px;width:10px;height:10px;z-index:1;border:1.5px solid #3b375e;border-radius:48% 52% 51% 49%;background:radial-gradient(circle at 32% 25%,white 13%,transparent 21%),var(--tone,#ee5282);box-shadow:1px 2px 0 #47365c44,0 0 0 1px #fff}
.summer-rail .scene-preview::after{bottom:-14px}
.summer-rail .scene-preview.is-selected{border-width:5px 5px 13px}
.summer-rail .scene-preview.is-selected::after{bottom:-19px}
.summer-rail .active-location{box-shadow:0 0 0 2px #413b68,0 4px 9px #28204c55;border-radius:52% 49% 54% 46%;background:radial-gradient(circle at 30% 23%,#ffffffbb 1px,transparent 4px),var(--tone)}
.summer-rail .active-location::after{clip-path:polygon(50% 0,64% 32%,100% 50%,64% 68%,50% 100%,36% 68%,0 50%,36% 32%);inset:3px}
@media(prefers-reduced-motion:no-preference){
  .rail-motion .rail-train{animation-name:rail-trip;animation-timing-function:ease-in-out;animation-iteration-count:infinite;animation-direction:alternate}
  .rail-motion .rail-boat{animation:rail-bob 4s ease-in-out infinite alternate}
  .rail-motion .rail-art i{animation:rail-sun 3s ease-in-out infinite}
  .rail-motion .active-location::before{content:"";position:absolute;inset:-7px;border:2px solid var(--tone);border-radius:50%;animation:rail-wave 1.1s ease-out both}
  .rail-motion .active-location::after{animation:rail-star .85s ease-out}
}
@keyframes rail-trip{from{offset-distance:0%}to{offset-distance:100%}}
@keyframes rail-sun{0%,100%{scale:.2;opacity:.12}50%{scale:1;opacity:.94}}
@keyframes rail-bob{from{transform:translate(-3px,2px) rotate(-5deg)}to{transform:translate(4px,-3px) rotate(5deg)}}
@keyframes rail-wave{from{scale:.8;opacity:1}to{scale:2.5;opacity:0}}
@keyframes rail-star{0%{scale:.2;rotate:-90deg}60%{scale:1.3}100%{scale:1;rotate:0deg}}
`;
