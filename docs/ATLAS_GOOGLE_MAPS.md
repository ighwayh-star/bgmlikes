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
