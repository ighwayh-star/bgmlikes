const national=!!window.japan
const {style,zoom,missing}=makeAtlasStyle(national,national?'japan.pmtiles':'tokyo.pmtiles')
const stops = {'下北泽':[139.6672,35.6614],'秋叶原':[139.7714,35.6999],'涩谷':[139.7003,35.6597],'新宿':[139.7005,35.691],'池袋':[139.711,35.7303]}
const protocol = new pmtiles.Protocol()
maplibregl.addProtocol('pmtiles',protocol.tile)
const map = new maplibregl.Map({container:'map',style,...(national?japan.camera:{center:stops.下北泽,zoom:16.5,
  maxBounds:[[139.642,35.635],[139.805,35.755]]}),maxZoom:22,attributionControl:false})
map.addControl(new maplibregl.NavigationControl({showCompass:false}),'bottom-right')
map.addControl(new maplibregl.AttributionControl({compact:false,customAttribution:
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a> · <a href="https://anitabi.cn">Anitabi</a> CC BY-NC-SA 4.0'}))
const popup = new maplibregl.Popup({offset:10,maxWidth:'288px'})
if(!national)for(const [name,center] of Object.entries(stops)){
  const button=document.createElement('button')
  button.textContent=name
  button.classList.toggle('active',name==='下北泽')
  button.onclick=()=>{
    popup.remove()
    document.querySelector('nav .active')?.classList.remove('active')
    button.classList.add('active')
    map.flyTo({center,zoom:16.5,duration:1100})
  }
  document.querySelector('nav').append(button)
}
const footer=document.querySelector('footer')
map.on('error',e=>{console.error(e.error);footer.textContent='地图加载失败，请检查本地资源'})
map.on('styleimagemissing',missing)
map.on('load',async()=>{
  if(national){
    try{await japan.init(map,popup,stops)}
    catch(error){console.error(error);footer.textContent='巡礼数据读取失败，请刷新重试';return}
  }
  else
  map.addSource('pilgrimage',{type:'geojson',data:'scenes.json',generateId:true})
  map.addLayer({id:'pins',source:'pilgrimage',type:'circle',filter:['!', ['has','point_count']],paint:{
    'circle-radius':zoom(11,3,15,6,19,10),'circle-color':['get','color'],
    'circle-stroke-color':'#fff','circle-stroke-width':2}})
  for(const [id,layer] of [['shops','stores'],['scenes','pins']]){
    const box=document.getElementById(id)
    box.onchange=()=>{
      const ids=layer==='stores'?['stores','landmarks','bus-stops','numbers']:[layer]
      for(const name of ids)map.setLayoutProperty(name,'visibility',box.checked?'visible':'none')
      if(national && id==='scenes')for(const name of ['clusters','totals']){
        map.setLayoutProperty(name,'visibility',box.checked?'visible':'none')
      }
      popup.remove()
    }
    box.onchange()
  }
  map.on('mouseenter','pins',()=>map.getCanvas().style.cursor='pointer')
  map.on('mouseleave','pins',()=>map.getCanvas().style.cursor='')
  map.on('click',e=>{
    const [feature]=map.queryRenderedFeatures(e.point,{layers:['pins','stores','landmarks','station',...(national?['clusters']:[])]})
    if(!feature)return popup.remove()
    const p=feature.properties
    if(feature.layer.id==='clusters')return japan.expand(feature)
    const card=document.createElement('div')
    if(p.image?.startsWith('/preview/')){
      const img=new Image()
      img.style.backgroundColor=p.color
      const loading=document.createElement('div')
      loading.className='loading'
      loading.textContent='正在加载场景…'
      img.onload=()=>loading.replaceWith(img)
      img.onerror=()=>{loading.textContent='截图暂时无法加载'}
      img.src=p.image
      card.append(loading)
    }
    const caption=document.createElement('article')
    const title=document.createElement('b')
    title.textContent=p['name:ja']||p.name||p.title
    const subtitle=document.createElement('small')
    subtitle.textContent=p.title ? p.title+(p.ep?' · '+p.ep:'') : p['name:en']||p.kind
    caption.append(title,subtitle)
    card.append(caption)
    popup.setLngLat(feature.geometry.coordinates).setDOMContent(card).addTo(map)
  })
  map.on('idle',()=>{
    if(national)return japan.status(footer)
    const count=new Set(map.queryRenderedFeatures({layers:['pins']}).map(f=>f.id)).size
    footer.textContent='东京试验版　·　Z'+map.getZoom().toFixed(1)+'　·　视野内 '+count+' 个巡礼点'
  })
})
