"""Replay directed station walks from a planner report against a running local site."""
import argparse
import csv
import json
import math
from pathlib import Path

from playwright.sync_api import sync_playwright


def samples(report):
    for key, group in report["results"].items():
        for leg in group["legs"]:
            info = leg.get("diagnostic") or {}
            if not leg["gap"] or info.get("season"):
                continue
            for side, endpoint in [("origin","start"), ("destination","end")]:
                station = (info.get(side) or {}).get("nearest")
                if not station or station["meters"] <= 1600:
                    continue
                coords = [leg[endpoint]["geo"], station["geo"]]
                if side == "destination":
                    coords.reverse()
                yield [key, side, station["name"], station["meters"], *coords]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--site", default="http://127.0.0.1:8793")
    parser.add_argument("--minutes", default=60, type=int)
    args = parser.parse_args()
    rows = list(samples(json.loads(args.report.read_bytes())))
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        page = browser.new_page()
        page.goto(args.site.rstrip("/")+"/atlas/japan",wait_until="domcontentloaded")
        results = page.evaluate("""async ([rows,limit])=>{
          const w=new Worker("/atlas-japan/atlas-walk.js");
          const results=[];
          for(const [id,side,name,d,a,b] of rows){
            if(d>limit*80){results.push({failure:"distance"});continue;}
            const data=await new Promise((resolve,reject)=>{
              const timer=setTimeout(()=>reject(Error("walking timeout "+id)),30000);
              w.onerror=()=>reject(Error("worker error "+id));
              w.onmessage=({data})=>{clearTimeout(timer);resolve(data)};
              w.postMessage({a,b,id});
            });
            if(data.unavailable)throw Error("unavailable "+id);
            const {meters,source}=data.result||{};
            results.push({meters,source:source || (data.diagnostic.independent?"osm":"tiles"),
              failure:data.diagnostic.failure});
          }
          w.terminate();
          return results;
        }""", [rows,args.minutes])
        browser.close()
    args.out.parent.mkdir(exist_ok=True, parents=True)
    with args.out.open("w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.writer(stream)
        writer.writerow(["样本","方向","站点","直线米","起点","终点","数据源","沿路米","分钟","结论"])
        for row, result in zip(rows,results,strict=True):
            m = result.get("meters")
            minutes = math.ceil(m/80) if m else None
            state = result.get("failure") or ("超时" if minutes>args.minutes else "步行可达")
            writer.writerow(row+[result.get("source"),m,minutes,state])
    print(len(rows), "samples", sum(bool(r.get("meters")) for r in results), "paths",
          sum((r.get("meters") or float("inf"))<=args.minutes*80 for r in results), "within budget")


if __name__ == "__main__":
    main()
