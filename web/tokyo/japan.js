// National view, sharing the trial's renderer and preview interaction.
window.japan = (() => {
  const overview=[[122.7,23.9],[146.1,45.7]]
  const padding=()=>innerWidth<700?{top:190,right:32,bottom:70,left:32}:
    {top:54,right:60,bottom:60,left:Math.min(425,Math.round(innerWidth*.34))}
  const camera={bounds:overview,fitBoundsOptions:{padding:padding()},minZoom:3,
    maxBounds:[[115,15],[162,52]],renderWorldCopies:false}
  let map,popup,all,places,works,selected
  const input=document.querySelector('#query')
  input.disabled=true
  const results=document.querySelector('#results')
  const current=document.querySelector('#selected')
  const norm=s=>s.toLowerCase().normalize('NFKC').replace(/[\s！!・·]/g,'')
  const source=()=>map.getSource('pilgrimage')
  const data=features=>({type:'FeatureCollection',features})
  function fly(bounds,maxZoom=16){
    map.fitBounds(bounds,{padding:padding(),duration:1250,maxZoom})
  }
  function pick(work){
    selected=work
    current.hidden=!work
    popup.remove()
    const check=document.querySelector('#scenes')
    check.checked=true
    check.onchange()
    source().setData(data(work?work.features:all))
    if(work){
      current.querySelector('span').textContent=work.title+' · '+work.features.length+' 个地标'
      const bounds=new maplibregl.LngLatBounds()
      for(const feature of work.features)bounds.extend(feature.geometry.coordinates)
      fly(bounds)
    }
  }
  function choose(place){
    input.value=''
    results.hidden=true
    input.blur()
    popup.remove()
    if(place.features)pick(place)
    else if(place.center)map.flyTo({center:place.center,zoom:16.5,duration:1400})
    else fly(place.bounds)
  }
  function search(){
    const q=norm(input.value)
    results.replaceChildren()
    const matches=q?[
      ...places.filter(p=>p.search.includes(q)).sort((a,b)=>
        Number(norm(b.title)===q)-Number(norm(a.title)===q)).slice(0,7),
      ...works.filter(w=>w.search.includes(q)).slice(0,30)
    ]:places.filter(p=>p.id?.length===2)
    if(!matches.length)results.textContent='没有匹配的区域或作品'
    for(const item of matches){
      const row=document.createElement('button')
      const title=document.createElement('span')
      title.textContent=item.title
      const note=document.createElement('small')
      note.textContent=item.features?item.features.length+' 个地标':item.type
      if(item.features)title.style.borderLeft='4px solid '+item.color
      title.style.paddingLeft='6px'
      row.append(title,note)
      row.onclick=()=>choose(item)
      results.append(row)
    }
    results.scrollTop=0
    results.hidden=false
  }
  async function init(instance,card,stops){
    map=instance
    popup=card
    const [catalog,regions]=await Promise.all(['works.json','regions.json'].map(async path=>{
      const response=await fetch(path)
      if(!response.ok)throw new Error(path)
      return response.json()
    }))
    works=catalog.map(w=>({
      title:w.title,color:w.color,search:norm(w.title+' '+(w.original||'')),
      features:w.points.map(([x,y,name,image,ep])=>({
        type:'Feature',geometry:{type:'Point',coordinates:[x,y]},
        properties:{name,image,ep,title:w.title,color:w.color}
      }))
    })).sort((a,b)=>b.features.length-a.features.length)
    all=works.flatMap(w=>w.features)
    places=regions.sort((a,b)=>a.id.length-b.id.length).map(r=>({
      ...r,title:r.cn||r.name,type:r.id.length===2?'都道府县':r.parent,
      search:norm(r.name+' '+r.cn)
    }))
    const shortcuts={'全国':{bounds:overview},'札幌':{center:[141.35,43.068]},
      '下北泽':{center:stops.下北泽},'丰桥':{center:[137.382,34.7628]},
      '京都':{center:[135.7588,34.9856]},'那霸':{center:[127.684,26.215]}}
    for(const [title,item] of Object.entries(shortcuts)){
      const b=document.createElement('button')
      b.textContent=title
      b.onclick=()=>choose(item)
      document.querySelector('nav').append(b)
    }
    places.unshift(...Object.entries({...stops,'下北沢':stops.下北泽,'镰仓':[139.5504,35.319],
      '大阪':[135.498,34.702],'福冈':[130.42,33.59],'石垣岛':[124.157,24.336]})
      .map(([title,center])=>({title,center,type:'街区',search:norm(title)})))
    input.disabled=false
    input.onfocus=search
    input.oninput=search
    input.onkeydown=e=>{
      if(e.key==='Escape')results.hidden=true
      if(e.key==='Enter'&&!e.isComposing)results.querySelector('button')?.click()
    }
    document.addEventListener('pointerdown',e=>{
      if(e.target!==input&&!results.contains(e.target))results.hidden=true
    })
    current.querySelector('button').onclick=()=>pick(null)
    map.addSource('pilgrimage',{type:'geojson',data:data(all),generateId:true,
      cluster:true,clusterRadius:55,clusterMaxZoom:12})
    const cluster={source:'pilgrimage',filter:['has','point_count']}
    map.addLayer({...cluster,id:'clusters',type:'circle',paint:{
      'circle-color':['step',['get','point_count'],'#547594',30,'#385478',300,'#d52d64'],
      'circle-radius':['step',['get','point_count'],12,30,15,300,19,1500,23],
      'circle-opacity':.93,'circle-stroke-width':2,'circle-stroke-color':'white'}})
    map.addLayer({...cluster,id:'totals',type:'symbol',layout:{
      'text-field':['to-string',['get','point_count']],'text-font':['Arial Bold','sans-serif'],
      'text-size':12,'text-allow-overlap':true},paint:{'text-color':'white'}})
    map.on('mouseenter','clusters',()=>map.getCanvas().style.cursor='pointer')
    map.on('mouseleave','clusters',()=>map.getCanvas().style.cursor='')
  }
  async function expand(feature){
    popup.remove()
    const z=await source().getClusterExpansionZoom(feature.properties.cluster_id)
    map.easeTo({center:feature.geometry.coordinates,zoom:Math.max(z,map.getZoom()+1),duration:650})
  }
  function status(footer){
    const total=selected?selected.features.length:all.length
    footer.textContent=(selected?'当前作品':works.length+' 部作品')+'　·　'+total.toLocaleString('zh-CN')+' 个地标　·　Z'+map.getZoom().toFixed(1)
  }
  return {camera,init,expand,status}
})()
