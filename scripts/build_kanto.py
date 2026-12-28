"""Build offline Kanto route estimates from MLIT N02, P11 and N07 (CC BY 4.0)."""
import argparse
from collections import defaultdict
import heapq
import json
from math import cos, hypot, radians
from pathlib import Path
import tempfile
import urllib.request
import zipfile

WEB = Path(__file__).resolve().parents[1] / "web"
ROOT = "https://nlftp.mlit.go.jp/ksj/gml/"
CODES = range(8,15)


def features(folder, kind, prefecture=None):
    code = kind[:3]
    edition = "25" if code == "N02" else "22"
    filename = "N02-25_GML.zip" if code == "N02" else f"{code}-22_{prefecture:02}_SHP.zip"
    path = folder / filename
    if code == "N02" and (folder/"rail-full.zip").exists():
        path = folder/"rail-full.zip"
    if not path.exists():
        folder.mkdir(exist_ok=True, parents=True)
        url = ROOT + f"data/{code}/{code}-{edition}/{filename}"
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            temp = Path(tmp)/filename
            urllib.request.urlretrieve(url,temp)
            with zipfile.ZipFile(temp) as z:
                if z.testzip():
                    raise ValueError(filename)
            temp.replace(path)
    with zipfile.ZipFile(path) as archive:
        name, = [p for p in archive.namelist() if p.endswith(kind[3:]+".geojson")]
        return json.loads(archive.read(name).decode("utf-8-sig"))["features"]


def point(xy):
    return round(xy[1],6),round(xy[0],6)


def distance(a,b):
    return 111195*hypot(a[0]-b[0], (a[1]-b[1])*cos(radians((a[0]+b[0])/2)))


def save(data):
    path=WEB/(data["id"]+".gtfs.json")
    blob=json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()
    if not path.exists() or path.read_bytes()!=blob:
        with tempfile.NamedTemporaryFile(dir=WEB.parent,delete=False) as out:
            out.write(blob)
        Path(out.name).replace(path)
        path.chmod(0o644)
    print(data["id"],len(data["stops"]),"stops",len(data["routes"]),"services",len(data["edges"]),"links",len(blob),"bytes")


class Network:
    def __init__(self, rail):
        self.rail=rail
        self.nodes={}
        self.routes={}
        self.edges={}
        self.track=defaultdict(dict)
        self.members=defaultdict(dict)

    def section(self,operator,coords):
        a,b=coords[0],coords[-1]
        if a==b:
            return
        metres=round(sum(distance(i,j) for i,j in zip(coords,coords[1:])))
        graph=self.track[operator]
        if a in graph and b in graph[a] and graph[a][b][0]<=metres:
            return
        shape=[]
        last=a
        for c in coords[1:-1]:
            if distance(last,c)>100:
                shape.append(c)
                last=c
        graph.setdefault(a,{})[b]=metres,shape
        graph.setdefault(b,{})[a]=metres,shape[::-1]

    def stop(self,operator,line,name,coords):
        mid=tuple(round(sum(axis)/len(axis),5) for axis in zip(*coords))
        key=(*mid,name)
        idx=self.nodes.setdefault(key,len(self.nodes))
        route=self.routes.setdefault((operator,line),len(self.routes))
        for pos in (coords[0],coords[-1]):
            self.members[operator][route,pos]=idx

    def link(self,r,u,v,metres,shape):
        if u==v:
            return
        if u>v:
            u,v=v,u
            shape=shape[::-1]
        key=(r,u,v)
        if key not in self.edges or metres<self.edges[key][0]:
            self.edges[key]=(metres,shape)

    def connect(self):
        # Follow only the operator's published geometry. Stop at the next
        # named member of this service, never bridge disconnected components.
        stations=list(self.nodes)
        for operator,service in self.members.items():
            graph=self.track[operator]
            for (r,start),u in service.items():
                if start not in graph:
                    continue
                todo=[(0,start,[])]
                seen=set()
                while todo:
                    length,pos,shape=heapq.heappop(todo)
                    if pos in seen:
                        continue
                    seen.add(pos)
                    v=service.get((r,pos))
                    if v is not None and v!=u:
                        self.link(r,u,v,length+round(distance(start,stations[u])+distance(pos,stations[v])) if self.rail else length,shape)
                        continue
                    for nxt,(metres,via) in graph.get(pos,{}).items():
                        if nxt in seen or length+metres>(110000 if self.rail else 4000):
                            continue
                        # Avoid following an unrelated bus branch across a
                        # junction when the service does not serve its stops.
                        if not self.rail and len(seen)>45:
                            continue
                        heapq.heappush(todo,(length+metres,nxt,shape+via+[nxt] if self.rail else []))

    def export(self):
        used=sorted({v for r,a,b in self.edges for v in (a,b)})
        lines=sorted({r for r,a,b in self.edges})
        remap=dict(zip(used,range(len(used))))
        route=dict(zip(lines,range(len(lines))))
        stations=list(self.nodes)
        names=list(self.routes)
        edges=[]
        for (r,a,b),(m,shape) in self.edges.items():
            d=max(m,round(distance(stations[a],stations[b])))
            edge=[route[r],remap[a],remap[b],d]
            if self.rail and shape:
                edge.append(shape)
            edges.append(edge)
        tag="N02-2025" if self.rail else "P11-2022"
        return dict(schema=3,id="kantorail" if self.rail else "kantobus",mode="train" if self.rail else "bus",
            title="铁路与新交通 2025" if self.rail else "巴士站点与线路 2022",
            publisher="国土交通省 国土数値情報",license="CC BY 4.0",credit=ROOT+"datalist/KsjTmplt-"+tag+".html",
            geometryCredit=ROOT+"datalist/KsjTmplt-N07-2022.html" if not self.rail else None,
            start="2025-01-01",end="2099-12-31",stops=[stations[i] for i in used],
            routes=[list(names[i]) for i in lines],edges=edges)


