// Selections live only for this view. Work ids are numbers, scene keys are strings.
let batch = null, comparison = null, candidates = [];
const choosingPoints = () => batch?.kind === "points";

function setCandidates(rows) {
  candidates = rows;
  const worksMode = mode === "film";
  const available = worksMode || filter || region || comparison || mode !== "explore";
  $("pickTools").hidden = !available || (!rows.length && !batch);
  if (!available) return;
  if (!batch) {
    $("pickTools").innerHTML = btn("begin", worksMode ? "多选作品" : "多选地点");
    return;
  }
  $("pickTools").innerHTML = btn("cancel","取消") + '<strong id="pickedCount" aria-live="polite"></strong>' +
    btn("all","全选") + btn("invert","反选");
  syncChecks();
}

function beginBatch(initial = []) {
  if (busy) return toast("请等待当前操作完成");
  closePointMenu();
  closeCard();
  const kind = mode === "film" ? "works" : "points";
  batch = {kind, keys:new Set(initial), region, view:{center:map.getCenter(),zoom:map.getZoom()}};
  document.body.dataset.picking = kind;
  map.picked = choosingPoints() ? batch.keys : null;
  const actions = $("pickActions");
  actions.innerHTML = kind === "works"
    ? btn("compare","在地图查看") + (shelfTab === "mine"
        ? btn("show","显示")+btn("hide","隐藏")+btn("remove","移除")
        : btn("include","添加到我的作品"))
    : btn("heart","想去","heart")+btn("check","已到访","check")+btn("route","加行程","route")+
      btn("moreActions","更多");
  actions.hidden = false;
  if (kind === "works") {
    openLibrarySettings(false);
    renderLibrary();
  } else {
    if (region) $("q").placeholder = "搜索其他区域，保留已选地点";
    setCandidates(candidates);
    layoutScenes();
    map.render();
  }
}

function endBatch(restore = true) {
  if (!batch) return;
  const {view,kind,region:originalRegion} = batch;
  batch = null;
  delete document.body.dataset.picking;
  map.picked = null;
  $("pickActions").hidden = true;
  $("pickActions").replaceChildren();
  $("pickTools").hidden = true;
  $("pickDialog").close();
  if (!restore) return;
  if (kind === "works") renderLibrary();
  else if (originalRegion) {
    regionRequest++;
    region = originalRegion;
    $("q").value = "";
    draw();
    panel();
  } else {
    setCandidates(candidates);
    for (const row of $("list").querySelectorAll("[data-pick-key]")) markEntry(row,row.dataset.pickKey);
    updateDots(true);
    layoutScenes();
  }
  if (map.getZoom() !== view.zoom || JSON.stringify(map.getCenter()) !== JSON.stringify(view.center))
    map.flyTo(view);
}

function markEntry(el, key) {
  el.dataset.pickKey = key;
  const checked = batch?.keys.has(key) || false;
  el.classList.toggle("picked",checked);
  if (batch) el.setAttribute("aria-pressed", String(checked));
  else el.removeAttribute("aria-pressed");
}
function groupPicker(heading, points) {
  const box = document.createElement("input");
  box.type = "checkbox";
  box.className = "group-pick";
  box.setAttribute("aria-label","选择整组地点");
  box.pickKeys = points.map(p=>p.key);
  box.onclick = e => {
    e.stopPropagation();
    if (!choosingPoints()) return;
    for (const k of box.pickKeys) setPicked(k,box.checked);
    syncChecks();
  };
  heading.prepend(box);
  if (choosingPoints()) syncGroup(box);
}
function syncGroup(box) {
  let n = 0;
  for (const k of box.pickKeys) if (batch.keys.has(k)) n++;
  box.indeterminate = n>0 && n<box.pickKeys.length;
  box.checked = n===box.pickKeys.length;
}
function syncChecks() {
  if (!batch) return;
  const size = batch.keys.size;
  $("pickedCount").textContent = "已选 "+size+(choosingPoints()?" 个":" 部");
  const allButton = $("pickTools").querySelector('[data-a="all"]');
  allButton.textContent = candidates.length && candidates.every(k=>batch.keys.has(k)) ? "取消全选" : "全选";
  allButton.title = "当前匹配的 "+candidates.length+" 项，包含未加载的结果";
  for (const b of $("pickActions").children) b.disabled = !size || batch.saving;
  for (const el of $("list").querySelectorAll("[data-pick-key]"))
    markEntry(el,choosingPoints()?el.dataset.pickKey:+el.dataset.pickKey);
  if (choosingPoints()) {
    if (batch.only) {
      batch.only = selectedPoints();
      if (!batch.only.length) batch.only = null;
      layoutScenes();
    }
    for (const box of $("list").querySelectorAll(".group-pick")) syncGroup(box);
    for (const [k,m] of previews) m.getElement().classList.toggle("picked",batch.keys.has(k));
    updateDots(true);
  }
}
function setPicked(key, selected) {
  if (selected) batch.keys.add(key);
  else batch.keys.delete(key);
}
function flipPick(key) {
  if (!batch || batch.saving) return;
  setPicked(key,!batch.keys.has(key));
  syncChecks();
}
$("pickTools").onclick = e => {
  const a=e.target.closest("button")?.dataset.a;
  if (!a || batch?.saving) return;
  if (a==="begin") return beginBatch();
  if (a==="cancel") return endBatch();
  const add=!candidates.every(k=>batch.keys.has(k));
  for (const k of candidates) setPicked(k,a==="invert"?!batch.keys.has(k):add);
  syncChecks();
};
$("list").addEventListener("click", e=>{
  if (!batch) return;
  const el=e.target.closest("[data-pick-key]");
  if (!el) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  flipPick(choosingPoints()?el.dataset.pickKey:+el.dataset.pickKey);
},true);

