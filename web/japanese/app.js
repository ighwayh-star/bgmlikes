'use strict';
const $=s=>document.querySelector(s);
const content=$('#content'), dialog=$('#study-dialog');
let state=null, csrf='', cards=[], currentCard=null, timerTask=null, seconds=0;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link=(url,label)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
function toast(text){$('#notice').textContent=text;$('#notice').hidden=false;setTimeout(()=>$('#notice').hidden=true,5000);}
async function api(path, options={}){
  const response=await fetch('/api/japanese/'+path,{cache:'no-store',...options,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,...options.headers}});
  const body=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(typeof body.detail==='string'?body.detail:response.status===422?'输入内容不符合要求，请检查长度和必填项':'请求失败，请稍后重试');error.status=response.status;throw error;}return body;
}
const post=(path,body)=>api(path,{method:'POST',body:JSON.stringify(body)});
function header(title,description){return `<div class="page-head"><div><h1>${title}</h1><p class="muted">${description}</p></div></div>`;}
async function bootstrap(){
  try{
    state=await api('bootstrap');csrf=state.csrf;
    $('#account').innerHTML=`<span>${esc(state.user.username)}</span><button id="logout" class="subtle">退出</button>`;
    $('#logout').onclick=async()=>{await api('push/subscription',{method:'DELETE'}).catch(()=>{});await fetch('/auth/logout',{method:'POST'});location.reload();};
    render();
  }catch(error){
    content.innerHTML=`<div class="empty"><h1>每天半小时，接近原版。</h1><p>教材、词汇复习和ACGN 专项练习安排在一起。使用本站现有 Bangumi 账号登录，学习记录会随账号保存。</p><p class="error">${esc(error.message)}</p><a class="button primary" href="/auth/login?next=/japanese/">使用 Bangumi 账号登录</a></div>`;
  }
}
function navigate(path){history.pushState({},'',path);render();}
document.querySelectorAll('.study-nav a').forEach(a=>a.onclick=e=>{if(!state)return;e.preventDefault();navigate(a.pathname);});
window.addEventListener('popstate',()=>state&&render());
function render(){
  const page=location.pathname.replace(/\/$/,'').split('/').pop();
  document.querySelectorAll('.study-nav a').forEach(a=>a.classList.toggle('active',a.pathname===location.pathname));
  if(page==='course')course();else if(page==='review')reviewPage();else if(page==='library')library();else if(page==='settings')settings();else if(page==='stats')stats();else today();
}
function today(){
  const plan=state.plan, done=plan.tasks.filter(t=>t.completed).length;
  const next=plan.tasks.find(t=>!t.completed);
  content.innerHTML=header('今日学习',`${esc(plan.day)} · ${esc(plan.timezone)} · 为自己留 ${plan.minutes} 分钟`)+
    `<div class="hero"><small>いろどり 初中級 · 你的学习路线</small><div class="jp" lang="ja">${esc(plan.tasks.find(t=>t.kind==='lesson').unit.example)}</div><p>${next?'从一个小任务开始，把今天学到的表达用起来。':'今天的任务已完成。明天继续，不必提前堆积任务。'}</p><div class="progress"><span style="width:${done/3*100}%"></span></div><small>已完成 ${done} / 3 项任务</small><div class="actions">${next?`<button class="primary" id="continue">${done?'继续学习':'开始今日学习'}</button>`:'<span class="pill">今日完成 ✓</span>'}<a href="/japanese/course" id="course-link">查看教材路线</a></div></div>`+
    `<div class="task-list">${plan.tasks.map((t,i)=>`<article class="task ${t.completed?'done':''}"><div class="task-mark">${t.completed?'✓':i+1}</div><div><h3>${esc(t.title)}</h3><p class="muted">${t.minutes} 分钟 · ${t.kind==='lesson'?'教材与原创练习':t.kind==='review'?'按记忆情况安排下次复习':'官方日语活动入口'}</p></div><button data-task="${t.id}">${t.completed?'回顾':'开始'}</button></article>`).join('')}</div>`+
    `<div class="mini-stats"><span><b>${state.stats.days}</b>学习天数</span><span><b>${state.stats.units}</b>教材任务完成</span><span><b>${state.stats.reviews}</b>次复习</span></div><p class="credit">${esc(state.catalog.credit)} 每日预计时间是预算，可以按掌握情况提前完成。</p>`;
  $('#continue')?.addEventListener('click',()=>openTask(next));
  $('#course-link').onclick=e=>{e.preventDefault();navigate('/japanese/course');};
  content.querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>openTask(plan.tasks.find(t=>t.id===b.dataset.task)));
}
function course(){
  const current=state.plan.tasks.find(t=>t.kind==='lesson').unit;
  const completed=new Set(state.stats.completed_unit_ids||[]);
  const lessons=state.catalog.lessons.length?state.catalog.lessons:[{number:1,title:'第1课'},{number:2,title:'第2课'}];
  content.innerHTML=header('教材课程',`${state.catalog.units.length} 个活动指引，按你的兴趣选择。后续任务按官方活动编号定位，学习时间是预算。`)+
    `<p>${link(state.catalog.source,'官网教材与音频')}　${link(state.catalog.policy,'教材使用说明')}</p>`+
    lessons.map(lesson=>{const units=state.catalog.units.filter(u=>u.lesson===lesson.number);return `<details class="panel" ${current.lesson===lesson.number?'open':''}><summary><b>第${lesson.number}课　${esc(lesson.title)}</b><small>　${units.filter(u=>completed.has(u.id)).length}/${units.length} 已学</small></summary>${units.map(u=>`<div class="lesson-row"><div><small>${u.guide_only?`官方活动 ${u.activity_number} · ${esc(u.level)}`:'精读与原创练习'}${completed.has(u.id)?' · 已学':''}</small><h3>${esc(u.title)}</h3></div><div class="actions"><button data-unit="${esc(u.id)}">预览</button><button data-select-unit="${esc(u.id)}">用于今日学习</button></div></div>`).join('')}</details>`;}).join('')+
    `<p class="credit">${esc(state.catalog.credit)} 扩展活动的目标来自官方目录，中文任务指引为本站编写；课内练习与参考答案请按教材使用。</p>`;
  content.querySelectorAll('[data-unit]').forEach(b=>b.onclick=()=>showLesson(state.catalog.units.find(u=>u.id===b.dataset.unit),null));
  content.querySelectorAll('[data-select-unit]').forEach(b=>b.onclick=async()=>{try{state.plan=await post('plans/today/lesson',{unit_id:b.dataset.selectUnit});navigate('/japanese/');openTask(state.plan.tasks.find(t=>t.kind==='lesson'));}catch(error){toast(error.message);}});
}
function startTimer(id){timerTask=id;seconds=Number(sessionStorage.getItem(timerKey())||0);}
function timerKey(){return `japanese-time:${state.user.user_id}:${state.plan.day}:${timerTask}`;}
setInterval(()=>{if(timerTask&&!document.hidden&&dialog.open){seconds++;sessionStorage.setItem(timerKey(),seconds);const el=$('#timer');if(el)el.textContent=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;}},1000);
$('#close-dialog').onclick=()=>{dialog.close();timerTask=null;};
dialog.addEventListener('close',()=>{timerTask=null;const area=$('#content #mistakes-area');if(area)loadMistakes(area);});
async function complete(task){
  const button=$('#complete-task');if(button)button.disabled=true;
  try{await post('tasks/complete',{day:state.plan.day,task_id:task.id,seconds:Math.min(seconds,7200)});state.plan=await api('plans/today');state.stats=await api('stats');dialog.close();timerTask=null;render();toast('学习进度已保存');}
  catch(error){toast(error.message);if(button)button.disabled=false;}
}
function footer(task){return task?`<div class="actions"><button class="primary" id="complete-task">${task.completed?'返回今日学习':'完成这项任务'}</button><span class="timer" id="timer">0:00</span></div>`:'';}
function bindFooter(task){if(task){startTimer(task.id);$('#complete-task').onclick=()=>complete(task);}}
function openTask(task){if(task.kind==='lesson')showLesson(task.unit,task);else if(task.kind==='review')showReview(task);else if(task.material_id)showReader(task.material_id,task);else showReading(task);}
function showLesson(unit,task){
  const localPdf=state.catalog.assets[`lesson${unit.lesson}`];
  const pdfUrl=localPdf?`/api/japanese/media/lesson${unit.lesson}#page=${unit.page}`:`https://www.irodori.jpf.go.jp/assets/data/pre-intermediate/pdf/ZZ_L${String(unit.lesson).padStart(2,'0')}.pdf#page=${unit.page}`;
  const wholeChapter=unit.guide_only||unit.lesson!==1;
  const tracks=wholeChapter?Object.keys(state.catalog.assets).filter(key=>key.startsWith(`L${unit.lesson}-`)).sort():unit.tracks.map(n=>`L${unit.lesson}-${String(n).padStart(2,'0')}`).filter(key=>state.catalog.assets[key]);
  const expression=unit.grammar?`<div class="grammar"><h3>表达提示</h3><p>${esc(unit.grammar)}</p><p class="example" lang="ja">${esc(unit.example)}</p><details><summary>查看中文解释</summary><p>${esc(unit.translation)}</p></details><small>例句与题目为本站原创辅助练习。</small></div>`:`<div class="grammar"><h3>官方学习目标 · ${esc(unit.level)}</h3><p lang="ja">${esc(unit.source_goal)}</p><small>按活动编号在本课 PDF 内定位。此处为活动指引，教材正文保留在原 PDF 中。</small></div>`;
  const quiz=unit.question?`<div class="quiz"><h3>${esc(unit.question)}</h3>${unit.options.map((o,i)=>`<button data-choice="${i}">${esc(o)}</button>`).join('')}<div id="quiz-answer" class="answer"></div></div>`:'';
  $('#study-content').innerHTML=`<small>第${unit.lesson}课 · ${unit.guide_only?`活动 ${unit.activity_number}`:`第${unit.page}页起`}</small><h2>${esc(unit.title)}</h2><ol class="steps">${unit.steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol><div class="actions"><button id="show-pdf">${localPdf?'在页面中打开教材':'打开官方教材'}</button>${link(`https://www.irodori.jpf.go.jp/pre-intermediate/audio/lesson${String(unit.lesson).padStart(2,'0')}.html`,'官方音频播放器')}</div><div id="pdf"></div>${tracks.length?`<details><summary>${wholeChapter?'本课音频，按教材编号选择':'本任务的配套音频'}（${tracks.length}段）</summary><div class="audio-list">${tracks.map(key=>`<div><label>${esc(key.replace('L',''))}</label><audio controls preload="none" src="/api/japanese/media/${esc(key)}"></audio></div>`).join('')}</div></details>`:''}${expression}${quiz}<p class="credit">${esc(state.catalog.credit)}</p>${footer(task)}`;
  $('#show-pdf').onclick=()=>{if(localPdf)$('#pdf').innerHTML=`<iframe class="pdf-frame" title="官方教材" src="${pdfUrl}"></iframe>`;else window.open(pdfUrl,'_blank','noopener');};
  let pendingAttempt=null;
  $('#study-content').querySelectorAll('[data-choice]').forEach(b=>b.onclick=async()=>{
    const choice=Number(b.dataset.choice),buttons=$('#study-content').querySelectorAll('[data-choice]');
    if(!pendingAttempt||pendingAttempt.choice!==choice)pendingAttempt={choice,request_id:crypto.randomUUID()};
    buttons.forEach(button=>button.disabled=true);
    try{const result=await post(`exercises/${unit.id}`,pendingAttempt);$('#quiz-answer').textContent=(result.correct?'回答正确，记录已保存。':'已加入错题，再留意句子里的表达。')+result.explanation;pendingAttempt=null;state.stats=await api('stats');}
    catch(error){toast(error.message);}finally{buttons.forEach(button=>button.disabled=false);}
  });
  dialog.showModal();bindFooter(task);
}
function showReading(task){
  $('#study-content').innerHTML=`<h2>${esc(task.title)}</h2><p>${esc(task.instructions)}</p><p>${link(task.url,'前往官方活动页面')}</p><label for="note">摘记一个表达或阅读感想（可选）</label><textarea id="note" rows="5" placeholder="记录出处和你想复习的表达"></textarea><div class="actions"><button id="save-note">保存到我的材料</button></div><p class="muted">外部活动在新标签页打开。返回后可完成任务；后台停留不计入本站学习时长。</p>${footer(task)}`;
  $('#save-note').onclick=async()=>{const text=$('#note').value.trim();if(!text)return toast('先填写想保存的内容');try{await post('materials',{title:`${task.title} · ${state.plan.day}`,text,kind:'note'});toast('摘记已保存');}catch(error){toast(error.message);}};
  dialog.showModal();bindFooter(task);
}
async function showReader(materialId,task=null){
  try{
    const data=await api(`materials/${materialId}`);
    $('#study-content').innerHTML=`<small>我的私人材料</small><h2>${esc(data.material.title)}</h2><p class="muted">逐段阅读，标记读到的位置。选择原文中的表达后，可以收藏到复习卡。</p><div class="actions"><button id="save-selection">收藏选中的表达</button><span id="reading-position">已读 ${data.position}/${data.paragraphs.length} 段</span></div><form id="reader-card-form" class="panel" hidden><h3>加入词汇复习</h3><label for="reader-front">选中的表达</label><input id="reader-front" maxlength="100" required><div class="form-grid"><div><label for="reader-reading">读音（可选）</label><input id="reader-reading" maxlength="100"></div><div><label for="reader-meaning">中文意思</label><input id="reader-meaning" maxlength="300" required></div></div><label for="reader-example">原句（可编辑）</label><textarea id="reader-example" rows="3" maxlength="500"></textarea><button class="primary" style="margin-top:15px">保存复习卡</button></form><div class="reader-text">${data.paragraphs.map((paragraph,i)=>`<section class="reader-paragraph ${i===data.position?'current':''}" id="reader-p-${i}"><p class="material-text" lang="ja">${esc(paragraph)}</p><button data-position="${i+1}">标记第${i+1}段读完</button></section>`).join('')}</div>${footer(task)}`;
    $('#study-content').querySelectorAll('[data-position]').forEach(button=>button.onclick=async()=>{try{const result=await post(`materials/${materialId}/progress`,{position:Number(button.dataset.position)});$('#reading-position').textContent=`已读 ${result.position}/${result.paragraphs.length} 段${result.finished?' · 本篇读完':''}`;$('#study-content').querySelectorAll('.reader-paragraph').forEach((p,i)=>p.classList.toggle('current',i===result.position));toast('阅读位置已保存');}catch(error){toast(error.message);}});
    let capturedSelection=null;
    const readSelection=()=>{const selection=window.getSelection(),text=selection?.toString().trim()||'';const anchor=selection?.anchorNode?.parentElement?.closest('.reader-paragraph');return text&&anchor&&dialog.contains(anchor)?{text,example:anchor.querySelector('.material-text')?.textContent||''}:null;};
    $('#save-selection').onpointerdown=()=>{capturedSelection=readSelection();};
    $('#save-selection').onclick=()=>{
      const selected=capturedSelection||readSelection();capturedSelection=null;
      if(!selected||selected.text.length>100)return toast('请先选中原文中最多100个字的表达');
      $('#reader-card-form').hidden=false;$('#reader-front').value=selected.text;$('#reader-example').value=selected.example.slice(0,500);$('#reader-card-form').scrollIntoView({block:'nearest'});$('#reader-meaning').focus();
    };
    $('#reader-card-form').onsubmit=async event=>{event.preventDefault();try{await post('cards',{front:$('#reader-front').value,reading:$('#reader-reading').value,meaning:$('#reader-meaning').value,example:$('#reader-example').value});$('#reader-card-form').hidden=true;toast('表达已加入复习');}catch(error){toast(error.message);}};
    dialog.showModal();bindFooter(task);
    if(data.position>0&&!data.finished)$('#reader-p-'+data.position)?.scrollIntoView({block:'center'});
  }catch(error){toast(error.message);}
}
async function reviewPage(){
  content.innerHTML=header('词汇与错题复习','先回忆意思，再查看答案。根据真实掌握情况选择评级。')+'<div id="review-area" class="panel">正在读取复习卡…</div><div id="mistakes-area"></div>';
  try{cards=(await api('reviews')).cards;paintCard($('#review-area'));}catch(error){toast(error.message);}
  loadMistakes($('#mistakes-area'));
}
async function showReview(task){
  $('#study-content').innerHTML='<h2>词汇与错题复习</h2><div id="review-area" class="panel">正在读取…</div><div id="mistakes-area"></div>'+footer(task);dialog.showModal();bindFooter(task);
  try{cards=(await api('reviews')).cards;paintCard(dialog.querySelector('#review-area'));}catch(error){toast(error.message);}
  loadMistakes(dialog.querySelector('#mistakes-area'));
}
async function loadMistakes(area){
  try{const entries=(await api('mistakes')).mistakes;area.innerHTML=`<div class="panel"><h2>待巩固的小测</h2>${entries.length?entries.map(m=>`<div class="lesson-row"><div><h3>${esc(m.question)}</h3><p class="muted">上次选择：${esc(m.options[m.choice])}</p><details><summary>查看解析</summary><p>${esc(m.explanation)}</p></details></div><button data-retry="${esc(m.unit_id)}">再练一次</button></div>`).join(''):'<p class="muted">暂无待巩固错题。答错的小测会保留在这里，答对后移出。</p>'}</div>`;area.querySelectorAll('[data-retry]').forEach(button=>button.onclick=()=>{const unit=state.catalog.units.find(u=>u.id===button.dataset.retry);if(unit){dialog.close();showLesson(unit,null);}});}catch(error){area.textContent=error.message;}
}
function paintCard(area){
  currentCard=cards.shift();
  if(!currentCard){area.innerHTML='<div class="flashcard"><h2>这一组复习完成了</h2><p class="muted">暂无更多到期卡片，之后会按记忆情况安排。</p></div>';return;}
  const card=currentCard;
  area.innerHTML=`<small>本组剩余 ${cards.length+1} 张</small><div class="flashcard"><div class="word" lang="ja">${esc(card.front)}</div><button id="reveal">查看答案</button><div id="card-answer" hidden><div class="reading">${esc(card.reading)}</div><div class="meaning">${esc(card.meaning)}</div><div class="example" lang="ja">${esc(card.example)}</div><small>${esc(card.source)}</small><div class="rating">${['忘记','困难','记住','熟练'].map((t,i)=>`<button data-rating="${i+1}">${t}</button>`).join('')}</div></div></div>`;
  area.querySelector('#reveal').onclick=()=>{area.querySelector('#card-answer').hidden=false;area.querySelector('#reveal').hidden=true;};
  const requestId=crypto.randomUUID();
  area.querySelectorAll('[data-rating]').forEach(b=>b.onclick=async()=>{area.querySelectorAll('[data-rating]').forEach(x=>x.disabled=true);try{await post(`reviews/${card.id}`,{rating:Number(b.dataset.rating),request_id:requestId});paintCard(area);}catch(error){toast(error.message);area.querySelectorAll('[data-rating]').forEach(x=>x.disabled=false);}});
}
async function library(){
  content.innerHTML=header('我的材料','保存想读的原文、学习摘记或日文字幕。所有内容只属于当前账号。')+
    `<div class="panel"><h2>添加阅读材料</h2><form id="material-form"><label for="material-title">标题或作品出处</label><input id="material-title" required maxlength="150" placeholder="例如：某游戏的一段对话"><label for="material-text">日文原文或学习摘记</label><textarea id="material-text" required rows="5" maxlength="50000"></textarea><label for="material-file">也可以导入 TXT / SRT / VTT（UTF-8，最大5 MB）</label><input id="material-file" class="file-input" type="file" accept=".txt,.srt,.vtt"><div class="actions" style="margin-top:20px"><button class="primary">保存材料</button></div></form></div><div id="materials"></div><div class="panel"><h2>收藏一个复习词条</h2><form id="word-form"><div class="form-grid"><div><label for="front">词语</label><input id="front" required maxlength="100"></div><div><label for="reading">读音</label><input id="reading" maxlength="100"></div></div><label for="meaning">中文意思</label><input id="meaning" required maxlength="300"><label for="example">原句或例句</label><input id="example" maxlength="500"><button style="margin-top:18px">加入复习</button></form></div>`;
  $('#material-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(file.size>5*1024*1024){toast('文件超过5 MB，请先裁剪');return;}try{const bytes=await file.arrayBuffer();const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(text.length>50000){toast('正文最多5万字，请先裁剪需要学习的片段');return;}$('#material-text').value=text;if(!$('#material-title').value)$('#material-title').value=file.name;}catch{toast('文件不是 UTF-8，请先转换编码');}};
  $('#material-form').onsubmit=async e=>{e.preventDefault();try{await post('materials',{title:$('#material-title').value,text:$('#material-text').value});toast('材料已保存');library();}catch(error){toast(error.message);}};
  $('#word-form').onsubmit=async e=>{e.preventDefault();try{await post('cards',{front:$('#front').value,reading:$('#reading').value,meaning:$('#meaning').value,example:$('#example').value});e.target.reset();toast('已加入复习');}catch(error){toast(error.message);}};
  try{const entries=(await api('materials')).materials;$('#materials').innerHTML=entries.length?entries.map(m=>`<details class="panel"><summary>${esc(m.title)} <small>${m.kind==='note'?'学习摘记':'阅读材料'}</small></summary><div class="material-text" lang="ja">${esc(m.text.slice(0,500))}${m.text.length>500?'…':''}</div><div class="actions"><button data-read-material="${m.id}">打开阅读器</button><button data-use-material="${m.id}">用于今日练习</button></div></details>`).join(''):'<p class="muted">还没有自己的材料。教材和官方活动已经可以学习，添加材料是可选的。</p>';$('#materials').querySelectorAll('[data-read-material]').forEach(button=>button.onclick=()=>showReader(Number(button.dataset.readMaterial)));$('#materials').querySelectorAll('[data-use-material]').forEach(button=>button.onclick=async()=>{try{state.plan=await post('plans/today/reading',{material_id:Number(button.dataset.useMaterial)});navigate('/japanese/');openTask(state.plan.tasks.find(t=>t.kind==='reading'));}catch(error){toast(error.message);}});}catch(error){toast(error.message);}
}
function settings(){
  const s=state.settings;
  content.innerHTML=header('提醒与设置','学习时间按你的时区安排。电脑提醒需要浏览器保持运行。')+
    `<div class="panel"><form id="settings-form"><div class="form-grid"><div><label for="minutes">每天学习多少分钟</label><input id="minutes" type="number" min="15" max="60" value="${s.minutes}" required></div><div><label for="timezone">时区</label><select id="timezone">${['Asia/Shanghai','Asia/Tokyo','UTC'].map(z=>`<option ${s.timezone===z?'selected':''}>${z}</option>`).join('')}</select></div></div><label for="reminder-time">每天提醒时间</label><input id="reminder-time" type="time" value="${s.reminder_time}" required><label><input id="reminders" type="checkbox" ${s.reminders?'checked':''}>启用每天一次的学习提醒</label><p class="muted">预算修改从下一份日计划生效。当天已完成时跳过提醒；错过两小时后不补发。</p><button class="primary">保存设置</button></form></div><div class="panel"><h2>此电脑的通知</h2><p id="push-status">${state.push.subscribed?'此设备已订阅提醒。':state.push.configured?'此设备尚未订阅提醒。':'服务器提醒配置尚未完成。学习与进度保存可以正常使用。'}</p><div class="actions"><button id="enable-push">开启电脑提醒</button><button id="test-push">发送测试通知</button><button id="disable-push">关闭此设备提醒</button></div><p class="muted">首次启用会请求浏览器通知权限。学习标签页可以关闭；实际送达还受网络和系统通知设置影响。</p></div><div class="panel"><h2>数据与内容</h2><p>现阶段使用已核对的教材指引和原创例题，不依赖 AI 生成。材料内容保留为纯文本。</p><a class="button" href="/api/japanese/export">导出我的学习数据</a></div>`;
  $('#settings-form').onsubmit=async e=>{e.preventDefault();try{state.settings=await api('settings',{method:'PATCH',body:JSON.stringify({minutes:Number($('#minutes').value),timezone:$('#timezone').value,reminder_time:$('#reminder-time').value,reminders:$('#reminders').checked})});toast('设置已保存');}catch(error){toast(error.message);}};
  $('#enable-push').onclick=enablePush;
  $('#test-push').onclick=async()=>{try{await post('push/test',{});toast('推送服务已接受测试消息，请查看电脑通知');}catch(error){toast(error.message);}};
  $('#disable-push').onclick=async()=>{try{await api('push/subscription',{method:'DELETE'});const r=await navigator.serviceWorker?.getRegistration('/japanese/');const subscription=await r?.pushManager.getSubscription();await subscription?.unsubscribe();state.push.subscribed=false;settings();toast('此设备提醒已关闭');}catch(error){toast(error.message);}};
}
async function enablePush(){
  try{
    if(!state.push.configured)throw new Error('服务器尚未配置提醒，请按部署说明完成配置');
    if(!('serviceWorker' in navigator)||!('PushManager' in window)||!window.isSecureContext)throw new Error('当前浏览器或连接不支持推送，请使用 HTTPS 下的 Chrome 或 Edge');
    if(await Notification.requestPermission()!=='granted')throw new Error('通知权限未允许，可以在浏览器网站设置中修改');
    const registration=await navigator.serviceWorker.register('/japanese/sw.js',{scope:'/japanese/'});
    await navigator.serviceWorker.ready;
    const key=state.push.public_key, padding='='.repeat((4-key.length%4)%4);
    const raw=atob((key+padding).replace(/-/g,'+').replace(/_/g,'/'));
    const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
    await post('push/subscription',subscription.toJSON());state.push.subscribed=true;settings();toast('设备已订阅，请保存每日提醒设置并测试通知');
  }catch(error){toast(error.message);}
}
async function stats(){
  try{const s=await api('stats');state.stats=s;content.innerHTML=header('学习记录','课程完成表示已学习，长期掌握情况仍需通过后续复习观察。')+`<div class="mini-stats"><span><b>${s.days}</b>学习天数</span><span><b>${Math.floor(s.seconds/60)}</b>分钟有效学习</span><span><b>${s.units}</b>教材任务</span><span><b>${s.reviews}</b>次复习</span></div><div class="panel"><h2>理解与阅读</h2><p>已作答 ${s.quiz_attempts} 次，其中答对 ${s.quiz_correct} 次；已读完 ${s.readings_finished} 篇私人材料。</p><small>答题次数包含重做，不等同于独立题目数。阅读位置由你主动标记。</small></div><div class="panel"><h2>最近的学习</h2>${s.history.length?s.history.map(d=>`<div class="history-row"><span>${esc(d.day)}</span><span>${d.tasks}项任务 · ${Math.floor(d.seconds/60)}分钟</span></div>`).join(''):'<p class="muted">完成第一项任务后，这里会留下记录。</p>'}</div><p class="muted">只统计本站学习窗口可见时的时间。外部阅读、后台停留和未完成任务的时间不计入此处。</p>`;}catch(error){toast(error.message);}
}
bootstrap();