def add_services(data, national=False):
    # Passenger services span multiple infrastructure lines in N02.
    # Match consecutive calls on existing tracks, joining adjacent platforms
    # only at a shared station. Fail the build on unmatched station pairs.
    stops=data["stops"]
    jr="東日本旅客鉄道"
    infrastructure=data["edges"][:]
    def service(label,operators,names):
        express="新幹線" in label
        nodes=defaultdict(set)
        graph=defaultdict(list)
        for r,a,b,length,via in infrastructure:
            if data["routes"][r][0] not in operators or ("新幹線" in data["routes"][r][1])!=express:
                continue
            for u,v,path in [(a,b,via),(b,a,via[::-1])]:
                nodes[stops[u][2]].add(u)
                graph[u].append((v,length,path))
        for group in nodes.values():
            for a in group:
                for b in group-{a}:
                    d=distance(stops[a],stops[b])
                    if d<500:
                        graph[a].append((b,round(d),[]))
        route=len(data["routes"])
        calls=names.split()
        first=min(nodes[calls[0]],key=lambda a:min(distance(stops[a],stops[b]) for b in nodes[calls[1]]))
        for name in calls[1:]:
            todo=[(0,first,[])]
            seen=set()
            while todo:
                length,u,path=heapq.heappop(todo)
                if u in seen:
                    continue
                seen.add(u)
                if u in nodes[name]:
                    data["edges"].append([route,first,u,length,path])
                    first=u
                    break
                for v,d,via in graph[u]:
                    if v not in seen and length+d<(400000 if express else 30000):
                        heapq.heappush(todo,(length+d,v,path+via+[stops[v][:2]]))
            else:
                raise ValueError((label,stops[first],name))
        data["routes"].append(["JR東日本" if operators==[jr] else "・".join(operators),label])

    if national:
        west="西日本旅客鉄道"
        service("瀬戸大橋線 快速マリンライナー",[west,"四国旅客鉄道"],"岡山 早島 茶屋町 児島 坂出 高松")
        service("JR京都線・神戸線 新快速",[west],"京都 高槻 新大阪 大阪 尼崎 芦屋 三ノ宮 神戸 明石 西明石 加古川 姫路")
        service("東海道・山陽新幹線 のぞみ",["東海旅客鉄道",west],"東京 品川 新横浜 名古屋 京都 新大阪 新神戸 岡山 広島 小倉 博多")
        service("東北・北海道新幹線 はやぶさ",[jr,"北海道旅客鉄道"],"東京 上野 大宮 仙台 盛岡 新青森 新函館北斗")
        service("北陸新幹線 かがやき",[jr,west],"東京 上野 大宮 長野 富山 金沢 福井 敦賀")
    service("副都心線",["東京地下鉄"],"和光市 地下鉄成増 地下鉄赤塚 平和台 氷川台 小竹向原 千川 要町 池袋 雑司が谷 西早稲田 東新宿 新宿三丁目 北参道 明治神宮前 渋谷")
    service("目黒線",["東急電鉄"],"目黒 不動前 武蔵小山 西小山 洗足 大岡山 奥沢 田園調布 多摩川 新丸子 武蔵小杉 元住吉 日吉")
    service("埼京線・りんかい線",[jr,"東京臨海高速鉄道"],"大宮 北与野 与野本町 南与野 中浦和 武蔵浦和 北戸田 戸田 戸田公園 浮間舟渡 北赤羽 赤羽 十条 板橋 池袋 新宿 渋谷 恵比寿 大崎 大井町 品川シーサイド 天王洲アイル 東京テレポート 国際展示場 東雲 新木場")
    service("中央・総武線各駅停車",[jr],"三鷹 吉祥寺 西荻窪 荻窪 阿佐ヶ谷 高円寺 中野 東中野 大久保 新宿 代々木 千駄ヶ谷 信濃町 四ツ谷 市ヶ谷 飯田橋 水道橋 御茶ノ水 秋葉原 浅草橋 両国 錦糸町 亀戸 平井 新小岩 小岩 市川 本八幡 下総中山 西船橋 船橋 東船橋 津田沼 幕張本郷 幕張 新検見川 稲毛 西千葉 千葉")
    east="品川 高輪ゲートウェイ 田町 浜松町 新橋 有楽町 東京 神田 秋葉原 御徒町 上野 鶯谷 日暮里 西日暮里 田端"
    service("山手線",[jr],east+" 駒込 巣鴨 大塚 池袋 目白 高田馬場 新大久保 新宿 代々木 原宿 渋谷 恵比寿 目黒 五反田 大崎 品川")
    service("京浜東北線・根岸線",[jr],"大船 本郷台 港南台 洋光台 新杉田 磯子 根岸 山手 石川町 関内 桜木町 横浜 東神奈川 新子安 鶴見 川崎 蒲田 大森 大井町 "+east+" 上中里 王子 東十条 赤羽 川口 西川口 蕨 南浦和 浦和 北浦和 与野 さいたま新都心 大宮")
    south="西大井 武蔵小杉 新川崎 横浜 保土ヶ谷 東戸塚 戸塚 大船 北鎌倉 鎌倉 逗子"
    service("横須賀線",[jr],"東京 新橋 品川 "+south+" 東逗子 田浦 横須賀 衣笠 久里浜")
    service("湘南新宿ライン",[jr],"大宮 浦和 赤羽 池袋 新宿 渋谷 恵比寿 大崎 "+south)
    service("上野東京ライン・東海道線",[jr],"大宮 さいたま新都心 浦和 赤羽 尾久 上野 東京 新橋 品川 川崎 横浜 戸塚 大船 藤沢 辻堂 茅ヶ崎 平塚 大磯 二宮 国府津 鴨宮 小田原")
    service("中央線快速（平日）",[jr],"東京 神田 御茶ノ水 四ツ谷 新宿 中野 高円寺 阿佐ヶ谷 荻窪 西荻窪 吉祥寺 三鷹 武蔵境 東小金井 武蔵小金井 国分寺 西国分寺 国立 立川 日野 豊田 八王子 西八王子 高尾")
    service("東横線・みなとみらい線 特急",["東急電鉄","横浜高速鉄道"],"渋谷 中目黒 自由が丘 武蔵小杉 菊名 横浜 みなとみらい 馬車道 日本大通り 元町・中華街")
    service("小田原線・江ノ島線 快速急行",["小田急電鉄"],"新宿 代々木上原 下北沢 登戸 新百合ヶ丘 町田 相模大野 中央林間 大和 湘南台 藤沢")


