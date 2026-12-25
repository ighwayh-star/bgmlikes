const app=document.querySelector('#app');
let csrf='', selected=null, searchVersion=0;
const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
const normalized=value=>(value||'').normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g,' ');
async function api(path,options={}){
  const response=await fetch('/api/japanese/'+path,{cache:'no-store',...options,headers:{'X-CSRF-Token':csrf,...options.headers}});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(body.detail||'请求失败，请稍后重试');
  return body;
}

async function streamAnalysis(id){
  const response=await fetch('/api/japanese/lyrics/'+id+'/analysis/stream',{method:'POST',cache:'no-store',headers:{'X-CSRF-Token':csrf}});
  if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.detail||'请求失败，请稍后重试')}
  if(!response.body)throw new Error('浏览器不支持实时接收赏析，请更新浏览器');
  const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';
  while(true){
    const {value,done}=await reader.read();pending+=decoder.decode(value||new Uint8Array(),{stream:!done});
    let boundary;
    while((boundary=pending.indexOf('\n\n'))!==-1){
      const event=pending.slice(0,boundary);pending=pending.slice(boundary+2);
      for(const line of event.split('\n'))if(line.startsWith('data: ')){const payload=JSON.parse(line.slice(6));if(payload.error)throw new Error(payload.error);if(payload.result)return payload.result}
    }
    if(done)throw new Error('连接提前结束，请稍后重试');
  }
}
async function start(){
  const params=new URLSearchParams(location.search), query=params.get('q');
  if(query){sessionStorage.setItem('lyrics-search-hint',JSON.stringify({q:query.slice(0,100),artist:(params.get('artist')||'').slice(0,100),auto:params.get('auto')==='1'}));history.replaceState(null,'',location.pathname)}
  try{const state=await api('bootstrap');csrf=state.csrf;render()}
  catch(error){app.replaceChildren(el('p',error.message));const a=el('a','使用 Bangumi 账号登录');a.href='/auth/login?next=/japanese/lyrics';app.append(a)}
}
function render(){
  app.replaceChildren();
  const form=document.createElement('form');form.className='search-row';
  const input=document.createElement('input');input.placeholder='输入歌曲名称';input.maxLength=100;input.required=true;
  const button=el('button','搜索');form.append(input,button);
  const status=el('p',''),results=document.createElement('div'),detail=document.createElement('div');
  results.className='search-results';results.setAttribute('role','region');results.setAttribute('aria-label','歌曲搜索结果');results.tabIndex=0;
  app.append(form,status,results,detail);
  async function search(autoHint){
    const version=++searchVersion;selected=null;results.replaceChildren();detail.replaceChildren();status.textContent='正在搜索…';button.disabled=true;
    try{
      const data=await api('lyrics/search?q='+encodeURIComponent(input.value));if(version!==searchVersion)return;
      status.textContent=data.songs.length?'请选择歌曲':'没有找到歌曲';
      for(const song of data.songs){const item=el('button',`${song.name} · ${song.artist} · ${song.album}`);item.className='song';item.onclick=()=>choose(song,detail,status);results.append(item)}
      if(autoHint && autoHint.artist){
        const matches=data.songs.filter(song=>normalized(song.name)===normalized(autoHint.q) && song.artist.split(/、|\s+\/\s+/).some(artist=>normalized(artist)===normalized(autoHint.artist)));
        if(matches.length){status.textContent='已匹配当前歌曲，正在准备赏析…';await choose(matches[0],detail,status,true)}
        else status.textContent='未能准确匹配当前歌曲，请在结果中选择。';
      }
    }catch(error){if(version===searchVersion)status.textContent=error.message}
    finally{if(version===searchVersion)button.disabled=false}
  }
  form.onsubmit=event=>{event.preventDefault();search(null)};
  const stored=sessionStorage.getItem('lyrics-search-hint');sessionStorage.removeItem('lyrics-search-hint');
  if(stored){let hint;try{hint=JSON.parse(stored)}catch{hint={q:stored}};if(hint.q){input.value=hint.q;if(hint.auto)search(hint)}}
}
async function choose(song,detail,status,auto=false){
  selected=song.id;const id=song.id;detail.replaceChildren();status.textContent='正在获取歌词…';
  try{
    const data=await api('lyrics/'+id);if(selected!==id)return;
    status.textContent=auto?'已按歌名和歌手匹配首个结果；如版本不符，可在上方选择其他版本。':'';const heading=el('div','');heading.className='lyrics-heading';
    const button=el('button','开始赏析');button.className='primary';heading.append(el('h2',song.name+' · '+song.artist),button);
    const originalLyrics=el('pre',data.lyrics);originalLyrics.className='lyrics-original';originalLyrics.setAttribute('role','region');originalLyrics.setAttribute('aria-label','原文歌词');originalLyrics.tabIndex=0;
    const output=el('div','');output.setAttribute('role','status');detail.append(heading,originalLyrics,output);
    button.onclick=async()=>{
      button.disabled=true;output.textContent='正在逐句翻译和讲解；模型繁忙时会自动等待重试，可能需要几分钟，请稍候…';
      try{
        const result=await streamAnalysis(id);if(selected!==id)return;
        output.replaceChildren();output.append(el('h2','逐句翻译与语法讲解'));
        for(const line of result.lines){const card=el('section','');card.className='line-explanation';const original=el('h3',line.original);original.lang='ja';const reading=el('p','读音：'+line.reading);reading.className='line-reading';card.append(original,reading);if(line.reading_incomplete)card.append(el('p','部分读音未能确认，请结合原文核对。'));card.append(el('p','翻译：'+line.translation));if(line.vocabulary)card.append(el('p','重点词汇：'+line.vocabulary));card.append(el('p','语法：'+line.grammar));if(line.literary)card.append(el('p','文学赏析：'+line.literary));output.append(card)}
        output.append(el('h2','全篇赏析'),el('pre',result.summary));
      }catch(error){if(selected===id)output.textContent=error.message}
      finally{button.disabled=false}
    };
    if(auto)await button.onclick();
  }catch(error){if(selected===id)status.textContent=error.message}
}
start();
