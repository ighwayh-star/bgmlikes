"""Replay guest itineraries against the real Japan map. Run from the repository root."""
import argparse
import csv
import json
import math
from statistics import median
import random
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = json.loads(Path(__file__).with_name("atlas_cases.json").read_text(encoding="utf8"))
URL = "http://127.0.0.1:8793"


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf8")
    tmp.replace(path)


def sample(points, seed, count):
    # Use the national transit pack's occupied cells, excluding other countries.
    zones = json.loads((ROOT / "web/japan-transit/index.json").read_text(encoding="utf8"))
    cells = {c for z in zones.values() for c in z["cells"]}
    pool = sorted(k for k, (x, y) in points if int(x*5)*1000+int(y*5) in cells)
    rng = random.Random(seed)
    return {f"random-{i+1:03}": rng.sample(pool, rng.randint(5, 10)) for i in range(count)}


def open_map(page, site):
    page.goto(site.rstrip("/")+"/atlas/japan", wait_until="domcontentloaded")
    page.wait_for_function("ready && map.hits.length")


def snapshot(page):
    return page.evaluate("""()=>{
      const plan=map.itinerary;
      const stops=plan.legs.map(l=>({ids:l.a.gateway?["gateway/"+l.a.id]:l.a.items.map(p=>p.key),name:l.a.label,geo:l.a.geo}));
      const legs=plan.legs.filter(l=>l.b).map((l,i)=>({
        start:stops[i],end:stops[i+1],gap:!!l.gap,reason:l.reason||"",
        continuous:Math.max(0,...(l.route?.steps||[]).reduce((values,s)=>{
          const last=values.at(-1)||0;
          values.push(s.mode==="walk"?last+(Date.parse(s.end)-Date.parse(s.start))/60000:0);
          return values;
        },[]),l.route?.mode==="walk"?l.route.walk:0),
        cost:l.route?.cost, alternatives:l.alternatives?.length, waitBefore:l.waitBefore,
        minutes:l.route?.minutes, walk:l.route?.walk, mode:l.route?.mode,
        diagnostic:l.diagnostic,taxiBudget:l.route?.taxiBudget,
        confirm:!!l.confirm,estimated:!!l.route?.estimated,day:l.resumeDay,reference:!!l.reference,
        lines:(l.route?.steps||[]).map(s=>s.name).filter(Boolean)
      }));
      return {stops,legs,gaps:plan.gaps,preset:plan.preset,
        warnings:[...document.querySelectorAll('#rpResults .rp-warning')].map(e=>e.textContent.trim()).filter(Boolean)};
    }""")


def run(page, ids, overnight, args, replay_date=None):
    page.evaluate("""async ids=>{
      const points=ids.map(k=>byId.get(k));
      if(points.some(p=>!p)) throw Error("Missing IDs: "+ids.filter(k=>!byId.has(k)));
      trip().ids=ids;
      await loadDetails(points.map(p=>p.w));
      switchMode('route');planner.open();
    }""", ids)
    page.wait_for_function("document.querySelector('[name=transit]')?.checked")
    page.evaluate("""([overnight,limit,date])=>{
      const form=document.querySelector('[name=transit]').form.elements;
      if(date) {
        // Historical replay only. Keep the original service day across Japan midnight.
        form.date.min=date;
        form.date.value=date;
      }
      form.multiDay.checked=overnight;
      if (limit != null) form.limit.value=limit;
    }""", [overnight, args.walk, replay_date])
    config = page.evaluate("""()=>Object.fromEntries(new FormData(document.querySelector('[name=transit]').form))""")
    started = time.monotonic()
    page.click(".rp-go")
    page.wait_for_selector("#rpResults")
    initial_seconds = round(time.monotonic()-started,2)
    initial = snapshot(page)
    initial["plan_seconds"] = initial_seconds
    initial["config"] = config.copy()
    if not initial["legs"] or sum(l["gap"] for l in initial["legs"]) != initial["gaps"]:
        raise ValueError("Inconsistent initial plan")
    if args.retry or args.taxi or args.long_walk:
        actions = ["days","both","walk"] if args.retry else []
        if args.long_walk:
            actions.extend(["45","60"])
        if args.taxi:
            actions.append("taxi")
        for field in actions:
            if field=="walk" and config.get("retry_both"):
                continue
            selector = f"[data-retry-{field}]"
            if field.isdigit():
                selector = f'[data-retry-long="{field}"]'
                if page.locator(selector).count():
                    page.locator(".rp-retry details").evaluate("d=>d.open=true")
                elif page.locator("[data-retry-walk]").count() and field in page.locator("[data-retry-walk]").inner_text():
                    selector="[data-retry-walk]"
            if not page.locator(selector).count():
                continue
            before = page.evaluate("map.itinerary.gaps")
            page.click(selector)
            page.wait_for_function("s=>!document.querySelector(s)?.disabled",arg=selector)
            if page.evaluate("map.itinerary.gaps") < before:
                config["retry_"+field] = True
                if field=="both":
                    config.update(retry_days=True,retry_walk=True)
    result = snapshot(page)
    result["initial"] = initial
    result["plan_seconds"] = round(time.monotonic()-started,2)
    result["config"] = config
    if sorted(k for s in result["stops"] for k in s["ids"] if not k.startswith("gateway/")) != sorted(ids):
        raise ValueError("Missing or duplicated stops")
    legs = result["legs"]
    if not legs or len(legs) != len(result["stops"])-1 or sum(l["gap"] for l in legs) != result["gaps"]:
        raise ValueError("Inconsistent route result")
    limit = int(config["limit"])
    if config.get("retry_walk"):
        limit = 30 if limit<30 else 45 if limit<45 else 60
    if config.get("retry_60"):
        limit = 60
    elif config.get("retry_45"):
        limit = 45
    if any(l["continuous"] > int(config.get("singleWalk") or limit) for l in legs if not l["gap"]):
        raise ValueError("Continuous walk exceeds budget")
    if any(l.get("walk",0) > limit for l in legs if l.get("mode")=="transit"):
        raise ValueError("Transit exceeds walking budget")
    if any(not l["gap"] and (l.get("minutes") is None or l.get("mode")=="manual") for l in legs):
        raise ValueError("Invalid route")
    return result