def add_brt(data):
    # Approximate platform for each stop, using the operator's public stop guide.
    points={
        0:(35.650685,139.854135,"葛西臨海営業所"), 1:(35.664973,139.760355,"新橋"),
        2:(35.656879,139.773111,"勝どきBRT"), 3:(35.64556,139.78404,"豊洲市場前"),
        4:(35.64008,139.78862,"有明テニスの森"), 5:(35.63342,139.79209,"国際展示場"),
        6:(35.62636,139.77913,"東京テレポート"), 11:(35.667898,139.749765,"虎ノ門ヒルズ"),
        21:(35.65398,139.78018,"晴海中央"), 22:(35.656671,139.784126,"晴海BRTターミナル"),
        23:(35.65621,139.79464,"豊洲"), 24:(35.649142,139.790574,"新豊洲"),
        31:(35.65184,139.77636,"はるみらい"), 32:(35.64915,139.77250,"晴海ふ頭公園"),
        33:(35.65155,139.77313,"HARUMI FLAG"), 41:(35.679351,139.768787,"東京駅八重洲"),
        42:(35.671191,139.768283,"東銀座"), 43:(35.664779,139.768324,"築地場外市場"),
        103:(35.64622,139.78436,"ミチノテラス豊洲"),
    }
    indices={key:len(data["stops"])+i for i,key in enumerate(points)}
    data["stops"].extend(points.values())
    data["brtCredit"]="https://tokyo-brt.co.jp/bus-stops/"
    for name,calls in {
        "幹線①":[11,1,2,3,4,5,6], "幹線②":[5,4,3,31,33],
        "晴海・豊洲":[11,1,2,21,22,23,24,103], "勝どき":[1,2],
        "選手村":[1,31,32,33], "東京駅":[41,42,43,31,32,33], "車庫便":[5,0]
    }.items():
        route=len(data["routes"])
        data["routes"].append(["東京BRT",name])
        for a,b in zip(calls,calls[1:]):
            data["edges"].append([route,indices[a],indices[b],round(distance(points[a],points[b])*1.2)])


