"""Compile public Toei bus schedules and a separate, opt-in rail topology."""
from collections import defaultdict
import argparse
import csv
from datetime import timedelta
import io
import json
from pathlib import Path
import tempfile
import urllib.request
import zipfile

from build_atlas_gtfs import ROOT, day, check_dates, minute

BUS_URL = "https://api-public.odpt.org/api/v4/files/Toei/data/ToeiBus-GTFS.zip"
RAIL_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip"


def compile_bus(z):
    def rows(name):
        with z.open(name+".txt") as stream:
            yield from csv.DictReader(io.TextIOWrapper(stream,encoding="utf-8-sig"))

    info, = rows("feed_info")
    start,end = day(info["feed_start_date"]),day(info["feed_end_date"])
    if info["feed_publisher_name"]!="東京都交通局" or not 0<(end-start).days<1500:
        raise ValueError("Unexpected bus publication")
    calendars={}
    for r in rows("calendar"):
        first,last=day(r["start_date"]),day(r["end_date"])
        days="monday tuesday wednesday thursday friday saturday sunday".split()
        calendars[r["service_id"]]=[int(first<=d<=last and r[days[d.weekday()]]=="1")
            for d in (start+timedelta(days=i) for i in range((end-start).days+1))]
    for r in rows("calendar_dates"):
        i=(day(r["date"])-start).days
        if 0<=i<=(end-start).days:
            calendars.setdefault(r["service_id"],[0]*((end-start).days+1))[i]=int(r["exception_type"]=="1")
    services=list(calendars)
    stops={r["stop_id"]:[float(r["stop_lat"]),float(r["stop_lon"]),r["stop_name"]] for r in rows("stops")}
    indices={}
    routes={r["route_id"]:r["route_short_name"] for r in rows("routes") if r["route_type"]=="3"}
    fares={r["fare_id"]:int(r["price"]) for r in rows("fare_attributes") if r["currency_type"]=="JPY"}
    flat, pairs={},{}
    for r in rows("fare_rules"):
        route=r["route_id"]
        if r["contains_id"]:
            raise ValueError("Unexpected fare constraint")
        if r["origin_id"] or r["destination_id"]:
            pairs[route,r["origin_id"],r["destination_id"]]=fares[r["fare_id"]]
        else:
            flat[route]=fares[r["fare_id"]]
    trips={r["trip_id"]:(r["route_id"],r["trip_headsign"],services.index(r["service_id"]),[])
           for r in rows("trips")}
    for r in rows("stop_times"):
        if r["pickup_type"]==r["drop_off_type"]=="1":
            continue
        sid=r["stop_id"]
        idx=indices.setdefault(sid,len(indices))
        trips[r["trip_id"]][3].append((int(r["stop_sequence"]),idx,minute(r["arrival_time"],True),
            minute(r["departure_time"],True),int(r["pickup_type"] or 0),int(r["drop_off_type"] or 0)))
    # One stop pattern and relative timetable per group. Repeated services
    # only need a sorted list of first departure times.
    patterns=defaultdict(list)
    for route,head,service,calls in trips.values():
        calls.sort()
        if len(calls)<2 or any(a[3]>b[2] for a,b in zip(calls,calls[1:])):
            raise ValueError("Invalid stop sequence")
        base=calls[0][2]
        offsets=tuple((idx,a-base,b-base,p,q) for _,idx,a,b,p,q in calls)
        patterns[route,head,service,offsets].append(base)
    costs={f"{k}/{indices[a]}/{indices[b]}":v for (k,a,b),v in pairs.items() if a in indices and b in indices}
    return dict(schema=1,id="toeibus",title="都営バス",publisher="東京都交通局・公共交通オープンデータ協議会",
        credit="https://ckan.odpt.org/dataset/b_bus_gtfs_jp-toei",license="CC BY 4.0",
        start=start.isoformat(),end=end.isoformat(),source=BUS_URL,version=info["feed_version"],
        stops=[stops[k] for k in indices],calendars=["".join(map(str,v)) for v in calendars.values()],
        costs=costs,patterns=[[routes[k],head,svc,calls,sorted(times),flat.get(k),k]
        for (k,head,svc,calls),times in patterns.items()],trips=[])