def edges(result):
    return {(l["start"]["ids"][0], l["end"]["ids"][0]) for l in result["legs"] if l["gap"]}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--site", default=URL)
    ap.add_argument("--random", type=int, default=0, help="additional nationwide groups")
    ap.add_argument("--seed", type=int, default=20261230)
    ap.add_argument("--only", help="case prefix, e.g. pair- or random-")
    ap.add_argument("--baseline", type=Path, help="replay and compare a previous report.json")
    ap.add_argument("--walk", type=int, help="override the page walking limit in minutes")
    ap.add_argument("--long-walk", action="store_true", help="explicitly try up to 45 and 60 minutes walking")
    ap.add_argument("--taxi", action="store_true", help="try taxi access on remaining gaps")
    ap.add_argument("--retry", action="store_true", help="try next day, then a larger walk budget via UI")
    ap.add_argument("--strict", action="store_true", help="fail on any gap")
    ap.add_argument("--out", type=Path, default=ROOT/"route-reports"/datetime.now().strftime("%Y%m%d-%H%M%S"))
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    args = ap.parse_args()
    if not 0 <= args.shard < args.shards:
        ap.error("invalid shard")
    if args.random < 0 or (args.walk is not None and not 1 <= args.walk <= 300):
        ap.error("Expected non-negative group count and 1–300 walking minutes")
    old = json.loads(args.baseline.read_text(encoding="utf8")) if args.baseline else {}
    cases = dict(old.get("cases", FIXTURE["cases"]))
    if args.baseline and args.random:
        ap.error("baseline already contains the exact sample")
    folder = args.out
    folder.mkdir(parents=True, exist_ok=False)
    print(folder, flush=True)
    results = {}
    failed = False
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
        context = browser.new_context(viewport={"width":1360,"height":880})
        context.set_default_timeout(120000)
        if args.random:
            page = context.new_page()
            open_map(page,args.site)
            points = page.evaluate("()=>Array.from(byId,([k,p])=>[k,p.geo])")
            cases.update(sample(points,args.seed,args.random))
            page.close()
        if args.only:
            cases = {k:v for k,v in cases.items() if k.startswith(args.only)}
        cases = dict(list(cases.items())[args.shard::args.shards])
        if not cases:
            ap.error("No matching test cases")
        report = dict(started=datetime.now().isoformat(),site=args.site,seed=old.get("seed",args.seed),cases=cases,results=results)
        save(folder/"report.json", report)
        for key, ids in cases.items():
            page = context.new_page()
            errors = []
            page.on("pageerror",lambda e:errors.append(str(e).split("?")[0][:200]))
            page.on("response",lambda r:errors.append([r.status,urlsplit(r.url).path])
                    if r.status>=400 and r.request.resource_type in ("fetch","xhr") else None)
            start = time.monotonic()
            row = results[key] = dict(errors=errors)
            try:
                open_map(page,args.site)
                date = old.get("results",{}).get(key,{}).get("config",{}).get("date")
                row.update(run(page,ids,key=="overnight",args,date))
                row["initial"]["seconds"] = round(row["initial"]["plan_seconds"] + time.monotonic()-start-row["plan_seconds"],2)
                previous = old.get("results",{}).get(key)
                if previous and "legs" in previous:
                    known = edges(previous)
                elif key.startswith(("group-","pair-")):
                    known = {tuple(e) for e in FIXTURE["known_gaps"] if set(e)<=set(ids)}
                    if key.startswith("group-"):
                        known.update(tuple(e) for e in FIXTURE["evening_gaps"] if set(e)<=set(ids))
                else:
                    known = set()
                gaps = edges(row)
                check = bool(previous) or not key.startswith("random-")
                row["new_gaps"] = sorted(gaps-known) if check else []
                row["restored"] = sorted(known & {(l["start"]["ids"][0],l["end"]["ids"][0])
                                                  for l in row["legs"] if not l["gap"]})
                if previous and "legs" in previous:
                    row["settings_changed"] = [k for k,v in previous.get("config",{}).items()
                                               if row["config"].get(k)!=v]
                    row["gap_delta"] = row["gaps"]-previous["gaps"]
                    row["order_changed"] = [s["ids"] for s in previous["stops"]] != [s["ids"] for s in row["stops"]]
                failed |= bool((args.strict and gaps) or (check and row["new_gaps"]))
            except Exception as exc:
                row["error"] = str(exc)[:500]
                failed = True
            finally:
                page.close()
                row["seconds"] = round(time.monotonic()-start,2)
                failed |= bool(errors)
                save(folder/"report.json",report)
                print(key,row.get("error",row.get("gaps")),row["seconds"],errors[:2],flush=True)
        browser.close()
    summarize(folder,results)
    return int(failed)


