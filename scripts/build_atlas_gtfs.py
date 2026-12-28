"""Build reviewed municipal bus snapshots. No ODPT restricted data."""
import argparse
import csv
from datetime import datetime, timedelta, timezone
import io
import json
from pathlib import Path
import tempfile
import subprocess
import sys
import zipfile

import httpx

ROOT = Path(__file__).resolve().parents[1]
RAIL_URL = "https://api-public.odpt.org/api/v4/files/Toei/data/Toei-Train-GTFS.zip"
FEEDS = {
    "toei": ("Toei", "Train", "東京都交通局", "CC BY 4.0", "都営地下鉄・都電・日暮里舎人ライナー"),
    "tachikawa": ("tachikawacity", "kururinbus", "立川市", "CC BY 4.0", "くるりんバス"),
    "kunikko": ("kunitachicity", "kunikko", "国立市", "CC0 1.0", "くにっこ"),
    "aoyagikko": ("kunitachicity", "aoyagikko", "国立市", "CC BY 4.0", "あおやぎっこ"),
    "akishima": ("akishimacity", "Abus", "昭島市", "CC0 1.0", "Aバス"),
    "arakawa": ("arakawacity", "sakura", "荒川区", "CC BY 4.0", "さくら"),
    "katsushika": ("katsushikacity", "sakura", "葛飾区", "CC BY 4.0", "さくら"),
}


def url(key):
    if key == "toei":
        return RAIL_URL
    org, feed, *_ = FEEDS[key]
    return f"https://api.gtfs-data.jp/v2/organizations/{org}/feeds/{feed}/files/feed.zip"


def day(value):
    return datetime.strptime(value, "%Y%m%d").date()


def minute(value, rail=False):
    h, m, s = map(int, value.split(":"))
    if not (0 <= h < (30 if rail else 24) and 0 <= m < 60 and (s == 0 or (rail and s == 30))):
        raise ValueError("This feed requires sub-minute or overnight routing")
    return 60*h + m + s/60 if s else 60*h + m


