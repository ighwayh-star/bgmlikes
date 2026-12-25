// The library belongs to the viewer. A public collection is only a source of works.
const workIndex = new Map(),
  previews = new Map(),
  kinds = [
    [2, "动画"],
    [1, "书籍"],
    [4, "游戏"],
    [6, "影视"],
  ];
let viewer,
  sourceName,
  profileKey,
  cloud = false,
  prefs = {},
  auto = new Map(),
  mine = false;
let shelfTab = "all",
  shelfStatus = "",
  external = [],
  priorView,
  savedView,
  previewPreference = "auto",
  busy = false,
  controller,
  message = "",
  lastOwner;
const read = (k, fallback) =>
  JSON.parse(localStorage.getItem(k) || "null") ?? fallback;
function storeLocal(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    toast("本机存储空间不足，未能保存");
    throw Error("本机保存失败");
  }
}
async function requestJSON(route, options = {}) {
  const r = await fetch("/v1/pilgrimage/" + route, {
    cache: "no-store",
    ...options,
  });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw Error(
      typeof data.detail === "string" ? data.detail : "请求失败，请稍后重试",
    );
  }
  return r.json();
}
function included(id) {
  const action = prefs[id]?.action;
  return action === "include" || (action !== "exclude" && auto.has(id));
}
function visibleWork(w) {
  return !mine || (included(w.id) && prefs[w.id]?.visible !== false);
}
function setScope(personal) {
  mine = personal;
  storeLocal(profileKey + ":mine", mine);
  switchMode("explore");
  if (mine && !subset.length) toast("暂没有显示中的作品，去作品页同步或添加");
  if (innerWidth <= 770) fold(true);
  if (personal) revealPersonal();
}
function revealPersonal() {
  if (!subset.length) return;
  const bounds = map.getBounds();
  if (subset.some((p) => bounds.contains(pos(p)))) return;
  const point = subset.find((p) => p.image) || subset[0];
  map.flyTo({ center: pos(point), zoom: 10 });
}
function initLibrary(owner) {
  viewer = owner;
  lastOwner = owner.uid || "guest";
  key = legacyKey + ":" + lastOwner;
  state = read(key, owner.uid ? state : read(legacyKey, state));
  const name =
    owner.uid ? owner.source || "" : localStorage.getItem("lastMap:guest") || "";
  useProfile(name, owner, owner.uid ? {} : undefined);
}
function useProfile(
  name,
  account,
  profile = read("atlasIdentity:" + lastOwner + ":" + name, {}),
) {
  sourceName = profile.username || name;
  cloud = !!viewer.uid;
  const prefix = "pilgrimage:" + lastOwner + ":";
  profileKey = prefix + (cloud ? "account" : profile.uid || sourceName);
  const aliases = [
    ...new Set(
      [name, sourceName, profile.uid]
        .filter((x) => x != null)
        .map((x) => prefix + x),
    ),
  ].reverse();
  prefs = cloud
    ? account.prefs || {}
    : Object.assign(
        {},
        ...aliases
          .slice()
          .reverse()
          .map((k) => read(k, {})),
      );
  auto = new Map();
  for (const [kind] of kinds) {
    const cached = cloud ? profileKey : aliases.find(
      (k) => localStorage.getItem(k + ":" + kind) != null,
    );
    const meta = read(profileKey + ":details:" + kind, {});
    for (const id of read((cached || profileKey) + ":" + kind, []))
      auto.set(id, { subject_type: kind, state: meta[id] || "已收藏" });
  }
  mine = read(
    profileKey + ":mine",
    auto.size > 0 || Object.keys(prefs).length > 0,
  );
}
function syncButton() {
  return busy
    ? btn("stop", "停止")
    : '<button class="primary" type="submit">导入作品</button>';
}
function collectionStatus(id) {
  return prefs[id]?.action === "include" ? "手动添加" : auto.get(id)?.state;
}
function buttonsFor(w) {
  const id = w.id,
    excluded = prefs[id]?.action === "exclude";
  const inList = included(id), reason = collectionStatus(id);
  const desc = [reason, w.points ? w.points.length + " 处" : w.date || "#" + id]
    .filter(Boolean)
    .join(" · ");
  return (
    '<div class="shelf" data-id="' +
    id +
    '">' +
    (inList
      ? '<input aria-label="显示作品" type="checkbox" ' +
        (prefs[id]?.visible === false ? "" : "checked") +
        ">"
      : "") +
    (safe(w.cover)
      ? '<img alt="" loading="lazy" src="' + safe(w.cover) + '">'
      : "") +
    '<button class="name" data-a="' +
    (w.points ? "focus" : "add") +
    '"><b>' +
    esc(w.title) +
    "</b><small>" +
    esc(desc) +
    "</small></button>" +
    (inList
      ? btn("remove", "移除")
      : btn("add", excluded ? "恢复" : "＋ 添加", "", true)) +
    "</div>"
  );
}
function openLibrarySettings(open) {
  $("librarySettings").hidden = !open;
  $("manageLibrary").setAttribute("aria-expanded", String(open));
  if (open) $("source")?.focus();
}
$("manageLibrary").onclick = () => openLibrarySettings($("librarySettings").hidden);
function renderLibrary() {
  if (mode !== "film") return;
  const q = $("q").value.trim().toLowerCase();
  const matched = works.filter((w) => included(w.id)),
    showing = matched.filter((w) => prefs[w.id]?.visible !== false);
  const missing = unmatched(),
    removed = Object.keys(prefs).filter((id) => prefs[id].action === "exclude");
  const lib = $("library");
  const expanded = $("manageLibrary").getAttribute("aria-expanded") === "true";
  const sourceInput = expanded ? $("source")?.value ?? sourceName : sourceName;
  const personal = shelfTab === "mine" && !external.length;
  lib.innerHTML =
    '<div class="settings" id="librarySettings"' + (expanded ? "" : " hidden") + '>' +
    (cloud ? '<form id="syncForm"><input id="source" aria-label="收藏来源" placeholder="Bangumi 用户名或 UID" required pattern="[a-zA-Z0-9_\\-]{1,64}" value="' +
    esc(sourceInput) +
    '">' +
    syncButton() +
    "</form>" : btn("login", "登录或注册，导入 Bangumi 作品")) +
    "<small>" +
    esc(
      message ||
        (cloud ? "账号偏好" : "本机偏好") +
          (sourceName ? " · " + sourceName : " · 可直接手动添加"),
    ) +
    "</small>" +
    '<div class="lib-actions">' +
    btn("removed", "已移除 " + removed.length, "", shelfTab === "removed") +
    (missing.length && !busy ? btn("extra", "补查 " + missing.length + " 部") : "") +
    btn("journal", "个人档案") +
    '</div><button id="personalStatus" data-a="journal">' + esc(journalStatus()) + '</button></div><div class="lib-actions tabs">' +
    btn("mine", "我的 " + matched.length, "", shelfTab === "mine") +
    btn("all", "全部作品", "", shelfTab === "all") +
    (shelfTab === "mine" ? btn("apply", "查看我的地图") : "") +
    "</div>" +
    (personal
      ? '<div class="filter-line"><small>地图显示 ' + showing.length +
        ' 部</small><select id="shelfStatus" aria-label="筛选收藏状态">' +
        '<option value="">全部状态</option><option>看过</option><option>在看</option>' +
        '<option>手动添加</option></select></div>'
      : "") +
    (q
      ? '<div class="lib-actions">' +
        btn("search", "在 Bangumi 搜索") +
        "</div>"
      : "");
  if ($("syncForm")) $("syncForm").onsubmit = (e) => {
    e.preventDefault();
    if (!busy) run(syncCollections);
  };
  if (personal) {
    $("shelfStatus").value = shelfStatus;
    $("shelfStatus").onchange = (e) => {
      shelfStatus = e.target.value;
      limit = 30;
      renderLibrary();
      $("list").scrollTop = 0;
    };
  }
  const source =
    shelfTab === "mine"
      ? matched
      : shelfTab === "removed"
        ? removed.map(
            (id) =>
              workIndex.get(+id) || {
                id: +id,
                title: prefs[id].title || "条目 #" + id,
              },
          )
        : works;
  let rows = source.filter((w) =>
    (w.search || w.title.toLowerCase()).includes(q),
  );
  if (personal && shelfStatus)
    rows = rows.filter((w) => collectionStatus(w.id) === shelfStatus);
  if (external.length) rows = external.map((w) => workIndex.get(w.id) || w);
  $("summary").textContent = personal ? "" :
    (external.length ? "Bangumi · " : shelfTab === "removed" ? "已移除 · " : "") +
    rows.length +
    " 部作品";
  $("list").innerHTML =
    rows.slice(0, limit).map(buttonsFor).join("") +
      (rows.length > limit ? btn("more", "加载更多") : "") ||
    (q || (personal && shelfStatus)
      ? "<p>没有匹配的作品，试试其他筛选条件。</p>"
      : "<p>当前没有作品。试试同步收藏，或到全部作品中添加。</p>");
}
function unmatched() {
  return [
    ...new Set([...auto.keys(), ...Object.keys(prefs).map(Number)]),
  ].filter((id) => !workIndex.has(id) && included(id));
}
async function run(fn) {
  if (busy) return toast("请等待当前操作完成或停止");
  busy = true;
  controller = new AbortController();
  try {
    await fn(controller.signal);
  } catch (e) {
    message = e.name === "AbortError" ? "已停止，保留已完成的匹配" : e.message;
    toast(message);
  } finally {
    busy = false;
    controller = null;
    renderLibrary();
  }
}
function progress(text) {
  message = text;
  if (mode === "film") renderLibrary();
}
async function syncCollections(signal) {
  const name = $("source").value.trim();
  if (!viewer.uid || !name) return;
  if (sourceName && name !== sourceName && !confirm("更换来源会替换上次导入的作品，保留手动添加和巡礼记录。继续吗？")) return;
  progress("正在导入公开收藏，请稍候…");
  const remote = await requestJSON("import?owner="+viewer.uid+"&username="+encodeURIComponent(name),
    {method:"PUT",signal});
  if (remote.owner !== viewer.uid) throw Error("账号已切换，请刷新页面");
  applyCollections(remote, true);
  message = "已导入 " + sourceName + " 的公开收藏";
  shelfTab = "mine";
  external = [];
  $("q").value = "";
  mine = true;
  storeLocal(profileKey + ":mine", true);
  switchMode("film");
  toast(message);
  revealPersonal();
}
async function supplement(signal) {
  const pending = unmatched();
  let added = 0,
    failed = 0;
  try {
    for (const [i, id] of pending.entries()) {
      progress("联网补查 " + (i + 1) + " / " + pending.length);
      try {
        const w = await requestJSON("works/" + id, { signal });
        if (w?.points?.length && !workIndex.has(id)) {
          addWorks([w]);
          added++;
        }
      } catch (e) {
        if (signal.aborted) throw e;
        failed++;
      }
    }
    message =
      "新增 " +
      added +
      " 部 · 未收录 " +
      (pending.length - added - failed) +
      " · 请求失败 " +
      failed;
  } finally {
    draw();
    list();
  }
}
async function changePreference(id, action, signal) {
  let w = workIndex.get(id);
  if (!w && action === "add") {
    w = await requestJSON("works/" + id, { signal });
    if (!w?.points?.length) throw Error("该作品暂无巡礼地标");
    addWorks([w]);
  }
  const pref = {
    action:
      action === "remove"
        ? "exclude"
        : action === "add"
          ? auto.has(id)
            ? "auto"
            : "include"
          : prefs[id]?.action || "auto",
    visible:
      action === "toggle" ? prefs[id]?.visible === false : action !== "remove",
    title: w?.title,
  };
  const next = { ...prefs, [id]: pref };
  if (cloud)
    await requestJSON("preferences/" + id, {
      method: "PUT",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...pref, owner: viewer.uid }),
    });
  else storeLocal(profileKey, next);
  prefs = next;
  if (action === "add") {
    mine = true;
    storeLocal(profileKey + ":mine", true);
    toast("已加入我的作品");
  }
  if (current && !visibleWork(current.w)) closeCard();
  draw();
  layoutPortraits();
}
$("library").onclick = (e) => {
  const a = e.target.closest("button")?.dataset.a;
  if (!a) return;
  e.preventDefault();
  if (a === "stop") return controller?.abort();
  if (["mine", "all", "removed"].includes(a)) {
    shelfTab = a;
    shelfStatus = "";
    external = [];
    limit = 30;
    renderLibrary();
    $("list").scrollTop = 0;
  }
  if (a === "apply") {
    setScope(true);
  }
  if (a === "extra") run(supplement);
  if (a === "journal") openJournal();
  if (a === "login") openAccount();
  if (a === "search")
    run(async (signal) => {
      const q = $("q").value.trim();
      const rows = /^\d+$/.test(q)
        ? [{ id: +q, title: "Bangumi #" + q }]
        : await requestJSON("search?q=" + encodeURIComponent(q), { signal });
      if ($("q").value.trim() === q) {
        external = rows;
        message = rows.length ? "选择作品添加到个人地图" : "未找到结果";
        if (!rows.length) toast(message);
      }
    });
};
$("list").addEventListener("click", (e) => {
  if (mode !== "film") return;
  const id = +e.target.closest(".shelf")?.dataset.id;
  const a = e.target.closest("button")?.dataset.a;
  if (a === "more") {
    limit += 30;
    renderLibrary();
    return;
  }
  if (!id) return;
  if (a === "focus") return focusWork(workIndex.get(id));
  if (a === "remove" || a === "add" || e.target.matches("input"))
    run((signal) => changePreference(id, a || "toggle", signal));
});

