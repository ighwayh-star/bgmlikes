function makeAtlasStyle(national, archive){
const zoom = (...stops) => ['interpolate',['linear'],['zoom'],...stops]
const kind = ['get','kind']
const nameLabel = ['coalesce',['get','name:ja'],['get','name'],['get','name:en']]
const category = ['match',kind,
  ['cafe','restaurant','fast_food','bar','pub','bakery'],'food',
  ['convenience','supermarket','department_store','mall','clothes','books','electronics'],'shop',
  ['station','subway_entrance'],'train',
  ['park','garden'],'park','other']
const colors = {express:'#498859',route:'#4279bc',bus:'#428bb6',food:'#cb6e32',shop:'#398fcc',train:'#476783',park:'#339461',other:'#697e97'}
const ink = ['match',category,...Object.entries(colors).flat(),'#697e97']
const layers = [{id:'paper',type:'background',paint:{'background-color':'#eeeae6'}}]
function add(id,source,type,paint,filter,layout,minzoom=0){
  layers.push({id,type,source:'osm','source-layer':source,paint,...(filter && {filter}),...(layout && {layout}),minzoom})
}
function label(id,source,color,size,filter,minzoom,extra={}){
  add(id,source,'symbol',{'text-color':color,'text-halo-color':'#fff','text-halo-width':1.6},
    ['all',['has','name'],filter],{'text-font':['Microsoft YaHei','sans-serif'],'text-field':nameLabel,
    'text-size':size,'text-max-width':9,...extra},minzoom)
}
const detail = ['get','kind_detail']
const rank = ['coalesce',['get','min_zoom'],18]
const priority = ['coalesce',['get','sort_key'],rank]
const names = ['coalesce',['get','name:zh-Hans'],['get','name:zh'],nameLabel]
const oneOf = (key,...values)=>['in',key,['literal',values]]
const range = max=>{layers.at(-1).maxzoom=max}
const ranked = (padding)=>({'symbol-sort-key':priority,'text-padding':padding})

if(national){
  layers[0].paint['background-color']='#9ddcf0'
  add('land','earth','fill',{'fill-color':'#f4f3f2'},['==',['geometry-type'],'Polygon'])
  add('forest','landcover','fill',{'fill-color':'#c9eacb','fill-opacity':zoom(5,.15,9,.32,12,.75)},['==',kind,'forest'])
}
add('green','landuse','fill',{'fill-color':['match',kind,
  ['park','garden','grass','recreation_ground','pitch'],'#bdeed0',
  ['forest','wood'],'#cee9c4','hospital','#f5e1e4',['school','university'],'#eae7e2',
  ['retail','commercial'],'#faf1dc','industrial','#ebe9e8','transparent']})
add('water','water','fill',{'fill-color':'#9ddcf0'},['==',['geometry-type'],'Polygon'])
add('buildings','buildings','fill',{'fill-color':'#e8e5e1','fill-outline-color':'#dbd8d4','fill-opacity':zoom(14,0,16,.95)})
if(national){
  add('borders','boundaries','line',{'line-color':'#9298a6','line-width':.9,'line-dasharray':[3,2],
    'line-opacity':zoom(6,.7,13,.45,16,0)})
}

// Keep the residential mesh faint at city scale. Tertiary roads are not highways.
function road(id,filter,min,stops,color,edge){
  const paint={'line-opacity':['case',['==',['get','is_tunnel'],true],.44,1]}
  const layout={'line-cap':'round','line-join':'round'}
  const widths=zoom(...stops)
  if(edge)add(id+'-edge','roads','line',{...paint,'line-color':edge,
    'line-width':zoom(...stops.map((v,i)=>i%2&&v>0?v+Math.min(2,v*.46):v))},filter,layout,min)
  add(id,'roads','line',{...paint,'line-color':color,'line-width':widths},filter,layout,min)
}
const localRoad = oneOf(kind,'minor_road','other')
const trunk = oneOf(detail,'trunk','primary','trunk_link','primary_link')
road('footway',['==',kind,'path'],15,[15,.5,17,1.6,20,7],'#fff')
road('local',localRoad,11,[11,.22,12,.65,14,1.45,16,3,18,10,20,32],
  zoom(13,'#d9e1e9',17,'#c8d1da',20,'#c3ccd4'))
road('secondary',['all',['==',kind,'major_road'],['!',trunk]],9,
  [9,.25,11,.75,13,1.8,16,5,18,15,20,48],'#c4cfdd')
road('primary',['all',['==',kind,'major_road'],trunk],6,
  [6,.35,9,.85,12,2.6,15,5,18,17,20,62],zoom(8,'#91a4ba',14,'#91abc6',18,'#becad7'),'#fafafa')
road('motorway',['==',kind,'highway'],4,
  [4,.4,8,1.2,12,3.6,16,8,19,24,20,50],'#839fbe','#f9fbfd')
road('rail',['==',kind,'rail'],8,[8,.4,12,.85,15,1.4,18,2.2,20,4],'#92969d')
add('tracks','roads','line',{'line-color':'#f7f8f9','line-width':zoom(14,.4,18,1,20,2),
  'line-dasharray':[4,4]},['==',kind,'rail'],{},14)

// MapLibre places later symbol layers first. Reserve space for stations and cities.
label('numbers','buildings','#898681',11,['has','name'],18,ranked(6))
add('bus-stops','pois','symbol',{},['==',kind,'bus_stop'],{
  'icon-image':'bus','icon-size':.82,'icon-padding':5
},18)
const placeOfInterest = oneOf(kind,'park','garden','museum','zoo','university','hospital','stadium','attraction')
const transit = oneOf(kind,'station','stop','platform','bus_stop')
const poiLayout = {'icon-image':category,'icon-size':.85,'text-variable-anchor':['left','right','top','bottom'],
  'text-radial-offset':1,'text-max-width':8,'symbol-sort-key':rank,'text-padding':5}
const storeFilter = detailed=>['all',['!',transit],['!',placeOfInterest],
  ['!',oneOf(kind,'traffic_signals','administrative','postal_code','crossing','tree','railway')],
  ['>=',['zoom'],detailed?['-',rank,1]:rank]]
label('stores','pois',ink,zoom(14,11,18,13),storeFilter(false),15,poiLayout)
label('landmarks','pois',ink,zoom(12,11,17,13),['all',placeOfInterest,['>=',['zoom'],rank]],12,
  {...poiLayout,'text-padding':10})

const lineText={'symbol-placement':'line','text-max-angle':22,'symbol-spacing':420,'text-padding':8}
label('street','roads','#697688',11,localRoad,16,lineText)
label('avenue','roads','#53667c',12,oneOf(kind,'highway','major_road'),14,lineText)
label('line-name','roads','#616875',11,['==',kind,'rail'],12,{...lineText,'symbol-spacing':550})
range(17)
add('route-number','roads','symbol',{'text-color':'#fff'},
  ['all',oneOf(kind,'major_road','highway'),['has','ref'],
    ['any',['>=',['zoom'],12],oneOf(detail,'motorway','trunk')],['<=',['length',['to-string',['get','ref']]],4]],
  {'symbol-placement':'line','symbol-spacing':530,'text-field':['to-string',['get','ref']],
   'text-size':10,'text-font':['Arial Bold','sans-serif'],'text-padding':zoom(10,32,13,20,16,13),
   'text-rotation-alignment':'viewport','icon-rotation-alignment':'viewport',
   'icon-image':['case',['==',kind,'highway'],'express','route'],'icon-text-fit':'width',
   'icon-text-fit-padding':[0,5,0,5]},10)
range(17)

// In Japan suburb is typically a ward, neighbourhood often a numbered chome.
label('neighbourhood','places','#7a8391',zoom(15,11,17,13),
  ['all',['==',kind,'neighbourhood'],['!=',detail,'suburb']],15,ranked(20))
range(18)
label('quarter','places','#707c8d',12,['==',kind,'macrohood'],13,ranked(27))
range(16)
label('district','places','#536070',zoom(11,13,14,15),['==',detail,'suburb'],11,
  {...ranked(22),'text-field':names})
range(15)
label('station','pois','#435f7a',zoom(11,11,16,13),
  ['all',['==',kind,'station'],['>=',['zoom'],rank]],11,
  {'symbol-sort-key':rank,'icon-image':'train','icon-size':.78,'text-padding':7,
   'text-variable-anchor':['left','right','top','bottom'],'text-radial-offset':1})
label('cities','places','#344156',zoom(4,13,10,18,13,21),
  ['all',['==',kind,'locality'],
    ['any',['>=',['zoom'],rank],['all',['<=',['zoom'],5],['<=',rank,6]]]],3,
  {...ranked(zoom(5,28,9,32,12,22)),'text-field':names})
range(13)
if(national){
  label('countries','places','#29384a',zoom(3,16,6,20),['==',kind,'country'],3,
    {'text-field':names,'text-padding':16,'text-font':['Microsoft YaHei Bold','sans-serif']})
  range(7)
}
const style = {version:8,sources:{osm:{type:'vector',url:'pmtiles://'+new URL(archive,location.href)}},layers}


const icons={
  bus:'M5 6Q5 4 7 4H13Q15 4 15 6V14H5Z M5 10H15 M7 12H8 M12 12H13 M7 14V16 M13 14V16 M3 7V10 M17 7V10',
  train:'M6 4h8v10H6z M6 10h8 M8 14l-2 2 M12 14l2 2',
  food:'M5 4v5h4V4 M7 4v12 M14 16V4Q11 6 12 10H14',
  shop:'M5 8h10l1 7H4z M8 8V6a2 2 0 0 1 4 0v2',
  park:'M10 4l-5 8h10z M10 12v4'
}
function icon(map,key){
  const ctx=document.createElement('canvas').getContext('2d')
  ctx.canvas.width=ctx.canvas.height=40
  ctx.scale(2,2)
  ctx.fillStyle=colors[key]
  ctx.strokeStyle='white'
  ctx.lineWidth=1.5
  if(key==='express'||key==='route')ctx.roundRect(1,2,18,16,4)
  else ctx.arc(10,10,key==='other'?3.5:9,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  if(icons[key])ctx.stroke(new Path2D(icons[key]))
  map.addImage(key,ctx.getImageData(0,0,40,40),{pixelRatio:2})
}
return {style, zoom, storeFilter, missing: e=>{if(Object.hasOwn(colors,e.id))icon(e.target,e.id)}}
}