// Temporary comparison never writes the saved visibility preferences.
function comparePicked() {
  const ids=[...batch.keys].filter(id=>workIndex.has(id));
  if (ids.length!==batch.keys.size) return toast("部分作品尚无地标，请先添加并完成匹配");
  const targets=ids.map(id=>workIndex.get(id));
  if (targets.some(w=>w.part)) {
    const selection=batch;
    return withDetails(targets,()=>{ if(batch===selection)comparePicked(); });
  }
  const original = batch.origin || {q:$("q").value, shelfTab, shelfStatus, limit,
    scroll:$("list").scrollTop, view:batch.view};
  switchMode("explore",0,{ids:new Set(ids),original});
  if (innerWidth<=770) fold(true);
  showExtent(subset);
}
function leaveComparison(edit = false) {
  const {ids,original} = comparison;
  switchMode("film");
  shelfTab = original.shelfTab;
  shelfStatus = original.shelfStatus;
  limit = original.limit;
  $("q").value = original.q;
  renderLibrary();
  if (edit) {
    beginBatch(ids);
    batch.origin = original;
  }
  $("list").scrollTop = original.scroll;
  map.flyTo(original.view);
}
function comparisonList() {
  const q=normalizeQuery($("q").value);
  const groups=new Map();
  for (const id of comparison.ids) {
    const work=workIndex.get(id);
    const items = !q || searchLabel(work.search,q) ? work.points :
      work.points.filter(p=>searchLabel(p.search,q));
    if (items.length) groups.set(work,items);
  }
  const keys=[...groups.values()].flatMap(points=>points.map(p=>p.key));
  $("summary").textContent="临时查看 · "+groups.size+" 部作品 · "+keys.length+" 个地标";
  groupedRegionRows(groups,comparison);
  setCandidates(keys);
}
function comparisonBar() {
  return btn("leaveCompare","返回") + '<div class="compare-strip">'+
    [...comparison.ids].map(id=>{
      const w=workIndex.get(id);
      return '<button data-remove-work="'+id+'" title="移除 '+esc(w.title)+'">'+
        (safe(w.cover)?'<img alt="" src="'+safe(w.cover)+'">':"")+
        '<span>'+esc(w.title)+'</span> ×</button>';
    }).join("")+'</div>'+btn("editCompare","＋");
}

async function saveBatchWorks(action) {
  const selected=batch;
  const changes={};
  for (const id of selected.keys) {
    if (action==="include" && included(id)) continue;
    const w=workIndex.get(id);
    if (!w) return toast("未匹配的作品请先单独添加");
    changes[id]={
      action: action==="remove"?"exclude":action==="include"?(auto.has(id)?"auto":"include"):prefs[id]?.action||"auto",
      visible: !["remove","hide"].includes(action), title:w.title
    };
  }
  if (action==="remove" && !confirm("从我的作品移除 "+selected.keys.size+" 部作品？想去、到访和行程将保留。")) return;
  const n=Object.keys(changes).length;
  if (!n) return toast("所选作品都已添加");
  selected.saving=true;
  syncChecks();
  try {
    if (cloud) await requestJSON("preferences/batch",{
      method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({owner:viewer.uid,changes})
    });
    else storeLocal(profileKey,{...prefs,...changes});
    Object.assign(prefs,changes);
    if (batch===selected) endBatch();
    draw();
    toast("已更新 "+n+" 部作品");
  } catch(e) {
    selected.saving=false;
    syncChecks();
    toast(e.message);
  }
}

