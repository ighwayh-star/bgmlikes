// A journal always belongs to the signed-in viewer, never the searched profile.
let revision = 0, dirty = false, syncing = false, conflict = null, generation = 0;
let syncError = "", subscribed, collectionStamp = -1, editingPoint;
const journalData = () => ({heart:state.heart, check:state.check, plans:state.plans, visits:state.visits});
const localJournal = () => storeLocal(key, {...journalData(), _sync:{revision, dirty, pendingMerge:!!conflict}});
const today = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
function updateMapStatuses() {
  const statuses = new Map();
  const add = (keys, bit) => {
    for (const key of keys) statuses.set(key, (statuses.get(key) || 0) | bit);
  };
  add(state.heart, 1);
  add(state.check, 2);
  for (const itinerary of state.plans) add(itinerary.ids, 4);
  map.statuses = statuses;
  if (ready) {
    updateDots(true);
    layoutScenes();
  }
}
function startJournal() {
  updateMapStatuses();
  state.visits ||= {};
  if (!viewer.uid) return;
  revision = state._sync?.revision || 0;
  dirty = state._sync?.dirty || false;
  if (state._sync?.pendingMerge || (!state._sync && (state.heart.length || state.check.length || state.plans.length > 1 ||
      trip().ids.length || trip().name !== "我的行程" || Object.keys(state.visits).length))) {
    // Pre-sync local records require explicit consent, even for the same account.
    conflict = {legacy:true};
    toast("发现本机记录，请在「我的 → 个人档案」确认合并");
  }
  updateStatus();
  syncJournal();
  addEventListener("online", syncJournal);
  addEventListener("focus", syncJournal);
  setInterval(() => { if (!document.hidden) syncJournal(); }, 30000);
}
function saveJournal() {
  updateRegionStats();
  generation++;
  dirty = !!viewer.uid;
  localJournal();
  updateMapStatuses();
  updateStatus();
  if (dirty) syncJournal();
}
function journalStatus() {
  if (!viewer.uid) return "游客 · 仅保存在本机，登录后可同步";
  const label = syncError || (conflict ? "有待合并记录" : syncing ? "同步中…" : dirty ? "等待同步" : "已同步");
  return (viewer.username || viewer.uid) + " · " + label;
}
function updateStatus() {
  if ($("personalStatus")) $("personalStatus").textContent = journalStatus();
  if ($("journal").open) openJournal();
}
function refreshJournal() {
  updateMapStatuses();
  updateRegionStats();
  if (!trip()) plan = 0;
  if (["heart","check","route"].includes(mode)) { draw(); panel(); }
  if (current) card(current);
}
function applyCollections(remote, imported=false) {
  subscribed = remote.subscribed;
  if (!remote.collections || (busy && !imported) || !cloud || remote.updated < collectionStamp) return;
  sourceName = remote.source || "";
  collectionStamp = remote.updated;
  if (!remote.updated) return;
  auto.clear();
  for (const [kind, entries] of Object.entries(remote.collections)) {
    const ids = entries.map(e => e.subject_id);
    storeLocal(profileKey+":"+kind, ids);
    storeLocal(profileKey+":details:"+kind, Object.fromEntries(entries.map(e=>[e.subject_id,e.state])));
    for (const entry of entries) auto.set(entry.subject_id,{subject_type:+kind,state:entry.state});
  }
  if ((mine || mode === "film") && !filter) draw();
  if (mine && region) regionList();
  if (mode === "film") renderLibrary();
}
async function setSubscription(enabled) {
  const r = await requestJSON("subscription?owner="+viewer.uid+"&enabled="+enabled,{method:"PUT"});
  subscribed = r.subscribed;
  collectionStamp = -1;
  updateStatus();
}
async function syncJournal() {
  if (!viewer.uid || syncing || conflict?.remote) return;
  syncing = true;
  const initial = generation;
  let retry = false;
  try {
    const remote = await requestJSON("personal?since="+(dirty || conflict ? -1 : revision)+"&collection="+collectionStamp,
      {signal:AbortSignal.timeout(15000)});
    if (remote.owner !== viewer.uid) throw Error("账号已切换，请刷新页面");
    syncError = "";
    applyCollections(remote);
    // Recover a committed write whose response was lost during navigation.
    if (!conflict && dirty && JSON.stringify(remote.data) === JSON.stringify(journalData())) {
      revision = remote.revision;
      dirty = false;
      localJournal();
      return;
    }
    if (conflict || remote.revision !== revision) {
      if (dirty || conflict || !remote.data) {
        conflict = {remote};
        toast("请在「我的 → 个人档案」确认合并记录");
        return;
      }
      state = remote.data;
      revision = remote.revision;
      localJournal();
      refreshJournal();
    }
    if (!dirty) return;
    const sent = generation;
    const result = await requestJSON("personal",{
      method:"PUT", headers:{"Content-Type":"application/json"},
      signal:AbortSignal.timeout(15000),
      body:JSON.stringify({owner:viewer.uid, revision, data:journalData()})
    });
    revision = result.revision;
    dirty = sent !== generation;
    localJournal();
    retry = dirty;
  } catch (e) {
    if (e.message === "请重新登录" || e.message.includes("账号已切换")) {
      location.reload();
      return;
    }
    syncError = e.message === "请重新登录" || e.message.includes("账号") ? e.message : "同步失败，保留本机记录";
    retry = initial !== generation || e.message === "另一设备已更新记录";
  } finally {
    syncing = false;
    updateStatus();
    if (retry) setTimeout(syncJournal,300);
  }
}

