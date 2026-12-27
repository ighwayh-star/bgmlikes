# 巡礼地图 Google 配置

`/atlas` 只加载 Google Maps JavaScript API。底图上的商家、建筑和道路由 Google 提供，巡礼截图和坐标来自项目快照。没有接入 Places API，也没有第二套底图。旧版独立页面 `/map` 不在这次迁移范围内。

## 本地启用

1. 在 [Google Cloud](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com) 选择已开启结算的项目，启用 Maps JavaScript API。
2. 在[凭据页](https://console.cloud.google.com/apis/credentials)创建浏览器密钥。应用限制选择网站，按实际访问地址允许 `http://127.0.0.1:8793/*` 或 `http://localhost:8793/*`。API 限制只允许 Maps JavaScript API。上线使用独立密钥和实际站点来源。
3. 将下方设置写入项目根目录的 `.env` 并重启服务。[巡礼地图](http://127.0.0.1:8793/atlas) 自动读取服务端配置，所有标签页均无需手动填写密钥。

如果个人保险库向服务进程注入了 `GOOGLE_API_KEY`，可在本机 `.env` 设置 `ATLAS_USE_GOOGLE_API_KEY=1` 并重启服务。此时未设置 `GOOGLE_MAPS_BROWSER_KEY` 时会自动使用该变量。地图配置接口会将密钥发送到浏览器，仅适用于已限制网站和 Maps JavaScript API 的浏览器密钥。不要用此选项暴露通用服务端密钥。

```dotenv
GOOGLE_MAPS_BROWSER_KEY=
GOOGLE_MAPS_MAP_ID=
GOOGLE_MAPS_MINIMAL_MAP_ID=
GOOGLE_MAPS_DETAILED_MAP_ID=
```

浏览器密钥会随网页配置公开下发，不要填入服务端密钥。地图加载可能产生费用，请在 Google Cloud 中设置配额并检查用量。

## 云端样式

在与浏览器密钥相同的项目中，进入 [地图样式](https://console.cloud.google.com/google/maps-apis/studio/styles)，分别将下列浅色样式 JSON 导入新样式，保存并发布。到 [地图管理](https://console.cloud.google.com/google/maps-apis/studio/maps) 创建 JavaScript 矢量地图 ID，分别关联对应样式。将地图 ID 填入项目根目录的 `.env` 并重启应用。样式 ID 和 API 密钥都不能代替地图 ID。

| 选择 | 导入文件 | 环境变量 |
|---|---|---|
| 自适应（优先配置） | [adaptive.json](google-maps/adaptive.json) | GOOGLE_MAPS_MAP_ID |
| 极简 | [minimal.json](google-maps/minimal.json) | GOOGLE_MAPS_MINIMAL_MAP_ID |
| 详细 | [detailed.json](google-maps/detailed.json) | GOOGLE_MAPS_DETAILED_MAP_ID |

自适应样式按 Google 缩放级别控制标签。公园与景点从 13 级、学校从 15 级、公交站从 17 级、零售从 18 级、餐饮与楼名从 19 级开始允许显示。具体可见性还取决于 Google 数据和标注避让。极简隐藏兴趣点标签，详细保留 Google 默认标识。若需要进一步调整 POI 密度，在云端编辑器的地图设置中调整，该项不能随 JSON 导入。

自适应和极简无 ID 时对应按钮禁用。详细无 ID 时使用标准 Google 地图。手动切换底图会重新创建地图实例，可能新增地图加载计费。缩放及巡礼图层开关不会重建地图。用户偏好按本站账号保存在本机浏览器，访客共享本机访客设置。

## 验证

- 启动项目后运行 `python tests/browser_atlas.py --stub`，使用本地模拟的地图接口验证交互，不向 Google 发出请求。
- 配置好服务端浏览器密钥后运行 `python tests/browser_atlas.py` 使用真实地图。此模式会加载 Google 地图并可能产生费用。
- 手动检查作品全景、主题遮罩、地点分组、截图切换、空白关闭详情和行程路径。地图缩放使用原项目的 512 像素世界坐标，Google 原生级别比项目级别高一级，实际最大级别取决于地区和设备。

## 区域巡礼

地图搜索框支持区域、作品和地标。点选区域后，地图高亮该范围，列表按作品汇总范围内的地标。切换「只看我的作品」保留边界。展开作品可逐个查看场景，「查看作品全览」会暂时离开区域，返回时恢复。点击「退出区域」恢复搜索结果和原视角。

- **行政区**。来源为国土交通省「[国土数値情報（行政区域データ）](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html)」2026 年 1 月版，合并、简化并转换名称后使用。部分边界为暂定值，边界附近统计可能有偏差。地标数按坐标记录统计，同址不同截图可计多条。
- **商圈**。在 `web/atlas-regions.js` 的 districts 中维护站区中心、别名和手绘轮廓。坐标顺序为经度、纬度。轮廓供规划参考。
- **巡礼区**。在 hubs 中配置候选中心。按当前地图快照计算中心 1500 米内的密度聚类，15 米网格去重，取距中心 650 米内最近的核心点所在簇，邻域 180 米、最少 4 格。沿地标缓冲区提取轮廓。切换个人筛选只改变显示和统计。没有足够密集的独立点时显示提示。
- 浏览器从同站的 `/atlas-regions/index.json` 获取名称索引，选中行政区后按 ID 加载其边界。未接入 Places 或 Geocoding。JS 在现有 Canvas 图层绘制轮廓。
- 生产环境只需要 `web/atlas-regions.zip` 和现有 Python 标准库。更新时从上述来源下载全国 SHP 文件并解压，在独立构建环境中执行以下命令。输出目录与压缩包同名。仅部署压缩包，更新区域脚本的缓存版本、来源链接和年份。

```sh
python -m pip install pyshp "shapely>=2.1" opencc-python-reimplemented
python scripts/build_atlas_regions.py data/N03-20260101.shp data/atlas-regions
python -c "import shutil; shutil.copyfile('data/atlas-regions.zip','web/atlas-regions.zip')"
```

本地服务启动后运行 `python tests/browser_atlas_regions.py`，使用模拟地图和实际地标快照验证搜索及交互。

## 批量选择

在「我的作品」或「添加作品」点击「多选作品」。全选和反选作用于当前匹配的所有记录，包括未加载的分页。换关键词或收藏状态会保留已选项目。临时查看可以通过顶部的 × 移除作品，或通过 ＋ 返回列表调整选择。批量显示、隐藏、移除会修改偏好。登录用户通过 `PUT /v1/pilgrimage/preferences/batch` 一次写入变更，服务器核对账号并在同一事务中更新。游客仅保存到本机。

在作品详情、临时多作品地图、区域巡礼、想去、到访或行程列表点击「多选地点」。点击列表、圆点和截图可以切换选择，分组复选框支持半选。区域多选时可在搜索框直接切换区域。选择按作品和地标 ID 去重，同坐标的不同镜头仍是独立记录。

- 「想去」「已到访」按新增方式合并已有记录。「加行程」打开目标行程列表，保留已有顺序，追加新地点。
- 「更多」可仅查看选中地点、取消想去或取消到访。在行程中还可从当前行程移除。移除操作需要确认，保留地点笔记。
- 临时选择只保存在当前页面，退出多选或切换主导航后清空。云端同步使用现有个人档案机制。
- 前端验证可运行 `python tests/browser_atlas_batch.py`。后端的批量更新、账号隔离和无效 ID 拒绝写入由 `tests/test_pilgrimage.py` 覆盖。

## 个人标记

在地图显示设置中切换「个人标记」。粉色爱心表示想去，绿色对勾表示已到访，紫色旗帜表示已加入至少一个行程。同一条记录可以显示多个图标。开关按账号保存在当前浏览器，关闭只影响地图展示。

普通地图在圆点上方绘制标记。截图加载后，标记移至截图左上角。缩小时优先展示有记录的地标，过密的标记会避让，放大可查看更多。智能避让模式的角标对应当前展示的截图。临时多选保留蓝色对勾。

运行 `python tests/browser_atlas_status.py` 可在独立游客会话中验证状态叠加、移除和开关持久化。
