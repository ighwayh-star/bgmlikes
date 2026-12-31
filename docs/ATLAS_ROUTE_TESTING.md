# 全国巡礼路线回归测试

用同一组地标、同一方向和相同规划参数比较改动。默认测试本机正在运行的日本地图，使用全新的 Chrome 访客环境，逐组执行，不读取现有浏览器的登录信息，不点击应用顺序。

## 日常验证

在项目根目录执行。离线测试依赖 Node.js 和仓库中的日本交通数据。浏览器测试还需要本机 Chrome、Python 的 playwright 包，以及已启动的项目服务。

```powershell
node --test tests/atlas_national.test.js tests/atlas_planner.test.js tests/atlas_routes.test.js
node --max-old-space-size=160 tests/atlas_probe.js probe.json
python -X utf8 tests/atlas_regression.py
```

- 快速测试覆盖七次乘车、超限拒绝、稀疏公交接驳、步行预算和固定样本完整性。
- 离线诊断固定为日本时间 2026-12-30 09:05，运行 8 个点对，每对分别测试正向、反向和步行上限 60 分钟。输出两端最近的有连边站点、直线距离、估算步行分钟和候选线路。只使用全国交通包，时间和距离均为估算。浏览器还会合并地区数据，结果可能不同。
- 浏览器默认跑 4 组原始行程、8 个独立点对、1 组次日续行。使用页面当前日期和综合推荐，默认每段步行上限 60 分钟，使用 --walk 25 可复现旧上限。跨日复测只对 overnight 用例开启。固定点对和整组分别统计，避免重复计数。

## 建立和重放全国样本

```powershell
python -X utf8 tests/atlas_regression.py --random 20 --seed 20261230 --out route-reports/run1
python -X utf8 tests/atlas_regression.py --baseline route-reports/run1/report.json --out route-reports/run2
python -X utf8 tests/atlas_regression.py --only pair-3-1 --walk 60
```

输出目录必须是新目录。每组随机选取 5 至 10 个不同地标，候选池按日本交通分片覆盖网格筛选，可能漏掉交通数据空白地区。随机样本按地标抽取，不保证各都道府县均衡。和此前丢失部分 ID 的 20 组样本不能直接比较。

首次抽样立即保存完整 ID 清单。后续使用 --baseline 直接读取清单，避免数据新增导致抽样变化。--only 可按组名前缀过滤，如 random- 或 group-3。--site 指定站点根地址。重放沿用当前页面日期，若日期或参数不同，摘要会标明。离线诊断适合排除日期变化。

## 结果和退出码

- report.json 每组写入一次，含原始顺序、实际规划顺序、坐标、地标 ID、配置、分段耗时、线路、前序缺失、页面错误、HTTP 异常、规划耗时和端到端耗时。中断后也能按已存清单重跑。
- legs.csv 用 Excel 查看，筛选缺失原因即可找到有方向的点对。附近场景按页面默认 35 米合并，分母按实际规划段计算。
- summary.md 按样本类型统计组完整性、路段覆盖率、端到端中位数及 P95，并列出新增缺失和恢复的点对。端到端时间含网页加载。只有原缺失点对再次出现且成功规划才记为恢复。
- 首次随机抽样建立基准。固定样本以 tests/atlas_cases.json 中已知缺段为准。重放按上次实际缺段比对。新增缺段、执行异常或数据校验失败返回非零。--strict 对所有缺段返回非零。核对后再更新基准，避免把新问题写成已知缺段。
- 如果一整组缺失但单段能走，请检查出发时间和前序用时。单段也缺失时查看离线诊断。单纯查不到候选路线无法证明现实中没有交通方式。

## 路线缺失重算

在本机运行以下命令，先记录默认结果，再验证用户明确选择分天或放宽步行后的结果。

```powershell
python -X utf8 tests/atlas_regression.py --random 20 --out route-reports/default
python -X utf8 tests/atlas_regression.py --baseline route-reports/default/report.json --retry --out route-reports/retry-check
python -X utf8 tests/atlas_regression.py --retry --strict
```