// The skyline stays decorative. Account details and controls are live HTML.
const journalScenery = `<svg class="skyline" aria-hidden="true" viewBox="0 0 240 112">
  <circle cx="148" cy="48" r="24" fill="#ffb39f"/>
  <path fill="#e0ddeb" d="M0 110Q63 88 102 39L121 39Q159 83 240 96V112H0Z"/>
  <path fill="white" d="M83 60L102 39H121L141 59L122 51L118 58L110 48L102 54L101 50Z"/>
  <path fill="#bcbfda" d="M7 112Q67 91 93 85T158 73T240 60V112Z"/>
  <path fill="#929dbd" d="M100 112Q152 91 178 93L208 81L240 79V112Z"/>
  <path stroke="#fff" stroke-width="3" d="M55 46H84M153 33H188M174 28H193M130 66H163"/>
  <path stroke="#676e99" stroke-width="2" d="M34 94H240M60 94V112M116 94V112M172 94V112M228 94V112"/>
  <path stroke="#676e99" d="M72 94V68M66 70H82M188 94V68M182 70H198M28 71Q60 73 72 71Q128 75 188 71L240 73"/>
  <path fill="#fff7f2" d="M89 92V81Q89 77 94 77H171Q176 77 176 82V92Z"/>
  <path stroke="#d64a72" stroke-width="3" d="M90 89H175"/>
  <path stroke="#565f87" stroke-width="5" stroke-dasharray="7 4" stroke-linecap="butt" d="M92 83H173"/>
  <path fill="#687599" d="M0 112Q42 87 85 105T175 108Q213 92 240 91V112Z"/>
</svg>`;
function openJournal() {
  const box = $("journal"), member = !!viewer.uid;
  const focused = box.contains(document.activeElement) ? document.activeElement : null;
  const name = member ? viewer.username : "游客档案";
  const status = journalStatus().split(" · ").slice(1).join(" · ");
  const stats = [["heart","想去",state.heart.length],["check","到访",state.check.length],["route","行程",state.plans.length]];
  const extra = (member && read(legacyKey+":guest",null) ? btn("guest","合并游客记录") : "")+
    (read(legacyKey,null) ? btn("old","导入旧版记录") : "");
  const html = `
    <div class="j-head">
      ${journalScenery}
      <div class="monogram">${member ? esc([...name][0].toUpperCase()) : icon("user")}</div>
      <div><h2 id="journalName">${esc(name)}</h2>
        <small>${member ? "巡礼账号 #"+esc(viewer.accountId) : "仅保存在此设备"}</small></div>
      <button data-a="close" aria-label="关闭个人档案">${icon("close")}</button>
    </div>
    <div id="journalStats">${stats.map(([id,label,n]) =>
      `<button data-a="${id}" aria-label="${label} ${n}"><strong>${n}</strong><span>${icon(id)}${label}</span></button>`).join("")}</div>
    <div class="j-body">
      <div class="j-row">
        ${icon("cloud")}<div><b>巡礼档案</b>
          <small role="status" class="${syncError || conflict ? "warning" : member && !dirty && !syncing ? "synced" : ""}">${esc(status)}</small>
        </div>
        ${member ? (conflict?.remote ? "" : btn("retry",syncing?"同步中…":"立即同步","refresh")) : btn("login","登录或注册")}
      </div>
      ${member && conflict?.remote ? '<div class="j-conflict">'+btn("merge","合并本机与云端")+btn("remote","仅使用云端")+'</div>' : ""}
      ${member ? `<div class="j-row">
        ${icon("user")}<div><b>Bangumi 登录</b>
          <small>${viewer.bangumi ? "已绑定 · "+esc(viewer.bangumi) : "绑定后可免密码登录，保留当前档案"}</small>
        </div>
        ${viewer.bangumi ? icon("check") : btn("bind","绑定 Bangumi")}
      </div>
      <div class="j-row">
        ${icon("film")}<div><b>Bangumi 作品</b><small>${sourceName ? "收藏来源 · "+esc(sourceName) : "导入看过和在看的作品"}</small></div>
        ${btn("library","导入作品","plus")}
      </div>
      ${typeof subscribed === "boolean" ? `<label class="j-toggle">每日自动更新公开收藏
        <input type="checkbox" role="switch" id="autoCollections" ${subscribed?"checked":""}></label>` : ""}` : ""}
      <div class="j-files">
        <b>${icon("archive")}备份与迁移</b>
        <small>包含想去、到访、笔记和行程。导入时合并记录，同一地点保留本机笔记。</small>
        <div>${btn("backup","导出档案","download")}${btn("restore","导入档案","upload")}</div>
        ${extra ? '<div class="j-extra">'+extra+'</div>' : ""}
      </div>
    </div>
    ${member ? '<div class="j-bottom">'+btn("logout","退出登录","logout")+'</div>' : ""}`;
  if (box.rendered !== html) {
    box.innerHTML = html;
    box.rendered = html;
    const target = focused?.id ? $(focused.id) : focused?.dataset.a ?
      box.querySelector('[data-a="'+focused.dataset.a+'"]') : null;
    target?.focus({preventScroll:true});
  }
  if (!box.open) { box.showModal(); box.scrollTop = 0; }
}
function validSchedule(s) {
  if(s==null)return true;
  const lodging=h=>h==null || (typeof h.name==="string" && h.name.trim() && h.name.length<=80 &&
    Array.isArray(h.geo) && h.geo.length===2 && h.geo.every((v,i)=>Number.isFinite(v)&&Math.abs(v)<=(i?180:90)));
  return typeof s.date==="string" && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && Number.isFinite(Date.parse(s.date)) &&
    Array.isArray(s.days) && s.days.length>0 && s.days.length<=31 && s.days.every(d=>Array.isArray(d?.ids) &&
      d.ids.length<=500 && d.ids.every(k=>typeof k==="string"&&/^\d{1,12}\/[\w-]{1,96}$/.test(k)) && lodging(d.hotel));
}
function mergeJournal(data) {
  const valid = a => Array.isArray(a) && a.length <= 80000 &&
    a.every(id=>typeof id==="string" && /^\d{1,12}\/[\w-]{1,96}$/.test(id));
  if (!data || !valid(data.heart) || !valid(data.check) || !Array.isArray(data.plans) ||
      !data.plans.length || !data.plans.every(t=>typeof t?.name==="string" && t.name.length<=100 && valid(t.ids) && validSchedule(t.schedule)) ||
      !Object.entries(data.visits || {}).every(([k,v])=>valid([k]) && typeof v?.note==="string" &&
        v.note.length<=1000 && typeof v.date==="string" && /^(\d{4}-\d{2}-\d{2})?$/.test(v.date))) throw Error();
  const next = {...journalData(), plans:[...state.plans], visits:{...data.visits,...state.visits}};
  if (next.plans.length === 1 && next.plans[0].name === "我的行程" && !next.plans[0].ids.length)
    next.plans = [];
  for (const m of ["heart","check"]) next[m]=[...new Set([...state[m], ...data[m]])];
  for (const {name, ids, schedule} of data.plans)
    if (!(name==="我的行程" && !ids.length && next.plans.length) &&
        !next.plans.some(t=>t.name===name && JSON.stringify(t.ids)===JSON.stringify(ids) && (!schedule || JSON.stringify(t.schedule)===JSON.stringify(schedule))))
      next.plans.push({name,ids,...(schedule?{schedule}:{})});
  if (next.plans.length>500 || !valid(next.heart) || !valid(next.check) ||
      new Blob([JSON.stringify(next)]).size>4000000) throw Error();
  state = next;
}
function importJournal(data) {
  if (!confirm(viewer.uid ? "合并到当前档案并同步至账号 "+viewer.username+"？" : "合并至本机游客档案？")) return;
  mergeJournal(data);
  saveJournal();
  refreshJournal();
}
$("journal").onchange = async e => {
  if (e.target.id !== "autoCollections") return;
  try { await setSubscription(e.target.checked); }
  catch { e.target.checked = !!subscribed; alert("未能修改自动更新设置"); openJournal(); }
};
$("journal").onclick = e => {
  const a = e.target.closest("button")?.dataset.a;
  if (!a) return;
  if (a==="close" || ["heart","check","route"].includes(a)) {
    $("journal").close();
    if (a!=="close") switchMode(a);
  }
  if (a==="login") { $("journal").close(); openAccount(); }
  if (a==="library") { $("journal").close(); switchMode("film"); openLibrarySettings(true); }
  if (a==="logout") logoutAtlas();
  if (a==="bind") beginBangumi(e.target.closest("button"), true);
  if (a==="retry") { syncJournal(); updateStatus(); }
  if (a==="backup") {
    const url = URL.createObjectURL(new Blob([JSON.stringify({version:1,...journalData()})],{type:"application/json"}));
    download(url,"巡礼档案-"+today()+".json");
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  if (a==="restore") $("journalImport").click();
  try {
    if (a==="old" || a==="guest") importJournal(read(legacyKey+(a==="guest"?":guest":""),null));
    if (a==="merge" || a==="remote") {
      const r = conflict.remote;
      if (!confirm(a==="merge"?"合并并上传？同一地点保留本机笔记，不同行程分别保留。":"放弃本机修改？建议先导出备份。")) return;
      if (a==="remote") state = r.data || {heart:[], check:[], plans:[{name:"我的行程",ids:[]}], visits:{}};
      else if (r.data) mergeJournal(r.data);
      revision = r.revision;
      conflict = null;
      dirty = false;
      if (a==="merge") saveJournal();
      else { localJournal(); updateStatus(); }
      refreshJournal();
    }
  } catch { alert("无法合并，请检查档案格式和容量"); }
};
$("journalImport").onchange = async e => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    if (file.size>4100000) throw Error();
    const data = JSON.parse(await file.text());
    if (data.version!==1) throw Error();
    importJournal(data);
  } catch { alert("无法导入，请检查档案格式和容量"); }
};
function editVisit(p) {
  editingPoint = p.key;
  $("visitTitle").textContent = p.label;
  $("visitDate").value = state.visits[p.key]?.date ?? today();
  $("visitNote").value = state.visits[p.key]?.note || "";
  $("visitEditor").showModal();
}
$("cancelVisit").onclick = () => $("visitEditor").close();
$("visitForm").onsubmit = e => {
  e.preventDefault();
  state.visits[editingPoint] = {date:$("visitDate").value,note:$("visitNote").value.trim()};
  if (!state.check.includes(editingPoint)) state.check.push(editingPoint);
  saveJournal();
  refreshJournal();
  $("visitEditor").close();
};