def save(data):
    target=ROOT/"web"/(data["id"]+".gtfs.json")
    if data["id"]=="toeibus":
        check_dates(data)
        if target.exists() and json.loads(target.read_bytes())["start"]>data["start"]:
            raise ValueError("Older timetable")
    raw=json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()
    if target.exists() and target.read_bytes()==raw:
        print(data["id"], "unchanged")
        return
    with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as out:
        out.write(raw)
    Path(out.name).replace(target)
    target.chmod(0o644)
    print(data["id"],len(data["stops"]),len(data.get("patterns",data.get("lines",[]))),target.stat().st_size)


# Explicit local services. The MLIT infrastructure line name alone does not
# encode passenger service patterns (especially the Yamanote loop).
LINES = """
JR山手線 東京 神田 秋葉原 御徒町 上野 鶯谷 日暮里 西日暮里 田端 駒込 巣鴨 大塚 池袋 目白 高田馬場 新大久保 新宿 代々木 原宿 渋谷 恵比寿 目黒 五反田 大崎 品川 高輪ゲートウェイ 田町 浜松町 新橋 有楽町 東京
JR中央線 東京 神田 御茶ノ水 四ツ谷 新宿 中野 高円寺 阿佐ヶ谷 荻窪 西荻窪 吉祥寺 三鷹 武蔵境 東小金井 武蔵小金井 国分寺 西国分寺 国立 立川 日野 豊田 八王子 西八王子 高尾
JR中央・総武線 三鷹 吉祥寺 西荻窪 荻窪 阿佐ヶ谷 高円寺 中野 東中野 大久保 新宿 代々木 千駄ヶ谷 信濃町 四ツ谷 市ヶ谷 飯田橋 水道橋 御茶ノ水 秋葉原 浅草橋 両国 錦糸町 亀戸 平井 新小岩 小岩 市川 本八幡 下総中山 西船橋 船橋
JR京浜東北線 赤羽 東十条 王子 上中里 田端 西日暮里 日暮里 鶯谷 上野 御徒町 秋葉原 神田 東京 有楽町 新橋 浜松町 田町 高輪ゲートウェイ 品川 大井町 大森 蒲田 川崎 鶴見 新子安 東神奈川 横浜 桜木町 関内 石川町
JR南武線 川崎 尻手 矢向 鹿島田 平間 向河原 武蔵小杉 武蔵中原 武蔵新城 武蔵溝ノ口 津田山 久地 宿河原 登戸 中野島 稲田堤 矢野口 稲城長沼 南多摩 府中本町 分倍河原 西府 谷保 矢川 西国立 立川
JR埼京線 大崎 恵比寿 渋谷 新宿 池袋 板橋 十条 赤羽
JR青梅線 立川 西立川 東中神 中神 昭島 拝島
銀座線 浅草 田原町 稲荷町 上野 上野広小路 末広町 神田 三越前 日本橋 京橋 銀座 新橋 虎ノ門 溜池山王 赤坂見附 青山一丁目 外苑前 表参道 渋谷
千代田線 代々木上原 代々木公園 明治神宮前 表参道 乃木坂 赤坂 国会議事堂前 霞ヶ関 日比谷 二重橋前 大手町 新御茶ノ水 湯島 根津 千駄木 西日暮里 町屋 北千住 綾瀬 北綾瀬
丸ノ内線 荻窪 南阿佐ヶ谷 新高円寺 東高円寺 新中野 中野坂上 西新宿 新宿 新宿三丁目 新宿御苑前 四谷三丁目 四ツ谷 赤坂見附 国会議事堂前 霞ヶ関 銀座 東京 大手町 淡路町 御茶ノ水 本郷三丁目 後楽園 茗荷谷 新大塚 池袋
丸ノ内線分岐線 中野坂上 中野新橋 中野富士見町 方南町
日比谷線 中目黒 恵比寿 広尾 六本木 神谷町 虎ノ門ヒルズ 霞ヶ関 日比谷 銀座 東銀座 築地 八丁堀 茅場町 人形町 小伝馬町 秋葉原 仲御徒町 上野 入谷 三ノ輪 南千住 北千住
半蔵門線 渋谷 表参道 青山一丁目 永田町 半蔵門 九段下 神保町 大手町 三越前 水天宮前 清澄白河 住吉 錦糸町 押上
南北線 目黒 白金台 白金高輪 麻布十番 六本木一丁目 溜池山王 永田町 四ツ谷 市ヶ谷 飯田橋 後楽園 東大前 本駒込 駒込 西ヶ原 王子 王子神谷 志茂 赤羽岩淵
東西線 中野 落合 高田馬場 早稲田 神楽坂 飯田橋 九段下 竹橋 大手町 日本橋 茅場町 門前仲町 木場 東陽町 南砂町 西葛西 葛西 浦安 南行徳 行徳 妙典 原木中山 西船橋
有楽町線 和光市 地下鉄成増 地下鉄赤塚 平和台 氷川台 小竹向原 千川 要町 池袋 東池袋 護国寺 江戸川橋 飯田橋 市ヶ谷 麹町 永田町 桜田門 有楽町 銀座一丁目 新富町 月島 豊洲 辰巳 新木場
副都心線 和光市 地下鉄成増 地下鉄赤塚 平和台 氷川台 小竹向原 千川 要町 池袋 雑司が谷 西早稲田 東新宿 新宿三丁目 北参道 明治神宮前 渋谷
井の頭線 渋谷 神泉 駒場東大前 池ノ上 下北沢 新代田 東松原 明大前 永福町 西永福 浜田山 高井戸 富士見ヶ丘 久我山 三鷹台 井の頭公園 吉祥寺
小田原線 新宿 南新宿 参宮橋 代々木八幡 代々木上原 東北沢 下北沢 世田谷代田 梅ヶ丘 豪徳寺 経堂 千歳船橋 祖師ヶ谷大蔵 成城学園前 喜多見 狛江 和泉多摩川 登戸
"""


