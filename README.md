# 🌸 bgmLikes · 动画推荐与圣地巡礼

> 🖥️ **在线体验**：[https://bgmhiway.asia](https://bgmhiway.asia)　·　💻 **GitHub**：[ighwayh-star/bgmlikes](https://github.com/ighwayh-star/bgmlikes)

bgmLikes 可以用你的 Bangumi 公开收藏推荐下一部动画，也能把看过的作品变成一张取景地地图。找到喜欢的场景后，可以按话数对照截图、收藏地点、安排行程，到访后留下笔记。

| 想做什么 | 入口 | 账号要求 |
| --- | --- | --- |
| 找下一部动画 | [个性化推荐](https://bgmhiway.asia/likes) · [每日放送](https://bgmhiway.asia/daily) | 浏览无需登录，推荐可输入 Bangumi 用户名 |
| 查取景地、规划旅行 | [日本自建底图](https://bgmhiway.asia/atlas/japan) · [Google 底图](https://bgmhiway.asia/atlas) | 游客可浏览和本地记录，跨设备同步使用独立巡礼账号 |
| 给看过的动画评分 | [快速打分](https://bgmhiway.asia/rate) | Bangumi 授权登录后，评分会写回 Bangumi |
| 学习日语、复习词汇 | [日语学习](https://bgmhiway.asia/japanese/) | 使用 Bangumi 授权登录 |

![推荐页](https://bgmhiway.asia/pics/article_likes.jpg)

## ✨ 功能一览

### 🗺️ 圣地巡礼地图

日本版使用 MapLibre 和自托管的 Protomaps 矢量瓦片，底图数据来自 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。浏览器按视野读取地图，无需连接 Google 地图服务。两个入口共用本站账号、作品和巡礼档案。日本以外的地点建议使用 Google 版。

支持按行政区、商圈和巡礼区搜索，批量选择作品和地点，在地图上查看想去、到访和行程标记。以《孤独摇滚！》为例，在地图中搜索作品，选中后可以看到取景地的整体分布。点击地点分组放大到街区，或切换到「话数区分」按剧情查找。点地图上的截图可以放大查看，点空白处返回并保留当前视野。

- **导入我的作品**　注册巡礼账号后，打开「我的 → 导入 Bangumi 作品」，填写公开用户名或 UID。导入范围包括「看过」「在看」的动画，以及已看完的书籍、游戏和影视作品。地图只展示能匹配到地标的作品。
- **调整地图**　可以手动添加、移除或隐藏作品。截图预览默认随缩放在智能避让与全部预览之间切换，也可手动固定模式或只看地标。
- **规划与记录**　通过地点旁的「…」标记想去、到访或加入行程。支持多条行程、顺序调整、地点导航、到访日期、笔记和实景对比拍摄。照片仅在本机处理。
- **智能规划**　在行程内添加至少两个地标，点击「智能规划」。可选择起终点、返回出发地、日期与时间、停留时长、步行上限和合并半径。东京可用都营铁路、巴士和部分社区巴士时刻表，可选 JR、东京 Metro 等铁路估算。支持浏览器与服务器两种计算方式。先比较四种方案及地图时间轴，点「应用顺序」才写入行程。详见[路线服务和限制](docs/ATLAS_PLANNER.md)。
- **同步与备份**　登录后自动保存档案，其他设备可用同一巡礼账号继续。游客记录可在个人档案中合并。跨站迁移请先导出 JSON，再在目标站导入。文件包含地点、笔记与行程，不含照片和作品偏好。

**登录巡礼地图**　新用户可直接选择「使用 Bangumi 登录」，首次授权会以 Bangumi 用户名创建免密码巡礼账号。已有巡礼账号请先用密码登录，在「账号」中选择「绑定 Bangumi」，之后两种方式都能打开原档案。每个 Bangumi 账号只能绑定一个巡礼账号。同名账号不会自动合并。使用密码注册时请保存只显示一次的恢复码。

**收藏来源**　绑定登录不会更改收藏来源。导入公开收藏不会修改 Bangumi 账号。每个巡礼账号可设置一个收藏来源，默认每天更新，更换来源会替换自动导入的列表，保留手动偏好和巡礼记录。

地标与截图来自 [Anitabi 动画巡礼地图](https://www.anitabi.cn/)，快照读取参考 [boiboif 的数据结构说明](https://boiboif.github.io/anitabi-app/anitabi-api)。[覆盖率调查](docs/ANITABI_COVERAGE.md)记录了不同数据源的差异。仓库不包含完整地标库或动画截图，使用时请遵循来源方的授权与署名要求。

### 📚 日语学习

按每日计划学习教材、复习词汇，或导入私人阅读材料。学习进度按账号保存，可选配浏览器提醒。自建时可单独关闭此模块，详见[实现与运行说明](docs/JAPANESE_IMPLEMENTATION.md)。

### 相似动画插件

在 Bangumi 动画详情页的角色介绍下方查看相似作品、评分与推荐理由，支持 bgm.tv、bangumi.tv 和 chii.in。[安装说明与源码](userscripts/README.md)

#### Bangumi 站内组件「相似动画」

[启用站内组件](https://bangumi.tv/dev/app/7432)。启用后打开动画条目页，即可浏览「相似动画」区域。组件通过 bgmLikes API 获取推荐，根据标签和相似用户寻找相似作品。

推荐以紧凑卡片展示封面、名称、评分和标签，可横向滚动；点击卡片进入对应条目，区域提供折叠和「查看更多」入口。

组件无需登录，不读取个人收藏和账号信息，不主动采集浏览器指纹，也不包含广告或第三方统计代码。

![相似动画站内组件截图](docs/QQ20261224-094515.jpg)

### 🎯 个性化推荐

- 输入任意 Bangumi 用户名 → 抓取公开收藏 → **协同过滤 + 标签偏好 + 观看年份拟合 + 热度抑制**，一次产出 300 部候选
- 每次渲染 15 张，**滚动渐进加载**；🔄 **刷新**按钮随机重挑一组
- 登录后卡片右上角 ✕ 把不感兴趣的动画移出推荐池（恢复区可找回）；⬇ **导出图片**把当前推荐列表画成 JPG 发帖分享
- 点击卡片弹出**简介浮窗**：评分 / 日期 / 标签 / 剧情简介 / 相似动画，右上角图标一键打开 Bangumi 条目或跳 B 站搜索

![简介浮窗](https://bgmhiway.asia/pics/article_modal.jpg)

### ⭐ 10 星快速打分

- 浮窗底部内置 10 星打分器，点击即「标记看过 + 评分」，**直接写回你的真实 Bangumi 账号**，清除评分一键撤销
- 独立打分页 `/rate`：中 / 日 / 英文名实时搜索 + 热门列表，逐卡快打

![浮窗打分](https://bgmhiway.asia/pics/article_modal_rated.jpg)

### 📺 每日放送

- 今日 / 昨日分组追踪番剧更新，**本季全览**整季新番一目了然；不追的 ✕ 隐藏（灰化可恢复），列表越用越干净

![每日放送](https://bgmhiway.asia/pics/article_daily.jpg)

## 🚀 快速开始（本地开发）

```bash
python -m pip install -r requirements.txt
# 复制 .env.example 为 .env，填入 BGM_TOKEN（https://next.bgm.tv/demo/access-token）

# 1. 数据准备（一次性）
python -m scripts.download_archive       # 下载并校验 Bangumi Archive
python -m scripts.import_archive         # Archive dump → subjects 表
python -m scripts.import_relations       # 条目关系 → subject_relations 表
python -m scripts.run_20k                # 20k 用户爬取（后台，1-3 天墙钟，看门狗自动重启）
python -m scripts.build_rated_table      # 爬取完成后构建评分表

# 2. 启动 API 服务（后台）
python -m uvicorn src.api:app --host 127.0.0.1 --port 8000

# 3. 打开 http://127.0.0.1:8000 输入用户名自测
```

### 启用巡礼地图

1. 日本版按[全国底图说明](web/tokyo/README.md)准备数据和前端依赖，入口为 `/atlas/japan`。Google 版按[地图配置指南](docs/ATLAS_GOOGLE_MAPS.md)启用 Google Maps JavaScript API，在本机 `.env` 设置 `GOOGLE_MAPS_BROWSER_KEY` 和三个地图 ID。若使用上面的 8000 端口，请在网站来源限制中允许 `http://127.0.0.1:8000/*`。无需 Places API。
2. 启动服务以初始化数据库，另开终端执行 `python -m scripts.update_anitabi`，完成后刷新 [本地地图](http://127.0.0.1:8000/atlas)。地图数据更新保留已下线地点的历史引用。
3. Linux 服务器可按[部署指南](deploy/README.md)启用两个 systemd 定时器。`bgmlikes-anitabi.timer` 每天 04:00 检查地图更新，`bgmlikes-personal.timer` 每 5 分钟检查到期的收藏订阅，并每天备份个人库，保留最近 14 份。

**迁移服务器时请保留 `data/` 和原有环境配置。** 地图库为 `pilgrimage.db`，巡礼账号、收藏、偏好与行程在 `pilgrimage.personal.db`。同机备份无法覆盖整机故障，建议另外保存异地副本。请勿将数据库、导出的个人档案、密钥或 `.env` 提交到仓库。

### 测试

在项目根目录运行 `python -m pip install pytest` 和 `python -m pytest tests -q`。浏览器回归测试还需 Playwright 和 Chrome。启动本地服务并指定端口 8793 后，可运行 `python tests/browser_atlas.py --stub` 和 `python tests/browser_atlas_sync.py`。独立账号测试 `python tests/browser_atlas_account.py` 使用临时数据库。

## 🧠 推荐算法（线上配置摘要）

```
User-CF：评分加权（打分矩阵 A 的 idf 乘子经 idf_in_score 可关）+ 相似度中心化（rate-5）+ KNN=200, λ=0
→ 候选过滤：排除已看 / nsfw（profile 无黄片口味时）/ 非日本动画 / 番外篇
→ franchise 排除：收藏过任一部 → 整系列不进候选；每系列只留第一部，续作/剧场版/番外一律排除
→ 推荐池：热度排名 rank ≤ 3000 的日本动画
→ 去热：渗透归一化 score = base/(df+1)^γ，γ 固定 1.0，分母只计重度用户（评分 ≥300 条）
→ 按 CF 分降序取 top-k
```

- 冷启动（口味 < 5 条）：回退流行度排序兜底。
- 宕机降级：Bangumi 实时拉取失败自动回退本地 2 万用户语料缓存，仍可出推荐（`source="cache"`）。
- 封面图中转：lain.bgm.tv 大陆直连超时，封面经本服务 `/img/{id}` 中转 + 磁盘缓存。

## 🛠 技术栈

Python · FastAPI · SQLite · NumPy / SciPy（User-CF）· 原生 JavaScript · Google Maps JavaScript API · FSRS

## 📁 关键文件

| 文件 | 职责 |
|---|---|
| `web/atlas.html`、`web/atlas-*.js` | 地图、截图预览、作品库、个人档案 |
| `src/pilgrimage.py` | 地标快照、作品搜索、地图配置与偏好 |
| `src/atlas_accounts.py`、`src/atlas_personal.py` | 巡礼账号、会话、作品导入与档案版本校验 |
| `scripts/update_anitabi.py`、`scripts/sync_atlas.py` | 地图增量更新、公开收藏刷新和个人库备份 |
| `src/japanese/`、`web/japanese/` | 日语学习接口、复习调度和页面 |
| `src/recommender.py` | 推荐引擎深模块（评分/过滤/去重/去热）+ 共享函数 |
| `src/api.py` | FastAPI 薄层（`/v1/recommend`、`/v1/health`、`/auth/*`、`/preferences/*`、`/daily/*`、`/img/*`、`/pics/*`、`/sitemap.xml`） |
| `src/auth.py` | Bangumi OAuth 登录 + 会话 + 偏好（独立 data/auth.db） |
| `src/bangumi_api.py` | Bangumi API 深模块（限流/重试/分页/400 兜底） |
| `src/dataset.py` | 数据源 seam（线上 API / SQLite 缓存双 adapter，宕机降级链） |
| `src/images.py` | 封面图中转（磁盘缓存 data/covers/） |
| `scripts/evaluate_product.py` | 产品路径评估（与线上同源，防漂移） |
| `scripts/crawl_users.py` / `run_20k.py` | 用户爬取 + 看门狗 |

## 📜 决策记录 & 运维

- 关键取舍见 `docs/adr/`（0001 IDF 加权、0002 冷门配额、0003 franchise 去重、0005 评分加权、0006 两区改版、0007 Bangumi OAuth 登录、0008 老动画可见性研究、0009 老动画标签打分层）。
- **Bangumi 授权**　按 [OAuth 部署说明](docs/DEPLOY-OAUTH.md) 配置客户端凭据、回调地址和会话密钥。巡礼地图共用 `/auth/callback`，未配置 OAuth 时仍可使用密码注册和登录。
- **本机代理坑**：检查 API 用 `curl`，或 `httpx` 加 `trust_env=False`——本机系统代理会对 127.0.0.1 返回 502。
- **看门狗**：`scripts/watch_server.py` 每 90s 健康检查、进程死了自动重启。
- **评分加权数据源**：需先跑一次 `python -m scripts.build_rated_table` 物化 `collections_rated_rate`；增量刷新后需重跑。