// Group nearby thumbnails in screen space. Dots keep their original coordinates.
const fullPreviewZoom = 17;
function previewGroups(avoidOverlap) {
  const bounds = map.getBounds(),
    width =
      innerWidth <= 770 ? 62 : Math.min(100, Math.max(61, innerWidth * 0.07));
  const groups = [];
  const points = subset.filter((p) => safe(p.image) && bounds.contains(pos(p)));
  if (avoidOverlap) points.sort((a, b) =>
    Number(b === current) - Number(a === current) ||
    (b.priority || 0) - (a.priority || 0)
  );
  for (const p of points) {
    const xy = map.project(pos(p));
    const group =
      avoidOverlap &&
      groups.find(
        (g) =>
          Math.abs(g.x - xy.x) < width + 10 &&
          Math.abs(g.y - xy.y) < (width * 9) / 16 + 16,
      );
    if (group) group.items.push(p);
    else groups.push({ x: xy.x, y: xy.y, items: [p] });
  }
  return groups;
}
function layoutScenes() {
  const showShots = filter && mode === "explore" && previewPreference !== "off";
  if (showShots && map.isMoving()) return;
  const active = new Set();
  if (showShots) {
    const avoidOverlap = previewPreference === "smart" ||
      (previewPreference === "auto" && map.getZoom() < fullPreviewZoom);
    for (const { items } of previewGroups(avoidOverlap)) {
      const p = items[0];
      active.add(p.key);
      const prev = previews.get(p.key);
      const el = prev?.getElement() || document.createElement("button");
      if (items.length > 1) el.dataset.count = "+" + (items.length - 1);
      else delete el.dataset.count;
      el.onclick = (e) => {
        e.stopPropagation();
        select(p, items);
      };
      el.classList.toggle("is-selected", p === current);
      if (prev) continue;
      el.classList.add("scene-preview");
      el.style.setProperty("--tone", p.color);
      el.title = p.label + (p.ep != null ? " · 第 " + p.ep + " 集" : "");
      const img = new Image();
      img.alt = el.title;
      img.decoding = "async";
      img.loading = p === current ? "eager" : "lazy";
      img.onload = () => el.classList.add("loaded");
      img.onerror = () => {
        if (img.src !== p.image) img.src = p.image;
      };
      img.src = originalScene?.point === p ? originalScene.src : p.image;
      el.append(img);
      const marker = map.marker(el, pos(p), "bottom", -10);
      previews.set(p.key, marker);
    }
  }
  for (const [k, m] of previews)
    if (!active.has(k)) {
      m.remove();
      previews.delete(k);
    }
}