--retry 通过真实页面按钮先尝试分天，再尝试分天同时放宽步行，仍有缺段时尝试仅放宽步行。若先前分天成功且仍缺段，下一步保留分天。首次放宽默认从 25 到 30 分钟。仅当缺段变少时替换预览，未点击应用顺序前不改变已保存行程。重算后的 config.retry_days 和 config.retry_walk 表示实际采用的调整，limit 记录原始输入。福冈机场附近过夜属于临时换乘点，会多出一个路段，单独以 gateway/ 标识。住宿需自行安排。

当已有缺段且后续估算时间已超过结束时间，查不到车时会补查白天候选。reference 为真的路段只可独立参考，不表示可按该顺序连续乘坐。整组仍有缺失时不会报告全程用时。

方向不同的航线和船班分别维护。固定离线测试对正向和反向分别检查 known_gaps 和 reverse_gaps。接驳车行驶和等待时长为估算，需事先预约。航班和船班仅选取参考时刻，未接入实时余票、天气、停航和检修日历。

- [British Hills 交通及预约](https://www.british-hills.co.jp/temporary/access/)
- [五岛福江机场时刻表](https://www.fukuekuko.jp/contents/flite/)
- [五岛旅客船 TAIYO](https://goto-ryokyakusen.com/newtaiyo/)
- [初岛定期船](https://www.hatsushima.jp/)

## 接驳与增量计算回归

启动本地站点后，在项目根目录执行以下命令。输出目录需要尚未创建。

```powershell
python -X utf8 tests/browser_atlas_incremental.py
python -X utf8 tests/atlas_regression.py --random 20 --out route-reports/cold
python -X utf8 tests/atlas_regression.py --baseline route-reports/cold/report.json --retry --taxi --out route-reports/access
```

增量测试检查相同行程复算、修改终点、反向查询和步行限制变化的查询数，并验证乡村公路接驳及跨海拒绝。缓存保存在浏览器内存，刷新后重新计算。比较耗时时应使用同一批点、相同重试策略并注明设备。

出租车默认关闭。单独使用 --taxi 只尝试接驳，配合 --retry 时在其他重试之后尝试。道路可连通才提供估算。预算按首公里 500 日元、超出每 250 米 100 日元估算，等车按 5 分钟计算。实际车费、通行条件和可叫车情况请另行确认。检查 report.json 的 diagnostic、taxiBudget 和 config.retry_taxi，并通过 legs.csv 获取缺段起终点。诊断只反映当前搜索条件。

- [三宅岛航班参考，2026 年 12 月](https://central-air.co.jp/.assets/2026-12%E4%B8%89%E5%AE%85%E5%B3%B6%E3%83%BBMiyakejima.pdf)
- [淡岛海洋公园渡船信息](https://marinepark.jp/enjoy/information/)

## V2.7–V2.9 全国样本与云端六轮合并回归

启动本地站点 8793 端口，使用独立的空输出目录。在需要比较的两个版本各执行一次批量测试，第二次读取第一次保存的样本。默认四个独立 Chrome 进程，低内存设备可在两次测试中同时指定 --workers 1。

```powershell
python -X utf8 tests/atlas_batch.py --out route-reports/baseline
python -X utf8 tests/atlas_batch.py --baseline route-reports/baseline/report.json --out route-reports/replay
python -X utf8 tests/atlas_compare.py route-reports/baseline/report.json route-reports/replay/report.json
```

首轮按种子 20261230 选 100 组，每组 5–10 个点。重放使用原选点、原始顺序及相同的日本出发日期。一次页面会话记录默认规划和用户点击重试后的结果。当前默认每段累计步行 60 分钟，常规重试尝试分天和出租车。旧版报告使用 25 分钟，重试时放宽到 30 分钟。未启用的选项不会自动采用。

- comparison.md 比较覆盖率、无缺段组数和耗时。groups.csv 保留各组 ID，missing.csv 保留未接通点对及已找到的前段。
- 部分可达的前段不计为成功。独立参考段和需要核对的班次可同时出现。没有缺段也可能超过结束时间，不能据此承诺当天可走完。
- 写入报告后，发现新增缺失点对时命令会返回非零状态。先核对两版实际顺序，顺序调整也可能引入此前没有查询过的点对。
- 浏览器测试用的是本机交通包，部分票价、街道和 Google 底图由测试数据模拟。未使用正式用户账号。测时可能受到同时运行的其他任务影响。

### 专项检查

```powershell
node --test tests/*.test.js
python -X utf8 tests/browser_atlas_fares.py
python -X utf8 tests/browser_atlas_ogijima.py
python -X utf8 tests/browser_atlas_boarding.py
python -X utf8 tests/browser_atlas_incremental.py
```

票价测试为各组模拟报价使用不同的出发分钟，避免路线缓存跨报价复用。登船测试从美西时区发送 18 组输入给本机与服务器计算端，按日本当地时间比较完整结果。灯塔附近的验证道路优先于 40 分钟参考值。扩大港口搜索半径后仍须保留这个例外。

### 交通资料及限制

- [濃飛巴士](https://www.nouhibus.co.jp/route_bus/shirakawago/)提供白川乡方向参考班次。只采用部分停靠班次，旅行前需核实日期和预约。
- [早川町](https://www.town.hayakawa.yamanashi.jp/people/taffic.html)列出奈良田温泉与下部温泉站的接驳。候车及乘车用时用估算值。
- [东海汽船](https://www.tokaikisen.co.jp/boarding/searoute/)提供伊豆大岛航程信息。元町港和冈田港都是候选，须确认当日使用的港口。
- [乘鞍高原至畳平](https://www.alpico.co.jp/traffic/news/1550/)按 2026 年 7–10 月的参考季节过滤山顶接驳。该月度规则未接入其他年度变更、实时天气和临时停运。
- 全国枢纽索引随交通包在内存中建立。按区域加载公交、优先搜索两端接驳及干线，失败后回退到有搜索上限的完整图。只对已建模的海峡和离岛检查跨海步行，不覆盖日本所有水域。

### 车站接驳和预设对照测试

在本地服务启动后运行。指定旧报告时沿用其样本和日期，批次目录应使用新的名称。

    python tests/atlas_batch.py --baseline route-reports/walk60-all/report.json --site http://127.0.0.1:8793 --workers 3 --out route-reports/paired
    python tests/atlas_compare.py route-reports/walk60-all/report.json route-reports/paired/report.json
    python tests/atlas_walk_replay.py route-reports/walk60-all/report.json route-reports/paired/walk.csv
    node tests/atlas_preset_replay.js

步行复测使用历史缺段中超过 1600 米的最近站接驳，保留进站和出站两个方向。超出 60 分钟理论范围的样本直接记为 distance。start 和 end 表示起点或终点附近无法匹配道路，disconnected 表示没有连通道路。步行段通过并不代表完整行程通过，还需要预留其他步行、等待与换乘时间。

预设对照使用同一份全国铁路图，选取东京 12 个站点中每两个站点的一个方向。关闭与开启扩展搜索各计算一次，不加入纯步行候选。distinct 按各预设的线路、时间、步行、换乘或费用是否不同计数。priced 为成本最低预设能给出数字票价的组数，包括估价。此测试不代表日本全国的票价覆盖率。

### V3 配对回放

    python tests/atlas_batch.py --site http://127.0.0.1:8794 --baseline route-reports/multi-final/report.json --workers 3 --out route-reports/v33-main
    python tests/atlas_compare.py route-reports/multi-final/report.json route-reports/v33-main/report.json --allow-walk-change

默认拒绝对比步行限制不同的运行。上面的显式选项用于比较版本默认值，报告同时注明两版连续和累计步行上限。若只比较算法，给新版批次传入 --walk 60，并在对照时移除 --allow-walk-change。预设和选点保持不变。测试按页面顺序尝试可用重算动作，记录最终采用的结果。

plan_seconds 从点击规划计到结果出现，包含等待浏览器及数据请求，重试阶段记录累计值。seconds 另含启动地图和准备行程的时间。后台补画路径不计入规划用时。P95 采用向上取整的顺位。历史回放无法排除设备并发、缓存和网络波动。