async function accountRequest(action, data) {
  return requestJSON("account/"+action, {
    method:"POST", headers:{"Content-Type":"application/json","X-Atlas":"1"},
    body:JSON.stringify(data)
  });
}
async function beginBangumi(button, bind) {
  if (bind && !confirm("将授权的 Bangumi 账号绑定到巡礼账号「"+viewer.username+"」。请确认 Bangumi 当前登录的是你自己的账号。绑定不会更改作品导入来源。")) return;
  button.disabled = true;
  try {
    const {url} = await accountRequest("bangumi", {
      mode:bind ? "bind" : "login", account:viewer.accountId, path:location.pathname
    });
    location.assign(url);
  } catch (err) {
    button.disabled = false;
    if (bind) alert(err.message);
    else $("atlasAccount").querySelector("[role=alert]").textContent = err.message;
  }
}
function finishBangumi() {
  const url = new URL(location.href), status = url.searchParams.get("bangumi");
  if (!status) return;
  url.searchParams.delete("bangumi");
  history.replaceState(history.state,"",url);
  if (viewer.bangumi && ["bound","login","created"].includes(status)) {
    toast(status==="bound" ? "已绑定 Bangumi · "+viewer.bangumi :
      (status==="created" ? "已创建巡礼账号 · " : "已登录 · ")+viewer.username);
  } else if (status==="name" && !viewer.uid) {
    openAccount();
    $("atlasAccount").querySelector("[role=alert]").textContent =
      "同名巡礼账号已存在。若是你的账号，请先用密码登录，再到「账号」绑定 Bangumi。否则请换一个用户名注册后绑定。";
  } else if (status==="taken") alert("该 Bangumi 或巡礼账号已有绑定，未更改任何档案。");
  else toast(status==="cancel" ? "已取消 Bangumi 授权" : "授权未完成，请确认登录状态后重试");
}
async function logoutAtlas() {
  if ((dirty || conflict) && !confirm("还有未同步的修改，退出后将保留在此设备。继续吗？")) return;
  try {
    await accountRequest("logout",{});
    location.reload();
  } catch { alert("退出失败，请稍后重试"); }
}
function openAccount(action="login") {
  const box = $("atlasAccount");
  const register = action==="register", recovery = action==="recover";
  const title = register ? "创建巡礼账号" : recovery ? "重置密码" : "登录巡礼地图";
  box.innerHTML = `
    <div class="eyebrow">bgmLikes · 圣地巡礼</div>
    <h2>${title}</h2>
    <p>${recovery ? "输入注册时保存的恢复码，重置后其他设备会退出登录。" :
      "首次授权将用 Bangumi 用户名创建巡礼账号。已有巡礼账号？请先用密码登录，再到「账号」绑定。"}</p>
    ${recovery ? "" : `<button type="button" class="bangumi-login" data-a="bangumi">使用 Bangumi ${register?"注册":"登录"}</button>
      <div class="or">或使用巡礼账号</div>`}
    <form>
      <label>巡礼用户名<input name="username" required minlength="3" maxlength="32" autocomplete="username" placeholder="3–32 位，支持中文"></label>
      ${recovery ? '<label>恢复码<input name="code" required autocomplete="off"></label>' : ""}
      <label>${recovery ? "新密码" : "密码"}<input name="password" type="password" required minlength="6" maxlength="128" autocomplete="${action==="login"?"current-password":"new-password"}" placeholder="至少 6 个字符"></label>
      ${action!=="login" ? '<label>确认密码<input name="repeat" type="password" required autocomplete="new-password"></label>' : ""}
      ${register && viewer.legacy ? '<label class="claim"><input type="checkbox" name="claim" checked> 接续旧档案 '+esc(viewer.legacy.username)+' 的作品、地点、笔记与行程（仅一次）</label>' : ""}
      <div role="alert"></div>
      <button type="submit" class="primary">${title}</button>
    </form>
    <div class="links">
      ${action==="login" ? btn("register","注册新账号") : btn("login","已有账号，登录")}
      ${action==="login" ? btn("recover","忘记密码") : ""}
      ${btn("guest","游客档案")}${btn("close","取消")}
    </div>`;
  const form = box.querySelector("form"), error = box.querySelector("[role=alert]");
  let sending = false;
  box.oncancel = e => { if (sending) e.preventDefault(); };
  box.onclick = e => {
    const a = e.target.closest("button")?.dataset.a;
    if (!a || sending) return;
    if (a==="bangumi") return beginBangumi(e.target.closest("button"), false);
    if (a==="close" || a==="guest") {
      box.close();
      if (a==="guest") openJournal();
    } else openAccount(a);
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (sending) return;
    const {username,password,repeat,code,claim} = Object.fromEntries(new FormData(form));
    if (action!=="login" && password!==repeat) { error.textContent="两次密码不一致"; return; }
    sending = true;
    form.querySelector("button").disabled = true;
    try {
      const result = await accountRequest(action,{username:username.trim(),password,code:code?.trim(),
        claim:claim ? viewer.legacy.uid : null});
      if (!result.recovery) return location.reload();
      box.innerHTML = '<h2>请保存恢复码</h2><p>这是找回账号的唯一凭据，只显示一次。请和用户名一起保存在密码管理器中。</p><code>'+
        esc(result.recovery)+'</code><button class="primary">已保存，进入地图</button>';
      box.onclick = null;
      box.querySelector("button").onclick = () => location.reload();
    } catch (err) {
      sending = false;
      form.querySelector("button").disabled = false;
      error.textContent = err.message;
    }
  };
  if (!box.open) box.showModal();
  form.elements.username.focus();
}
