"""Compare paired route reports, retaining the first plan and the accepted retries."""
import argparse
import csv
import json
import math
from pathlib import Path
from statistics import median


def load(path):
    report = json.loads(path.read_text(encoding="utf8"))
    if report["cases"].keys() != report["results"].keys():
        raise ValueError("Incomplete run")
    for key, row in report["results"].items():
        if row.get("error") or row["errors"]:
            raise ValueError(f"Review browser errors in {key}")
        for plan in [row, row["initial"]]:
            ids = sorted(i for s in plan["stops"] for i in s["ids"] if not i.startswith("gateway/"))
            if ids != sorted(report["cases"][key]) or sum(l["gap"] for l in plan["legs"]) != plan["gaps"]:
                raise ValueError(f"Inconsistent sample {key}")
    return report


def metrics(rows):
    legs = [l for r in rows for l in r["legs"]]
    missing = sum(l["gap"] for l in legs)
    times = sorted(r["seconds"] for r in rows)
    return (f"{sum(r['gaps']==0 for r in rows)}/{len(rows)}|{missing}/{len(legs)}|"
            f"{1-missing/len(legs):.2%}|{median(times):.2f}|{times[math.ceil(len(times)*.95)-1]:.2f}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    args = parser.parse_args()
    a, b = load(args.before), load(args.after)
    if a["cases"] != b["cases"]:
        raise ValueError("Different samples")
    out = args.after.parent
    lines = ["# 全国随机行程对照", "", f"随机种子 {a['seed']}，共 {len(a['cases'])} 组，"
             f"合计 {sum(map(len,a['cases'].values()))} 个选点。每组先记录默认规划，再按页面可用选项尝试重算。",
             "完整组仅表示每段都有候选，仍可能超时或需要用户确认。分天时新增的过夜换乘点计入总路段。"
             "估算路线未核实实时运营、余票和道路通行权。耗时包含页面加载，单位为秒。", "",
             "|阶段|无缺段组数|缺段数|路段覆盖率|中位耗时|P95|","|---|---:|---:|---:|---:|---:|"]
    for label, report in [("旧版",a),("合并版",b)]:
        rows = list(report["results"].values())
        lines += [f"|{label}默认|{metrics([r['initial'] for r in rows])}|",
                  f"|{label}重试后|{metrics(rows)}|"]
    deltas = []
    with (out/"groups.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["样本","日期","点数","旧默认缺段","新默认缺段","旧重试缺段","新重试缺段","新重试待确认段","新重试独立参考段","选点"])
        for k, ids in a["cases"].items():
            x,y = a["results"][k], b["results"][k]
            for field in ("date","begin","finish","limit","stay","preset","from","to","engine","radius"):
                if x["config"].get(field) != y["config"].get(field):
                    raise ValueError(f"Different {field} in {k}")
            deltas.append(y["gaps"]-x["gaps"])
            writer.writerow([k,y["config"]["date"],len(ids),x["initial"]["gaps"],y["initial"]["gaps"],
                             x["gaps"],y["gaps"],sum(bool(l.get("confirm")) for l in y["legs"]),
                             sum(l["reference"] for l in y["legs"])," ".join(ids)])
    legs = [(k,l) for k,r in b["results"].items() for l in r["legs"]]
    with (out/"missing.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["样本","起点ID","起点","终点ID","终点","原因","已找到的前段"])
        for k,l in legs:
            if not l["gap"]:
                continue
            partial = (l.get("diagnostic") or {}).get("partial",{})
            writer.writerow([k," ".join(l["start"]["ids"]),l["start"]["name"]," ".join(l["end"]["ids"]),
                             l["end"]["name"],l["reason"]," / ".join(r["name"] for r in partial.get("rides",[]))])
    lines.extend(["",f"重试后，缺段减少 {sum(d<0 for d in deltas)} 组，持平 {deltas.count(0)} 组，增加 {sum(d>0 for d in deltas)} 组。",
                  f"候选中有 {sum(bool(l.get('confirm')) for _,l in legs)} 段需要核对特殊交通或放宽条件，"
                  f"{sum(l['reference'] for _,l in legs)} 段在前段缺失后独立估算，两项有重叠。",
                  "逐组差异见 groups.csv，剩余缺段见 missing.csv，原始数据见 report.json。"])
    (out/"comparison.md").write_text("\n".join(lines)+"\n",encoding="utf8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