def ferry(bus):
    # Port locations are approximated by the P11 ferry terminal bus stops.
    ports=sorted(p for p in bus["stops"] if p[2]=="東京湾フェリー" and 35.16<p[0]<35.23 and 139.7<p[1]<139.83)
    a,b=ports
    return dict(schema=3,id="kantoferry",mode="ferry",publisher=bus["publisher"],
                title="港口接驳站点 2022",license=bus["license"],credit=bus["credit"],
                ferryCredit="https://www.tokyowanferry.com/diagram/",
                start=bus["start"],end=bus["end"],stops=[[*a[:2],"金谷港"],[*b[:2],"久里浜港"]],
                routes=[["東京湾フェリー","久里浜・金谷"]],edges=[[0,0,1,round(distance(a,b))]])


def build(folder,rail,*,codes=CODES,national=False):
    network=Network(rail)
    if rail:
        # Keep cross-border approaches inside the regional bounding box.
        for kind in ["N02RailroadSection","N02Station"]:
            for item in features(folder,kind):
                p=item["properties"]
                coords=list(map(point,item["geometry"]["coordinates"]))
                lat,lon=coords[0]
                if not national and not (34.8<=lat<=37.15 and 138.45<=lon<=141.05):
                    continue
                op,line=p["N02_004"],p["N02_003"]
                key=op+"|"+line
                if kind=="N02Station":
                    network.stop(key,line,p["N02_005"],coords)
                else:
                    network.section(key,coords)
    else:
        for code in codes:
            for item in features(folder,"N07",code):
                network.section(item["properties"]["N07_001"],list(map(point,item["geometry"]["coordinates"])))
            for item in features(folder,"P11",code):
                p=item["properties"]
                name,op=p["P11_001"],p["P11_002"]
                if not name or not op:
                    continue
                for k,value in p.items():
                    if k.startswith("P11_003_") and value:
                        for line in value.split(","):
                            if line.strip() and not any(w in line for w in ("深夜","高速バス","スクール")):
                                network.stop(op,line.strip(),name,[point(item["geometry"]["coordinates"])])
    network.connect()
    data=network.export()
    for row in data["routes"]:
        row[0]=row[0].split("|")[0]
    if rail:
        add_services(data,national)
    elif 13 in codes:
        add_brt(data)
    return data


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory",type=Path,default=WEB.parent/"data/jp-deploy")
    parser.add_argument("--only",choices=("rail","bus"))
    args=parser.parse_args()
    for rail in (True,False):
        if not args.only or args.only==("rail" if rail else "bus"):
            result=build(args.directory,rail)
            save(result)
            if not rail:
                save(ferry(result))