// Use the same Mercator plane as the map, so straight edges enclose every marker.
function footprint(points) {
  const sorted = points.map((p) => p.xy).sort((a, b) => a.x - b.x || a.y - b.y);
  function half(items) {
    const chain = [];
    for (const c of items) {
      while (chain.length > 1) {
        const a = chain.at(-2),
          b = chain.at(-1);
        if ((b.x - a.x) * (c.y - a.y) > (b.y - a.y) * (c.x - a.x)) break;
        chain.pop();
      }
      chain.push(c);
    }
    chain.pop();
    return chain;
  }
  const vertices = half(sorted).concat(half([...sorted].reverse()));
  // One location or a straight line has no interior. Give it a small rounded margin.
  let ring = vertices;
  if (vertices.length < 3) {
    const samples = [];
    for (const c of [sorted[0], sorted.at(-1)]) {
      const r = 80 / metersPerWorld(c.y);
      for (let i = 0; i < 24; i++) {
        const angle = (i * Math.PI) / 12;
        samples.push({ x: c.x + r * Math.cos(angle), y: c.y + r * Math.sin(angle) });
      }
    }
    samples.sort((a, b) => a.x - b.x || a.y - b.y);
    ring = half(samples).concat(half(samples.reverse()));
  }
  return ring;
}