def summarize(folder, results):
    with (folder/"legs.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["样本","顺序","起点ID","起点","终点ID","终点","估算分钟","缺失原因","前段缺失","线路"])
        for key,r in results.items():
            for i,l in enumerate(r.get("legs",[]),1):
                a,b = l["start"],l["end"]
                w.writerow([key,i," ".join(a["ids"]),a["name"]," ".join(b["ids"]),b["name"],
                            l.get("minutes"),l["reason"],l["reference"]," / ".join(l["lines"])])
    lines = ["# 巡礼路线回归结果","","|样本|完成组数/总组数|不完整组数|缺失段/总段|路段覆盖率|端到端中位数 / P95|",
             "|---|---|---|---|---|---|"]
    for prefix in ("group","pair","overnight","random"):
        rows = [r for k,r in results.items() if k.startswith(prefix)]
        if not rows:
            continue
        ok = [r for r in rows if "legs" in r and not r.get("error")]
        total = sum(len(r["legs"]) for r in ok)
        missing = sum(r["gaps"] for r in ok)
        rate = f"{1-missing/total:.2%}" if total else "—"
        times = sorted(r["seconds"] for r in ok)
        elapsed = f"{median(times):.2f}s / {times[math.ceil(.95*len(times))-1]:.2f}s" if times else "—"
        lines.append(f"|{prefix}|{len(ok)}/{len(rows)}|{sum(bool(r['gaps']) for r in ok)}|{missing}/{total}|{rate}|{elapsed}|")
    lines.extend(["","## 异常与缺失路段",""])
    for k,r in results.items():
        if r.get("settings_changed"):
            lines.append(f"- {k} 规划参数变化 {r['settings_changed']}")
        if r.get("order_changed"):
            lines.append(f"- {k} 规划顺序有变化")
        for label, pairs in [("新增缺失",r.get("new_gaps",[])),("恢复",r.get("restored",[]))]:
            for a,b in pairs:
                lines.append(f"- {k} **{label}** {a} → {b}")
        if r.get("error") or r["errors"]:
            lines.append(f"- {k} 执行异常 {r.get('error','')} {r['errors']}")
        for l in r.get("legs",[]):
            if l["gap"]:
                lines.append(f"- {k} {l['start']['name']} → {l['end']['name']} · {l['reason']}")
    (folder/"summary.md").write_text("\n".join(lines),encoding="utf8")
    print("\n".join(lines[:8]))


if __name__ == "__main__":
    raise SystemExit(main())