function applyPoints(target, remove=false, index=plan) {
  const keys=batch.keys;
  const record=target==="route"?state.plans[index]:state;
  const field=target==="route"?"ids":target;
  const before=record[field];
  const after=remove?before.filter(k=>!keys.has(k)):[...new Set([...before,...keys])];
  const count=Math.abs(after.length-before.length);
  if (!count) return toast(remove?"所选地点均未添加":"所选地点均已添加");
  if (remove && !confirm("确认移除 "+count+" 条记录？地点笔记将保留。")) return;
  record[field]=after;
  try {
    if (after.length>80000 || new Blob([JSON.stringify(journalData())]).size>4000000)
      throw Error("超过档案容量，请减少选择");
    save();
  } catch(e) {
    record[field]=before;
    toast(e.message);
    return;
  }
  endBatch();
  if (mode===target) { draw(); list(); }
  toast((remove?"已移除 ":"已添加 ")+count+" 个地点 · "+(target==="route"?record.name:modes[target]));
}
function pickItineraries(point) {
  const dialog=$("tripPicker"), selection=point?null:batch;
  const keys=new Set(point?[point.key]:selection.keys);
  if(!keys.size)return toast("请先选择地点");
  const plans=state.plans.slice();
  const counts=plans.map(p=>p.ids.reduce((n,k)=>n+Number(keys.has(k)),0));
  const title=point?point.label||point.w.title:"已选 "+keys.size+" 个地点";
  dialog.innerHTML=`<form>
    <h2 id="tripPickerTitle">选择行程</h2>
    <p class="trip-subject">${esc(title)}</p>
    <small>${point?"可多选，取消勾选会从对应行程移除该地点":"可多选，已添加的地点会自动跳过"}</small>
    ${plans.length>6?'<input type="search" placeholder="搜索行程" aria-label="搜索行程">':""}
    <div class="trip-options">${plans.map((p,i)=>{
      const full=counts[i]===keys.size;
      return `<label><input type="checkbox" data-index="${i}" ${full?"checked":""} ${full&&!point?"disabled":""}>
        <span><b>${esc(p.name)}</b><small>${p.ids.length} 个地点${full?" · 已添加":counts[i]?" · 已含 "+counts[i]+" 个":""}</small></span>
        ${i===plan?"<em>当前</em>":""}</label>`;
    }).join("")}<small hidden>没有匹配的行程</small></div>
    <button type="button" class="trip-create" aria-expanded="false">＋ 新建行程</button>
    <input type="text" name="newTrip" maxlength="100" placeholder="输入新行程名称" aria-label="新行程名称" hidden>
    <small role="status"></small>
    <footer><button type="button" class="trip-cancel">取消</button><button class="trip-save" disabled>保存</button></footer>
  </form>`;
  const form=dialog.querySelector("form"),name=form.elements.newTrip;
  const boxes=[...form.querySelectorAll("[data-index]")];
  const submit=form.querySelector(".trip-save"),status=form.querySelector("[role=status]");
  const search=form.querySelector("[type=search]");
  if(search)search.oninput=()=>{
    const q=search.value.trim().toLowerCase();
    boxes.forEach((box,i)=>box.parentElement.hidden=!plans[i].name.toLowerCase().includes(q));
    form.querySelector(".trip-options>small").hidden=boxes.some(b=>!b.parentElement.hidden);
  };
  const changes=()=>boxes.filter(b=>b.checked!==b.defaultChecked);
  function refresh(){
    const changed=changes(),added=changed.filter(b=>b.checked).length+Number(!!name.value.trim());
    const removed=changed.filter(b=>!b.checked).length;
    status.textContent=[added?"加入 "+added+" 个行程":"",removed?"移出 "+removed+" 个行程":""].filter(Boolean).join(" · ");
    submit.disabled=!added&&!removed;
    submit.textContent=removed&&!added?"确认移除":"保存";
  }
  form.oninput=refresh;
  form.querySelector(".trip-cancel").onclick=()=>dialog.close();
  form.querySelector(".trip-create").onclick=e=>{
    name.hidden=!name.hidden;
    e.currentTarget.setAttribute("aria-expanded",String(!name.hidden));
    e.currentTarget.textContent=name.hidden?"＋ 新建行程":"取消新建";
    if(name.hidden)name.value="";else name.focus();
    refresh();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    if(submit.disabled)return;
    if(plans.length!==state.plans.length||plans.some((p,i)=>p!==state.plans[i])||(selection&&selection!==batch)){
      dialog.close();return toast("行程已更新，请重新选择");
    }
    const title=name.value.trim();
    if(title && plans.some(p=>p.name===title)){
      status.textContent="已有同名行程，请勾选已有行程或换个名称";name.focus();return;
    }
    const next=plans.slice();
    const changed=changes();
    for(const box of changed){
      const i=+box.dataset.index,p=plans[i];
      const ids=box.checked?[...new Set([...p.ids,...keys])]:p.ids.filter(k=>!keys.has(k));
      const item=next[i]={...p,ids};
      if(!box.checked && item.schedule){
        item.schedule={...item.schedule,days:item.schedule.days.map(day=>({...day,ids:day.ids.filter(k=>!keys.has(k))}))
          .filter(day=>day.ids.length||day.hotel)};
        if(!item.schedule.days.length)delete item.schedule;
      }
    }
    if(title)next.push({name:title,ids:[...keys]});
    if(next.length>500 || next.some(p=>p.ids.length>80000) ||
       new Blob([JSON.stringify({...journalData(),plans:next})]).size>4000000){
      status.textContent="超过档案容量，请减少选择";return;
    }
    const before=state.plans;
    state.plans=next;
    try{save();}catch(err){state.plans=before;status.textContent=err.message;return;}
    dialog.close();
    if(selection)endBatch();
    if(mode==="route" && (title||plans[plan]!==trip())){draw();panel();}
    if(current && point===current)card(point);
    toast(changed.length+Number(!!title)===1?
      (title?"已新建并加入 "+title:(changed[0].checked?"已加入 ":"已移出 ")+plans[changed[0].dataset.index].name):
      status.textContent);
  };
  dialog.showModal();
}
function pickOptions(more) {
  if(!more)return pickItineraries();
  const dialog=$("pickDialog");
  dialog.innerHTML='<h2>'+"已选地点"+'</h2>'+
    btn("locate",batch.only?"恢复全部地点":"仅在地图查看已选地点")+btn("heart","取消想去")+btn("check","取消到访")+
      (mode==="route"?btn("route","从当前行程移除"):"")+
    btn("cancel","取消");
  dialog.onclick=e=>{
    const a=e.target.closest("button")?.dataset.a;
    if (!a) return;
    dialog.close();
    if (a==="cancel") return;
    if (a==="locate") {
      batch.only = batch.only ? null : selectedPoints();
      updateDots(true);
      layoutScenes();
      if (batch.only) showExtent(batch.only);
      else map.flyTo(batch.view);
      return;
    }
    applyPoints(a,true);
  };
  dialog.showModal();
}
$("pickActions").onclick=e=>{
  const a=e.target.closest("button")?.dataset.a;
  if (!a || !batch?.keys.size || batch.saving) return;
  if (a==="compare") return comparePicked();
  if (!choosingPoints()) return saveBatchWorks(a);
  if (a==="route" || a==="moreActions") return pickOptions(a==="moreActions");
  applyPoints(a);
};

function selectedPoints() {
  return [...batch.keys].map(key=>byId.get(key)).filter(Boolean);
}

function searchNextRegion() {
  const q=normalizeQuery($("q").value);
  if (!q) return regionList();
  const areas=regionMatches(q);
  $("summary").textContent="切换区域 · 已选地点将保留";
  $("list").replaceChildren();
  setCandidates([]);
  for (const area of areas.slice(0,limit)) {
    const row=document.createElement("button");
    row.className="row result region-hit";
    row.innerHTML=icon("pin")+"<span><b>"+esc(area.cn)+" · "+area.type+"</b><small>"+esc(area.parent)+"</small></span>";
    row.onclick=()=>openRegion(area);
    $("list").append(row);
  }
  if (!areas.length) $("list").textContent="没有匹配的区域";
  if (areas.length>limit) {
    $("list").insertAdjacentHTML("beforeend",btn("more","加载更多"));
    $("list").lastChild.onclick=()=>{limit+=30;searchNextRegion();};
  }
}