function setFootprint(work) {
  map.area = work?.points.length
    ? { ring: footprint(work.points), color: work.points[0].color }
    : null;
}

function showExtent(items, {group = null} = {}) {
  closeCard();
  document
    .querySelectorAll(".scene-group.focused")
    .forEach((g) => g.classList.remove("focused"));
  group?.classList.add("focused");
  map.resize();
  const { clientWidth: w, clientHeight: h } = $("map");
  const side = Math.min(70, Math.floor(w * 0.16));
  const padding = {
    top: Math.min(h * 0.36, innerWidth <= 770 ? 110 : 136),
    bottom: Math.min(64, h * 0.18),
    left: side,
    right: side,
  };
  map.fit(items, padding, 17.5);
  if (!map.isMoving()) layoutScenes();
}

// Exploration search and the single-work scene browser.
let grouping = "place",
  sceneView = null,
  returnSearch = null,
  stack = [];
const normalizeQuery = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s！!·・]/g, "");
const episode = (p) =>
  p.ep == null || p.ep === ""
    ? "未标话数"
    : Number.isFinite(+p.ep)
      ? "第 " + p.ep + " 集"
      : String(p.ep);
const clockText = (p) =>
  Number.isFinite(p.s)
    ? Math.floor(p.s / 60) + ":" + String(Math.floor(p.s % 60)).padStart(2, "0")
    : "";
