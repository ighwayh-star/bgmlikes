# 巡礼行程规划

在自建或 Google 底图的「行程」添加 2–500 个地标，选择「智能规划」。出发地和终点可选行程里的地点或当前地图中心。想从酒店出发时，先将地图中心移到酒店，再选择「地图中心」。默认无需填写出发时刻。日期和时间范围放在「出行时段与高级设置」中，后台按日本当地时间筛选班次。此版本处理单日行程。

## 如何看用时

四种方案的标签和主数字均为途中用时，含步行、乘车和进站候车，不含地标停留。停留与全程时长单列。遇到缺段时只汇总可规划路段。路线按地图编号排列，点击场景可定位，展开「其他走法」可比较替代路线。详细数据来源在路线末尾的「计算说明与数据来源」。

## 如何选择方案

- 综合推荐兼顾时间、车费、步行和换乘。时间最短偏好更早到达。成本最低优先选择已知价格较低的组合。轻松巡礼偏好少步行、少换乘。
- 合并半径可选 35 米、70 米或关闭。每站只计一次停留时间，展开后能逐一选择原始场景。合并只考虑地理距离，隔河、隔铁路时可关闭。
- 点击任一方案可以在地图上预览。起点为红色，编号与左侧时间轴一致。绿色圆点表示步行，蓝色表示铁路，橙色表示巴士，蓝绿色表示渡轮，紫色表示自驾，青色表示骑行。箭头表示前进方向，空心圈表示上下车位置，灰色虚线表示未匹配道路的连接或缺段，点「导航」可到 Google 地图继续查找。
- 点击「应用顺序」后，已有行程同步机制会保存所有原始地标的新顺序。原始顺序在当前页面可撤销。地图中心、返程和班次只参与本次计算。关页后重新规划可获取新路线。
- 候选顺序采用分区、近邻选择和 2-opt 局部优化。小型纯道路行程还会试算相邻站对调。按每段出发时间比较交通选项，再比较完整方案的缺段、步行上限、结束时间和预设得分。候选集有限，不保证全局最优。如果限制无法同时满足，会标出越限或未完成的路段。多项偏好可能给出相同结果。

## 沿街步行

