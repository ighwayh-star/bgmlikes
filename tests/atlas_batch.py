"""Run the same guest journey settings in independent Chromium shards."""
import argparse
import json
import subprocess
import sys
from pathlib import Path

from atlas_regression import ROOT, save, summarize


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--site")
    parser.add_argument("--walk",type=int)
    parser.add_argument("--workers", type=int, default=4, choices=range(1, 9))
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--long-walk", action="store_true")
    args = parser.parse_args()
    root = args.out
    root.mkdir(parents=True, exist_ok=False)
    options = ["--retry", "--taxi"]
    if args.walk:
        options.extend(["--walk",str(args.walk)])
    if args.site:
        options.extend(["--site",args.site])
    if args.long_walk:
        options.append("--long-walk")
    if args.baseline:
        options.extend(["--baseline", str(args.baseline)])
        expected = json.loads(args.baseline.read_text(encoding="utf8"))["cases"]
        args.workers = min(args.workers, len(expected))
    else:
        options.extend(["--random", "100", "--only", "random-"])
        expected = None
    children = []
    for shard in range(args.workers):
        command = [sys.executable, "-X", "utf8", str(ROOT/"tests/atlas_regression.py"),
                   *options, "--shards", str(args.workers), "--shard", str(shard),
                   "--out", str(root/str(shard))]
        with (root/f"{shard}.log").open("w", encoding="utf8") as log:
            children.append(subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT))
    codes = [child.wait() for child in children]
    parts = [json.loads((root/str(i)/"report.json").read_text(encoding="utf8"))
             for i in range(args.workers)]
    merged = parts[0].copy()
    for field in ("cases", "results"):
        merged[field] = dict(sorted((k, v) for part in parts for k, v in part[field].items()))
    if (expected is not None and expected != merged["cases"]) or (
            expected is None and len(merged["cases"]) != 100):
        raise RuntimeError("The sample does not match the requested cases")
    if merged["cases"].keys() != merged["results"].keys():
        raise RuntimeError("Missing test results")
    save(root/"report.json", merged)
    summarize(root, merged["results"])
    initial = root/"default"
    initial.mkdir()
    merged["results"] = {k: dict(v.get("initial", v), errors=v["errors"])
                         for k, v in merged["results"].items()}
    save(initial/"report.json", merged)
    summarize(initial, merged["results"])
    return int(any(codes))


if __name__ == "__main__":
    raise SystemExit(main())