const place = (p) => p.folder || p.label || "其他地点";
const byTime = (a, b) => (a.s ?? Infinity) - (b.s ?? Infinity);
const groupName = (p) => (grouping === "place" ? place(p) : episode(p));
const searchLabel = (s, q) => normalizeQuery(s).includes(q);
function searchAtlas(raw) {
  const q = normalizeQuery(raw);
  const titles = (w) => [w.title, w.original, w.abbr, w.id].filter(Boolean);
  const score = (w) =>
    titles(w).some((t) => normalizeQuery(t) === q)
      ? 0
      : titles(w).some((t) => normalizeQuery(t).startsWith(q))
        ? 1
        : 2;
  const hits = works
    .filter((w) => visibleWork(w) && titles(w).some((t) => searchLabel(t, q)))
    .sort((a, b) => score(a) - score(b));
  const cities = new Map(),
    points = [];
  for (const w of works) {
    if (!visibleWork(w)) continue;
    if (w.city && searchLabel(w.city, q)) {
      if (!cities.has(w.city)) cities.set(w.city, []);
      cities.get(w.city).push(w);
    }
    for (const p of w.points)
      if ([p.cn, p.name, p.folder].some((t) => t && searchLabel(t, q)))
        points.push(p);
  }
  $("summary").textContent =
    hits.length +
    " 部作品 · " +
    cities.size +
    " 座城市 · " +
    points.length +
    " 个地标";
  const result = $("list");
  result.replaceChildren();
  function section(title, items, render, open) {
    if (!items.length) return;
    const heading = document.createElement("h3");
    heading.textContent = title + " · " + items.length;
    result.append(heading);
    for (const item of items.slice(0, limit)) {
      const row = document.createElement("button");
      row.className = "row result";
      row.innerHTML = render(item);
      row.onclick = () => open(item);
      result.append(item.w ? pointEntry(row, item) : row);
    }
  }
  section("作品", hits, (w) => workBadge(w, true), focusWork);
  section(
    "城市",
    [...cities],
    ([city, ws]) =>
      icon("pin") +
      "<span><b>" +
      esc(city) +
      "</b><small>" +
      ws.length +
      " 部作品</small></span>",
    ([city, ws]) => {
      const centers = ws
        .filter((w) => w.center)
        .map((w) => ({ geo: w.center }));
      $("q").value = "";
      closeCard();
      if (innerWidth <= 770) fold(true);
      fit(centers.length ? centers : ws.flatMap((w) => w.points));
      list();
    },
  );
  section(
    "地标",
    points,
    (p) => sceneContent(p, p.w.title),
    (p) => selectFromList(p),
  );
  if (!result.children.length)
    result.innerHTML = "<p>没有匹配结果，试试作品原名或条目 ID。</p>";
  if (Math.max(hits.length, cities.size, points.length) > limit) {
    result.insertAdjacentHTML("beforeend", btn("more", "加载更多"));
    result.lastChild.onclick = () => {
      limit += 30;
      searchAtlas(raw);
    };
  }
  if (mine) {
    result.insertAdjacentHTML("beforeend", btn("findAll", "搜索全部作品"));
    result.lastChild.onclick = () => {
      switchMode("film");
      shelfTab = "all";
      $("q").value = raw;
      renderLibrary();
    };
  }
}
function workBadge(w, compact = false) {
  const info = [
    w.city,
    w.points.length + " 地标",
    !compact && w.points.filter((p) => p.image).length + " 截图",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    (safe(w.cover)
      ? '<img class="poster" src="' + safe(w.cover) + '" alt="">'
      : "") +
    "<span><b>" +
    esc(w.title) +
    "</b>" +
    "<small>" +
    esc(info) +
    "</small></span>"
  );
}
// Keep the action trigger outside the clickable row, including in search results.
const pointMenu = $("pointMenu");
let menuTrigger, menuTimer;
function closePointMenu() {
  clearTimeout(menuTimer);
  menuTrigger?.setAttribute("aria-expanded", "false");
  menuTrigger = null;
  pointMenu.hidden = true;
}
function leavePointMenu() {
  clearTimeout(menuTimer);
  menuTimer = setTimeout(() => {
    if (!pointMenu.contains(document.activeElement)) closePointMenu();
  }, 180);
}
function showPointMenu(trigger, p) {
  clearTimeout(menuTimer);
  if (menuTrigger === trigger) return;
  closePointMenu();
  menuTrigger = trigger;
  trigger.setAttribute("aria-expanded", "true");
  pointMenu.innerHTML = btn("heart", "想去", "heart") +
    btn("check", "已到访", "check") + btn("route", "添加至行程", "route");
  for (const button of pointMenu.children) {
    const action = button.dataset.a;
    const active = ids(action).includes(p.key);
    button.setAttribute("aria-pressed", String(active));
    if (action === "route") {
      button.title = (active ? "从行程移除 · " : "添加至行程 · ") + trip().name;
      if (active) button.lastChild.textContent = "从行程移除";
    }
    button.onclick = (e) => {
      closePointMenu();
      if (!e.detail) trigger.focus({preventScroll:true});
      togglePointAction(action, p);
    };
  }
  pointMenu.hidden = false;
  const r = trigger.getBoundingClientRect();
  const w = pointMenu.offsetWidth, h = pointMenu.offsetHeight;
  const left = r.right + w + 12 <= innerWidth ? r.right + 4 : r.left - w - 4;
  pointMenu.style.left = Math.max(6, left) + "px";
  pointMenu.style.top = Math.max(6, Math.min(innerHeight - h - 6, r.top + (r.height-h)/2)) + "px";
}
pointMenu.onpointerenter = () => clearTimeout(menuTimer);
pointMenu.onpointerleave = leavePointMenu;
document.addEventListener("pointerdown", e => {
  if (menuTrigger && !menuTrigger.contains(e.target) && !pointMenu.contains(e.target))
    closePointMenu();
}, true);
document.addEventListener("keydown", e => {
  if (menuTrigger && e.key === "Escape") {
    menuTrigger.focus({preventScroll:true});
    closePointMenu();
  }
});
document.addEventListener("focusin", e => {
  if (menuTrigger && e.target !== menuTrigger && !pointMenu.contains(e.target)) closePointMenu();
});
$("list").addEventListener("scroll", closePointMenu);
window.addEventListener("resize", closePointMenu);
new MutationObserver(() => {
  if (menuTrigger && !menuTrigger.isConnected) closePointMenu();
}).observe($("list"), {childList:true, subtree:true});