[新宿四站步行示例](http://127.0.0.1:8793/atlas/japan?demo=walk) 可检查方向、街道、距离和编号。两种底图共用图形。启用 Google 实际道路时整段步行优先采用原有 Google 查询。其他步行及公交接驳在浏览器读取本站日本 PMTiles 的 roads 图层，不新增付费查询。需要部署日本底图、pmtiles.js 和 web/tokyo 下的 atlas-walk.js、vector-reader.js。解码器由 @mapbox/vector-tile 2.0.5 和 pbf 4 打包，许可见文件头。

Worker 用 A* 在局部路网估算，排除高速和标有禁止通行的路段，地面交叉处推断路口。底图缺少完整的通行权限和立体层级，结果只用于行程预览。按 80 米每分钟估算独立步行，公共交通接驳只修正绘图，保留原先的换乘与时间。普通行程前 64 段中的 2.5 公里内短途自动预览。智能规划尝试前 96 个步行候选，接驳最多 64 段且限时。每段最多读取 24 个瓦片，匹配失败时退回灰色示意线。运行 `python tests/browser_atlas_walk.py` 检查实际地标。

## 离岛与跨日试用

[直岛和男木岛四站示例](http://127.0.0.1:8793/atlas/japan?demo=seto) 与 [包含东京、秩父的六站示例](http://127.0.0.1:8793/atlas/japan?demo=islands) 使用 2026-12-28 的示例出发日期，并假设可以租用电动自行车。正常行程需要自行勾选租车和跨日选项。

- 对直岛、女木岛和男木岛使用近似位置窗口识别，跨岛不生成直线步行。按区域聚合候选顺序，保留固定起终点。不同时间段会影响能否赶上船。岛内接驳以代表站点和固定等候时间估算。
- [四国汽船宫浦至高松](https://shikokukisen.com/takamatsu-miyanoura/)、[宇野至宫浦](https://shikokukisen.com/uno-miyanoura/)、[雌雄岛海运](https://meon.co.jp/access) 使用普通班次和成人单程参考票价，静态配置见 web/atlas-kanto.js 的 setoNetwork。仅收录部分航线，未同步节假日加班船、天气停航或票务库存。至少预留 10 分钟登船，建议另留余量。港口坐标与航路为示意。
- [直岛巴士](https://naoshima.net/ja/access/access_from/) 仅接入宫浦港与农协前间的估算。男木港至灯塔参考[香川县旅游协会](https://www.my-kagawa.jp/shimatabi/feature/art/ogijima)采用单程步行 40 分钟或电动自行车约 15 分钟。自行车费用未知，需自行确认借还地点与营业时间。跨日模式下，男木岛前往百公里以外大陆地标时加入高松港换乘，换乘点不保存为巡礼地标。
- 一个路段没有结果时，后续从当天设定的起始时刻独立估算，缺段不计入总时长。可在缺段填分钟数后点击「自行安排」，保持当前顺序重算后续交通。跨日选项只尝试次日相同出发时间，过夜地点默认为前一站，未查询住宿与夜间接驳。手填时长和交通方案仅本次预览有效，应用后保留分天安排。
- 回归测试使用 `node --test tests/atlas_seto.test.js` 和 `python tests/browser_atlas_seto.py`。

## 日本全国交通估算

普通行程默认在步行模式下使用「公共交通」和「纳入日本全国铁路、巴士及东京湾渡轮估算」。关闭估算只保留原有时刻表及已配置的商业来源。示例可直接打开 [札幌至小樽](http://127.0.0.1:8793/atlas/japan?demo=hokkaido)、[京都至大阪、神户](http://127.0.0.1:8793/atlas/japan?demo=kansai)、[那霸机场至国际通](http://127.0.0.1:8793/atlas/japan?demo=okinawa)。

- 全国铁路来自下文 N02 2025 数据。设施线路之外还整理了部分实际运行路径，例如 JR 京都线、神户线新快速，东海道、山阳新干线希望号，东北、北海道新干线隼号和北陆新干线光辉号。参考 [JR 东海](https://travel.jr-central.co.jp/plan/tokushu/shinkansen/station/) 和 [JR 西日本](https://timetable.jr-odekake.net/train-timetable/206231?date=20261226)。停站组合、候车和途中耗时仅供估算，未知票价不计为免费。
- 47 个都道府县的巴士按下文 P11、N07 2022 数据分别构建。各县分开推断连通关系，跨县线路可能中断或多计换乘。站名和线路代码在地区间可能重复。航空、渡轮和高速巴士仅覆盖部分区间，未接入实时班次。离岛和缺失站点可能没有可用路线。
- 两端共用全国铁路和东京湾渡轮主包，按每段起终点附近的 0.2 度站点网格加载巴士包。用户只需下载行程附近的数据，切换地区时重建 Worker，已下载包按内容版本缓存。单段直线超过 35 公里时搜索上限为 12 小时，两端 5 公里内允许上巴士，其他限制同下文。保留关东独立包供旧示例和兼容测试使用。
- 从项目根目录运行 `python scripts/build_japan_transit.py`，需要国土交通省的全国铁路与各县巴士源文件，缺失时自动下载。将 `web/japanrail.gtfs.json`、`web/kantoferry.gtfs.json` 和整个 `web/japan-transit/` 随代码一起发布。建议先在独立构建目录完成校验再整体切换。运行 `python -m pytest tests/test_japan_transit.py` 验证 47 个包与长距离计算。运行 `python tests/browser_atlas_japan_transit.py` 检查实际地标、按需下载和浏览器与服务器的一致性。

## 关东跨城交通

[新宿 → 镰仓 → 腰越示例](http://127.0.0.1:8793/atlas/japan?demo=kanto) 使用实际巡礼地标。手动选点时，在「智能规划」的步行模式勾选公共交通，保持「纳入日本全国铁路、巴士及东京湾渡轮估算」开启。关闭后仅查询已有时刻表或已配置的商业来源。自建地图和 Google 底图共用本机 Worker 与本站 Node.js 算法。关东包按需加载，压缩后约 2.1 MiB。

- [国土数值信息 N02 铁路 2025](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html) 提取关东和相邻区间的铁路、地铁、路面电车、单轨、新交通、登山缆车和新干线。按轨道连接站点，并补充山手线环线、湘南新宿线、东横线特急等运行方式。设施线路与实际列车运行区间有差别，支线、跨线直通、节假日和停站模式可能不准确。
- [P11 巴士站 2022](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P11-2022.html) 和 [N07 巴士线路 2022](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N07-2022.html) 覆盖东京、神奈川、埼玉、千叶、茨城、栃木、群马。从同一运营者路网推断同线路相邻站，以双向估算，可能有单向、支线、改道及停运误差。未连接的站点不会自动补直线。排除名称含深夜、高速バス、スクール的服务。以上三份国土交通省数据均经加工，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
- [东京 BRT](https://tokyo-brt.co.jp/bus-stops/) 单独按站序建模，每站选取一个代表位置。[东京湾渡轮](https://www.tokyowanferry.com/diagram/) 久里滨港到金谷港按约 40 分钟航行、35 分钟候船估算。码头取附近巴士站坐标。实际运航需向运营方核实。
- 常规单段最多换乘 4 次，估算上限 6 小时，全国跨城路段上限 12 小时。进出站半径铁路 1.6 公里，其余 700 米，受用户累计步行上限约束。换乘一般不超过 300 米，同名站放宽至 550 米。直线超过 35 公里时，优先搜索起终点 5 公里内上车的巴士以及能送到终点步行范围的直达巴士。若首轮没有方案，继续从已记录的远端换乘站搜索已加载的巴士网络，不再限制上车点与起终点的距离。两轮共用 145000 个候选状态的搜索预算，仍可能漏掉方案。按估算时间给出一个候选，与东京、多摩已有方案比较，优先保留接近的时刻表路线。各包独立搜索，不能拼接不同包的中间班次。
- 估算仅用于行程粗排。运营时间窗口、耗时和等候均属模型假设，不提供实时停运和票价查询。未知票价不计为免费。铁路与巴士的记录数含支线、服务变体和相邻地区，不能当作独立运营线路数。

更新时在项目根目录运行 `python scripts/build_kanto.py`，或按需指定 `--only rail`、`--only bus`（含渡轮）。原始压缩包默认缓存在 `data/jp-deploy`。版本固定，升级年份需同时调整下载路径、字段、归属及许可，复核人工整理的停站序列、BRT 和渡轮。运行 `node --max-old-space-size=160 --test tests/atlas_kanto.test.js`，本地服务启动后运行 `python tests/browser_atlas_kanto.py` 验证两端一致。

## 东京混合交通网络

[跨区示例](http://127.0.0.1:8793/atlas/japan?demo=tokyo) 选取东银座、西日暮里和池袋附近的三个巡礼点。示例固定于 2026-12-28，普通行程可自行选择日期。选择「智能规划 → 公共交通」后，默认允许使用估算铁路。关闭「纳入日本全国铁路、巴士及东京湾渡轮估算」即可排除这些区段。铁路估算使用蓝色虚线，有班次的线路使用蓝色或橙色实线。所有站间连线均为示意。

| 来源 | 处理与限制 |
| --- | --- |
| [東京都交通局・公共交通オープンデータ協議会 都营巴士](https://ckan.odpt.org/dataset/b_bus_gtfs_jp-toei) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [公开 GTFS](https://api-public.odpt.org/api/v4/files/Toei/data/ToeiBus-GTFS.zip) 转换为停靠模式、相对时刻、服务日历和票价。快照有 63,295 条班次记录，不代表单日班数。按单次公布价格计算，未考虑优惠。 |
| [国土交通省 国土数値情報（鉄道データ）2025](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 提取站点位置并自行整理 19 条服务路径，覆盖 JR 部分区间、东京 Metro 九线及丸之内支线、井之头线和小田原线部分区间。包含山手线双向环行。无时刻或票价，非实际班次。 |

东京旧包的估算铁路按站间直线每分钟 550 米，加每站 0.65 分钟并取整，每站至少 2 分钟，额外等待 5 分钟。只在 05:00–23:30 的模型窗口内尝试上车。该窗口与换乘余量是规划假设，不能用来判断首末班。未考虑快慢车、直通、乘车方向变化、闸机或道路阻隔。价格未知时不参与已知票价间的比价。综合推荐会给未知票价增加 8 分钟的偏好惩罚，实际用时不变。

普通行程的接驳半径在两点直线距离 3.5 公里以内为 1 公里，超过时为 1.6 公里，并受用户步行上限约束。整段接驳、换乘和离站步行合计不得超过该上限，超出则标记缺段并给出外部导航入口。7 站以内额外比较相邻地标换序后的班次，固定起终点不变。更长行程按启发式候选顺序比较，不能保证全局最优。旧的四个专项示例保留 650 米接驳和原始社区巴士、都营轨道数据，以复现基准结果。

## 都营轨道交通与社区巴士

[都营地铁示例](http://127.0.0.1:8793/atlas/japan?demo=subway) 使用 2026-12-28 08:30 日本时间的班次，从新宿附近到三田附近。最快方案经大门换乘，交通用时 33 分钟、272 日元。最低费用方案从代代木站上车，38 分钟、220 日元。两处地标另有共 10 分钟停留。

[巴士换都电示例](http://127.0.0.1:8793/atlas/japan?demo=tram) 从南千住附近乘坐荒川区社区巴士，步行到荒川区役所前换都电至早稻田。交通用时 78 分钟，合计 388 日元。以上地址也可以将 /atlas/japan 改成 /atlas 使用 Google 底图。

轨道时刻表及票价来源为 [東京都交通局・公共交通オープンデータ協議会](https://ckan.odpt.org/dataset/train-toei)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。已从 [原始 GTFS](https://api-public.odpt.org/api/v4/files/Toei/data/Toei-Train-GTFS.zip) 转换站点、停靠时间、服务日历、分区票价，并略去无时刻且禁止上下车的通过站。当前快照为 2026-11-21 至 2027-12-31，包含浅草、三田、新宿、大江户四条都营地铁线、东京樱花电车和日暮里舍人线。此时刻表不含东京 Metro、JR 和私铁。

- 都营地铁同站及东日本桥与马喰横山间换乘按起讫站合计，其他换乘分段计价。换乘地点以 300 米直线距离为限。轨道初次进站留 3 分钟，涉及轨道换乘留 5 分钟。票价、路径与换乘均供估算，不考虑特殊优惠、闸机或临时停运。
- 班次保留半分钟精度，交通总时间向上取整至分钟。午夜后同时检查前一服务日的 24 点后班次。轨道线在地图上为蓝色，巴士为橙色。
- 单独刷新轨道包可运行 `python scripts/build_atlas_gtfs.py --feed toei`。此来源直接使用 ODPT 公开文件，更新前应复核上方许可。东京包包含多摩数据以便跨区换乘，另提供多摩小包。

### 社区巴士

打开 [自建底图示例](http://127.0.0.1:8793/atlas/japan?demo=tachikawa) 或 [Google 底图示例](http://127.0.0.1:8793/atlas?demo=tachikawa)。示例固定用 2026-12-28 的班次和估算步行，不改原行程。点「另存为新行程」才保存地标。普通行程选择至少两个覆盖范围内的地标，打开「智能规划」，勾选「公共交通」。

[多摩两次换乘示例](http://127.0.0.1:8793/atlas/japan?demo=tama) 从立日橋出发，经过立川和国立，分别搭乘三条线路。2026-12-28 13:25 开始，14:49 结束，含两处各 5 分钟的停留，三次上车共 610 日元。此示例依赖当前快照，更新至下一期时刻表时要调整日期及回归用例。

社区巴士时刻表均从 GTFS-JP 转换，保留服务日历、例外日、上下车限制、单次票价和班次，按区域压缩。多摩包支持跨来源换乘。荒川区和葛饰区线路随东京轨道包提供。以下范围只覆盖列出的社区巴士。

| 发布者及原始数据 | 许可 | 单次日元 |
| --- | --- | --- |
| [立川市 くるりんバス](https://gtfs-data.jp/search?target_feed=tachikawacity*kururinbus) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 180 |
| [国立市 くにっこ](https://gtfs-data.jp/search?target_feed=kunitachicity*kunikko) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 230 |
| [国立市 あおやぎっこ](https://gtfs-data.jp/search?target_feed=kunitachicity*aoyagikko) | CC BY 4.0 | 200 |
| [昭島市 Aバス](https://gtfs-data.jp/search?target_feed=akishimacity*Abus) | CC0 1.0 | 未提供 |
| [荒川区 さくら](https://gtfs-data.jp/search?target_feed=arakawacity*sakura) | CC BY 4.0 | 220 |
| [葛飾区 さくら](https://gtfs-data.jp/search?target_feed=katsushikacity*sakura) | CC BY 4.0 | 200 |

### 更新与验证

- `python scripts/build_atlas_gtfs.py --all` 同时更新都营巴士。单独更新可运行 `python scripts/build_tokyo_network.py bus`。铁路站点是年度静态数据，首次安装时构建，手工重建用 `python scripts/build_tokyo_network.py rail`。两者均支持 `--zip`。更新年度版本应先核对站名、线路顺序、来源和许可。
- 浏览器只在规划时下载对应版本的数据，使用可转移的 ArrayBuffer 在 Worker 内解码。服务器独立调用同一算法。东京区域包约 1.21 MiB（gzip），进程实际内存高于下载大小。服务器请求中 `expanded:true` 开启扩展网络，`estimates:true` 允许估算，`walkLimit` 为每段步行分钟数。

- `python scripts/build_atlas_gtfs.py --check` 离线检查各来源有效期，14 天内到期会提醒，过期返回非零状态。
- `python scripts/build_atlas_gtfs.py --all` 对社区巴士从公开目录核对来源、许可和停更状态，再逐项下载并原子替换。单项失败保留旧文件并继续处理其他来源。也可指定 `--feed kunikko` 等单项。使用 `--zip` 或 `--directory` 构建本地文件时请自行核对许可。默认未安装定时任务，可在部署环境每日运行一次在线更新并监控退出码。
- 服务从文件修改时间识别变化，区域包 URL 按内容版本更新。过期来源不参与计算。同一区域内的其他有效日历仍可用。

### 计算规则

- 自动模式按区域、日期、Worker 支持、设备内存和省流设置选择计算端。打开规划设置后按需预取公共交通主包和最多 4 个附近分区，省流模式与仅服务器模式跳过预取。浏览器 Cache Storage 可用时复用并清除该区域旧版本。同页保留最多两个已建路网（低内存设备一个），空闲 45 秒后释放。最近 64 条浏览器计算结果仅在页面内存中复用 60 秒，按数据版本、区域分片、坐标、出发时刻及交通选项精确匹配。完整网页和数据目录仍需联网。
- 规划结果先展示，接驳步行线在后台补全，两个路段可并发加载。瓦片按底图 ETag 在浏览器缓存，最多约 96 个。改变耗时的直接步行段仍在排序前计算。在项目根目录运行 `python tests/browser_atlas_performance.py` 可检查首次及重复规划用时。
- 仅本机模式不向公交计算接口提交坐标。Google 实际道路是独立选项。仅服务器模式不下载公交包。自动模式在计算失败时可换端。未查到班次不会重复换端。两端共用 `web/atlas-bus.js`，服务器通过 Node.js 执行，未安装 Node.js 时仅提供本机计算。每个后端进程至多两个子进程并行，相同版本和分区复用已建好的公共路网，空闲 60 秒自动回收，单次超时 8 秒，V8 老生代限制 160 MiB，并非总内存上限。本站公交查询每 IP 每分钟 120 次，单次规划至多 40 次服务器查询。
- 算法最多两次换乘。巴士每段单独计价，票价缺失时总价未知。换乘步行半径 300 米。按直线距离每分钟 64 米估算接驳，纯巴士另加 1 分钟上车余量、2 分钟换乘余量。橙色线路按停靠顺序连接，非实时轨迹。结果不包含临时调度、无障碍限制或道路障碍。扩展其他运营商需分别验证数据授权、票制和换乘规则。

## 路线数据

1. Google 地图版使用原有浏览器密钥。Google Cloud 项目和密钥都需允许 Maps JavaScript API 与 Routes API。浏览器按需加载 [Routes Library](https://developers.google.com/maps/documentation/javascript/reference/route)。单次生成最多发起 48 次道路查询。同方向路段只在本轮复用，切换结果不再查询。自驾不估算油费、过路费和停车费，骑行按自备车辆计算。自驾、骑行都是全程模式。
2. 关闭 Google 实际道路时，或步行查询出错时，短距离按直线距离的 1.25 倍和每分钟 80 米估算，结果有标注。超过 10 公里的步行缺段不作直线估算。自建底图不调用 Google 路线。
3. 日本电车、地铁和公交需要服务端环境变量 `EKISPERT_API_KEY`，可写入项目根目录的私有 `.env`。使用[支持结构化経路探索的套餐](https://api-info.ekispert.com/plan/)，正式上线前确认使用范围。无需将该密钥放进网页。重新打开规划窗口可检查服务配置。使用授权的巡礼账号登录后选择步行并勾选公共交通。
4. 后端将起终点坐标、日本时间和排序偏好发送给[駅すぱあと](https://docs.ekispert.com/v1/api/search/course/extreme.html)。每次生成最多查询 40 次，每个巡礼账号每天最多 120 次，本站每天最多 1000 次，按日本日期重置。日期范围为今天起 90 天内，具体班次覆盖由供应商决定。车站接驳和路线为示意，班次和票价供出发前参考。票价未知不会按免费计算，不含通票、跨段优惠及实时晚点。
5. 没有商业密钥时，社区巴士试点仍可用。区域包未覆盖且未启用商业交通服务时，公共交通选项禁用。

## 验证

```sh
node --test tests/atlas_planner.test.js
python -m pytest -q tests/test_atlas_hybrid.py
python tests/browser_atlas_hybrid.py
python tests/browser_atlas_tokyo.py
python -m pytest -q tests/test_atlas_transit.py tests/test_pilgrimage.py tests/test_atlas_personal.py tests/test_atlas_update.py
python tests/browser_atlas_planner.py http://127.0.0.1:8793/atlas
python tests/browser_atlas.py --stub
```

浏览器检查依赖已启动的本地网站、已导入的巡礼数据、Chrome 和 Playwright。真实班次验收时选择两个相距数公里的东京地标，核对实际站名、出发时间和单程票价，比较公共交通和步行，最后检查返程时间。

## V2.1 至 V2.4 跨区与多日行程

在「行程 → 智能规划」启用公共交通和全国估算。跨区时可分别关闭航空、高速巴士。浏览器和服务器共用 web/atlas-kanto.js 的交通模型。所有新增耗时均为规划参考，双向使用同一估值，不含实时票价、库存和实际发车时刻。缺少票价时不能保证最省钱。

- V2.1 在濑户内海班次之外增加 [宫岛](https://jr-miyajimaferry.co.jp/timetable/)、[樱岛](https://www.city.kagoshima.lg.jp/sakurajima-ferry/howtouse/hajimete.html)、[佐渡](https://www.sadokisen.co.jp/reservation/timetables/)、[青森至函馆](https://www.tsugarukaikyo.co.jp/service/timetable/hakodate-aomori/)、[利尻与礼文](https://heartlandferry.jp/chinese/)、[竹富](https://aneikankou.co.jp/timetable/detail/3) 七个双向估算区间。出发前查运营商的末班船、天气与季节调整。
- 历史参考库可选。仅限本机非商用查询，安装 pyshp 后执行 python scripts/build_ferry_reference.py。使用[国土交通省 N09 定期旅客航路 2012](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N09.html)加工，生成 data/jp-deploy/ferry-reference.json。勿随生产包分发。预览底部「查询历史航路」按港口、岛名、运营商和两端距离筛选，结果不参与自动规划。
- V2.2 [新宿至札幌示例](http://127.0.0.1:8793/atlas/japan?demo=flight) 可比较铁路与航空。22 个国内双向区间，地标直线距离至少 250 公里，优先试算两端均在 80 公里内的两组机场。若无可用航空方案，再尝试最多两组较远机场，要求两端接驳直线距离之和不超过全程直线距离的一半。估算含地面接驳、75 分钟值机候机与 25 分钟出站。本地接驳不可达时不提供该路线。可在 [ANA](https://www.ana.co.jp/ja/jp/guide/plan/airinfo/dom-timetable/) 及 [JAL](https://www.jal.co.jp/jp/en/dom/route/time/departure-arrival/index.html) 核对。
- V2.3 [新宿往返河口湖、松本、高山](https://www.highwaybus.com/) 及 [东京往返名古屋、大阪](https://time.jrbuskanto.co.jp/) 纳入日间高速巴士比较，两端车站各在 20 公里以内，预留 25 分钟候车。另接入箱根空中缆车、[高松机场巴士](https://takamatsu-airport.com/access/takamatsu/) 和 [石垣机场巴士](https://ishigaki-airport.co.jp/access/bus-taxi/index.html)。
- V2.4 先应用自动顺序，再打开「分天与住宿」，可调整日期、移站、排序和合并天数。地图中心可作为过夜点，也能手填坐标。每天最多一个过夜点，最多 31 天。保存并规划后按固定顺序计算，过夜点为次日出发地。账号同步与导出文件包含住宿名称和坐标，分享前请检查。未接入酒店查询或预订。

新增回归测试使用 node --test tests/atlas_intercity.test.js 和 python tests/browser_atlas_intercity.py。