def compile_feed(raw, key="tachikawa"):
    org, feed, publisher, license_name, title = FEEDS[key]
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if sum(i.file_size for i in archive.infolist()) > 32*1024*1024:
            raise ValueError("Unexpected feed size")

        def rows(table):
            with archive.open(table+".txt") as stream:
                return list(csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig")))

        info, = rows("feed_info")
        start, end = day(info["feed_start_date"]), day(info["feed_end_date"])
        if info["feed_publisher_name"] != publisher or not 0 <= (end-start).days <= 740:
            raise ValueError("Unexpected publisher or calendar")
        fares = rows("fare_attributes") if "fare_attributes.txt" in archive.namelist() else []
        fare = fares[0] if fares else None
        routes = rows("routes")
        names = {r["route_id"]:r["route_long_name"] for r in routes}
        rules = rows("fare_rules") if "fare_rules.txt" in archive.namelist() else []
        rail = key == "toei"
        extra = {}
        if rail:
            if any(r["route_type"] not in ("0","1","2") for r in routes) or not rules:
                raise ValueError("Unexpected railway or fare table")
            prices = {r["fare_id"]: int(r["price"]) for r in fares if r["currency_type"]=="JPY"}
            pairs = {}
            for r in rules:
                if r["route_id"] or r["contains_id"] or not r["origin_id"] or not r["destination_id"]:
                    raise ValueError("Unsupported zonal fare")
                pairs[r["origin_id"] + "/" + r["destination_id"]] = prices[r["fare_id"]]
            extra = dict(mode="train", prices=pairs, zones=[r["zone_id"] for r in rows("stops")])
            fare = None
        else:
            if any(r["route_type"] != "3" for r in routes) or (not fare and (rules or key != "akishima")):
                raise ValueError("Unexpected route type or missing fare")
            if fare and (len(fares) != 1 or fare["currency_type"] != "JPY" or fare["transfers"] != "0"
                    or (rules and {r["route_id"] for r in rules} not in (set(names), {""}))
                    or any(r["fare_id"] != fare["fare_id"] or r.get("origin_id") or r.get("destination_id")
                           or r.get("contains_id") for r in rules)):
                raise ValueError("Only flat single-ride bus fares are supported")
        services = rows("calendar")
        masks = {r["service_id"]:1 << i for i,r in enumerate(services)}
        if len(masks)>30:
            raise ValueError("Too many services")
        days = [0]*((end-start).days+1)
        weekdays = "monday tuesday wednesday thursday friday saturday sunday".split()
        for r in services:
            first, last = day(r["start_date"]), day(r["end_date"])
            for i in range(len(days)):
                d = start + timedelta(days=i)
                if first <= d <= last and r[weekdays[d.weekday()]] == "1":
                    days[i] |= masks[r["service_id"]]
        for r in (rows("calendar_dates") if "calendar_dates.txt" in archive.namelist() else []):
            i = (day(r["date"])-start).days
            if 0 <= i < len(days):
                bit = masks[r["service_id"]]
                days[i] = days[i] | bit if r["exception_type"] == "1" else days[i] & ~bit
        stops, indices = [], {}
        for s in rows("stops"):
            indices[s["stop_id"]] = len(stops)
            stops.append([float(s["stop_lat"]),float(s["stop_lon"]),s["stop_name"]])
        trips = {t["trip_id"]:[masks[t["service_id"]], names[t["route_id"]], t["trip_headsign"], []]
                 for t in rows("trips")}
        for s in rows("stop_times"):
            if rail and not s["arrival_time"] and not s["departure_time"] and s["pickup_type"] == s["drop_off_type"] == "1":
                continue
            trips[s["trip_id"]][3].append([int(s["stop_sequence"]), indices[s["stop_id"]],
                minute(s["arrival_time"], rail), minute(s["departure_time"], rail),
                int(s.get("pickup_type") or 0),int(s.get("drop_off_type") or 0)])
        for _,_,_,calls in trips.values():
            calls.sort()
            if (len(calls)<2 or any(a[3]>b[2] for a,b in zip(calls,calls[1:]))
                    or any(a[2]>a[3] for a in calls)):
                raise ValueError("Invalid sequence")
        if not any(days) or not trips or not stops or any(t in archive.namelist() and rows(t[:-4]) for t in ("transfers.txt","frequencies.txt")):
            raise ValueError("Empty feed or unsupported transfer rules")
        return dict(schema=1, id=key, publisher=publisher + ("・公共交通オープンデータ協議会" if rail else ""), source=url(key), license=license_name,
                    title=title, **extra, credit="https://ckan.odpt.org/dataset/train-toei" if rail else f"https://gtfs-data.jp/search?target_feed={org}*{feed}",
                    version=info["feed_version"], start=start.isoformat(), end=end.isoformat(),
                    fare=int(fare["price"]) if fare else None, days=days, stops=stops, trips=list(trips.values()))


def today():
    return datetime.now(timezone(timedelta(hours=9))).date().isoformat()


def check_dates(data):
    if not data["start"] <= today() <= data["end"]:
        raise ValueError("Not current in Japan: " + data["start"] + " to " + data["end"])
    remaining = (datetime.fromisoformat(data["end"]) - datetime.fromisoformat(today())).days
    if remaining <= 14:
        print(data["id"], "expires in", remaining, "days, refresh soon")


def download(key, catalog):
    org, feed, _, license_name, _ = FEEDS[key]
    entry = catalog.get((org, feed))
    if key != "toei" and (not entry or entry["feed_license"] != license_name or entry["feed_is_discontinued"]):
        raise ValueError("Publisher listing or license changed, review before updating")
    response = httpx.get(url(key), follow_redirects=True, timeout=45)
    return response.raise_for_status().content


def refresh(key, raw):
    output = ROOT / "web" / f"{key}.gtfs.json"
    feed = compile_feed(raw, key)
    check_dates(feed)
    if output.exists():
        previous = json.loads(output.read_bytes())
        if previous["end"] > feed["end"]:
            raise ValueError("Refusing to replace a newer snapshot")
        if previous == feed:
            return feed
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as temp:
        temp.write(json.dumps(feed, ensure_ascii=False, separators=(",", ":")).encode())
    Path(temp.name).replace(output)
    output.chmod(0o644)
    return feed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--feed", choices=FEEDS, default="tachikawa")
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--zip", type=Path)
    options.add_argument("--all", action="store_true")
    options.add_argument("--directory", type=Path, help="Build all from local archives")
    options.add_argument("--check", action="store_true", help="Check all installed dates without downloading")
    args = parser.parse_args()
    catalog = {}
    if not (args.directory or args.zip or args.check or (args.feed=="toei" and not args.all)):
        try:
            response = httpx.get("https://api.gtfs-data.jp/v2/feeds", timeout=45)
            entries = response.raise_for_status().json()["body"]
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            print("Community feed catalog unavailable:", exc)
            entries = []
        catalog = {(i["organization_id"], i["feed_id"]): i for i in entries}
    failed = []
    for key in FEEDS if args.all or args.directory or args.check else [args.feed]:
        org, feed, *_ = FEEDS[key]
        try:
            if args.check:
                data = json.loads((ROOT / "web" / f"{key}.gtfs.json").read_bytes())
                check_dates(data)
            else:
                filename = key+".zip" if key in ("tachikawa","toei") else org + feed + ".zip"
                path = args.directory / filename if args.directory else args.zip
                data = refresh(key, path.read_bytes() if path else download(key, catalog))
            print(key, data["start"], data["end"], len(data["stops"]), "stops", len(data["trips"]), "trips")
        except Exception as exc:
            print(key, repr(exc))
            failed.append(key)
    if args.check:
        for key in ("toeibus", "railguide"):
            try:
                data = json.loads((ROOT / "web" / f"{key}.gtfs.json").read_bytes())
                if key == "toeibus":
                    check_dates(data)
                    print(key, data["start"], data["end"], sum(len(p[4]) for p in data["patterns"]), "trips")
                else:
                    print(key, data["version"], len(data["lines"]), "estimated lines")
            except Exception as exc:
                print(key, repr(exc))
                failed.append(key)
    elif args.all or args.directory:
        for source in ("bus","rail"):
            if source=="rail" and not args.directory and (ROOT/"web/railguide.gtfs.json").exists():
                continue  # Fixed annual MLIT edition, not a daily timetable.
            cmd=[sys.executable, str(ROOT/"scripts/build_tokyo_network.py"), source]
            if args.directory:
                cmd.extend(["--zip", str(args.directory / (source+"-full.zip"))])
            if subprocess.run(cmd).returncode:
                failed.append(source)
    if failed:
        raise SystemExit("Failed: " + ", ".join(failed))


if __name__ == "__main__":
    main()