def compile_rail(z):
    features=json.loads(z.read("N02-25_GML/UTF-8/N02-25_Station.geojson"))["features"]
    stops,lines=[],[]
    for row in LINES.strip().splitlines():
        name,*names=row.split()
        company={"井の頭線":"京王電鉄","小田原線":"小田急電鉄"}.get(name,
                 "東日本旅客鉄道" if name.startswith("JR") else "東京地下鉄")
        lookup={}
        for item in features:
            props=item["properties"]
            if props["N02_004"]!=company:
                continue
            coords=item["geometry"]["coordinates"]
            x,y=[sum(v)/len(v) for v in zip(*coords)]
            if not (139.2<x<140.1 and 35.4<y<35.9):
                continue
            title=props["N02_005"]
            if title not in lookup or props["N02_003"].endswith(name):
                lookup[title]=[round(y,6),round(x,6),title]
        ids=[]
        for title in names:
            if title not in lookup:
                raise ValueError(f"{name}: {title}")
            if title==names[0] and ids:
                ids.append(ids[0])
            else:
                ids.append(len(stops))
                stops.append(lookup[title])
        lines.append([company,name,ids])
    return dict(schema=1,id="railguide",mode="train",title="首都圈铁路（估算）",publisher="国土交通省 国土数値情報（鉄道データ）加工",
        credit="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html",license="CC BY 4.0",
        source=RAIL_URL,version="2025",start="2025-01-01",end="2099-12-31",stops=stops,lines=lines,trips=[])


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",choices=["bus","rail"])
    parser.add_argument("--zip",type=Path)
    args=parser.parse_args()
    bus=args.source=="bus"
    if args.zip:
        archive=args.zip
    else:
        with urllib.request.urlopen(BUS_URL if bus else RAIL_URL,timeout=90) as response:
            archive=io.BytesIO(response.read())
    with zipfile.ZipFile(archive) as z:
        if sum(i.file_size for i in z.infolist())>160*1024**2:
            raise ValueError("Unexpected archive size")
        save((compile_bus if bus else compile_rail)(z))