function pointEntry(row, p) {
  const entry = document.createElement("div");
  entry.className = "point-entry";
  const trigger = document.createElement("button");
  trigger.className = "point-more";
  trigger.setAttribute("aria-label", p.label + " · 更多操作");
  trigger.setAttribute("aria-controls", "pointMenu");
  trigger.setAttribute("aria-expanded", "false");
  trigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none">' +
    '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
  trigger.onpointerenter = e => {
    if (e.pointerType === "mouse") showPointMenu(trigger, p);
  };
  trigger.onpointerleave = e => {
    if (e.pointerType === "mouse" && menuTrigger === trigger) leavePointMenu();
  };
  trigger.onclick = e => {
    if (menuTrigger === trigger && e.pointerType === "touch") return closePointMenu();
    showPointMenu(trigger, p);
    if (!e.detail) pointMenu.firstElementChild.focus({preventScroll:true});
  };
  if (row.parentNode) row.before(entry);
  entry.append(row, trigger);
  return entry;
}

function sceneContent(p, subtitle) {
  return (
    '<div class="frame" style="--tone:' + esc(p.color) + '">' +
    (safe(p.image)
      ? '<img loading="lazy" src="' + safe(p.image) + '" alt="">'
      : "") +
    "<i><span>" + esc(episode(p)) + "</span><span>" + esc(clockText(p)) +
    "</span></i></div><span><b>" +
    esc(p.label) +
    "</b>" +
    (subtitle && subtitle !== p.label ? "<small>" + esc(subtitle) + "</small>" : "") +
    "</span>"
  );
}
function selectFromList(p, sequence = []) {
  select(p, sequence);
  flyToScene(p, Math.max(17, map.getZoom()));
}
function flyToScene(p, zoom) {
  const area = $("map").getBoundingClientRect();
  const card = $("detail");
  // Center the landmark in the space left beside or above the detail card.
  // Layout offsets are unaffected by the card's entrance animation.
  const offset = card.offsetLeft >= 240
    ? [(card.offsetLeft - area.width) / 2, 0]
    : [0, (card.offsetTop - area.height) / 2];
  map.flyTo({
    center: pos(p),
    zoom,
    offset,
  });
}
function workPanel() {
  const w = workIndex.get(filter);
  $("tools").innerHTML =
    '<div class="work-badge">' +
    workBadge(w) +
    '</div><div class="segmented">' +
    btn("place", "地点区分", "", grouping === "place") +
    btn("episode", "话数区分", "", grouping === "episode") +
    btn("collapse", "全部折叠") +
    "</div>";
  $("title").textContent = "作品巡礼";
  $("q").placeholder = "筛选地点、分组或集数";
  document
    .querySelector("aside")
    .style.setProperty("--accent", w.points[0].color);
}
function updateCollapseButton() {
  const button = $("tools").querySelector('[data-a="collapse"]');
  if (!button) return;
  button.disabled = !$("list").querySelector(".scene-group");
  button.textContent = $("list").querySelector(".scene-group[open]")
    ? "全部折叠"
    : "全部展开";
}
function renderScenes() {
  const q = normalizeQuery($("q").value),
    groups = new Map();
  let count = 0;
  for (const p of subset) {
    if (
      q &&
      ![p.label, p.name, p.folder, episode(p), clockText(p)].some((t) =>
        searchLabel(t, q),
      )
    )
      continue;
    const k = groupName(p);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
    count++;
  }
  const ordered = [...groups];
  if (grouping === "episode") {
    const order = (p) =>
      p.ep != null && Number.isFinite(+p.ep) ? +p.ep : Infinity;
    ordered.sort((a, b) => order(a[1][0]) - order(b[1][0]));
  } else ordered.sort((a, b) => b[1].length - a[1].length);
  $("summary").textContent = ordered.length + " 组 · " + count + " 条记录";
  const list = $("list");
  list.replaceChildren();
  if (!count) list.innerHTML = "<p>没有匹配的镜头，换个关键词试试。</p>";
  for (const [name, items] of ordered) {
    const group = document.createElement("details");
    group.className = "scene-group";
    group.dataset.name = name;
    group.innerHTML =
      "<summary>" + esc(name) + "<span>" + items.length + "</span></summary>";
    if (grouping === "episode") items.sort(byTime);
    group.fill = () => {
      if (group.childElementCount > 1) return;
      const fragment = document.createDocumentFragment();
      for (const p of items) {
        const row = document.createElement("button");
        row.className = "row scene-row";
        row.dataset.key = p.key;
        row.innerHTML = sceneContent(
          p,
          grouping === "place" ? p.mark : place(p),
        );
        row.onclick = () => selectFromList(p, items);
        fragment.append(pointEntry(row, p));
      }
      group.append(fragment);
    };
    if (grouping === "place") {
      group.querySelector("summary").onclick = (e) => {
        if (group.open && !group.classList.contains("focused"))
          e.preventDefault();
        if (!group.open || !group.classList.contains("focused"))
          showExtent(items, {group});
      };
    }
    group.ontoggle = () => {
      if (group.open) group.fill();
      updateCollapseButton();
    };
    list.append(group);
    if (ordered[0][0] === name) {
      group.open = true;
      group.fill();
    }
  }
  if (current && filter) highlightScene(current, false);
  updateCollapseButton();
}
function highlightScene(p, reveal = true) {
  const list = $("list");
  list.querySelector(".selected")?.classList.remove("selected");
  if (!filter || !p) return;
  const group = [...list.querySelectorAll("details")].find(
    (g) => g.dataset.name === groupName(p),
  );
  if (group) {
    group.open = true;
    group.fill();
    const row = [...group.querySelectorAll(".scene-row")].find(
      (r) => r.dataset.key === p.key,
    );
    if (row) {
      row.classList.add("selected");
      if (reveal)
        requestAnimationFrame(() => {
          if (p !== current || !row.isConnected) return;
          const y =
            row.getBoundingClientRect().top - list.getBoundingClientRect().top;
          if (y < 40 || y + row.offsetHeight > list.clientHeight)
            list.scrollTo({
              top: list.scrollTop + y - Math.max(40, (list.clientHeight - row.offsetHeight) / 2),
              behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
            });
        });
      return;
    }
  }
  if (reveal && $("q").value) {
    $("q").value = "";
    renderScenes();
    highlightScene(p);
  }
}
function captureSceneView() {
  const list = $("list");
  return {
    scroll: list.scrollTop,
    q: $("q").value,
    grouping,
    focused: list.querySelector("details.focused")?.dataset.name,
    open: [...list.querySelectorAll("details[open]")].map(
      (g) => g.dataset.name,
    ),
    folded: document.querySelector("aside").classList.contains("fold"),
  };
}
function restoreScene() {
  const v = sceneView;
  closeCard();
  if (!v) return;
  fold(v.folded);
  grouping = v.grouping;
  $("q").value = v.q;
  if (filter) {
    workPanel();
    renderScenes();
    for (const g of $("list").querySelectorAll("details")) {
      g.open = v.open.includes(g.dataset.name);
      g.classList.toggle("focused", g.dataset.name === v.focused);
      if (g.open) g.fill();
    }
  }
  $("list").scrollTop = v.scroll;
  requestAnimationFrame(() => {
    if (current) return;
    map.resize();
    layoutScenes();
    $("list").scrollTop = v.scroll;
  });
}
function backToResults() {
  const prev = returnSearch;
  returnSearch = null;
  switchMode("explore");
  if (prev) {
    $("q").value = prev.q;
    limit = prev.limit;
    list();
    $("list").scrollTop = prev.scroll;
  }
}
