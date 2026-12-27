# 东京巡礼底图试验

Windows PowerShell，在仓库根目录运行。已准备好数据时仅需最后一条命令。首次构建需要启动本地 8793 的巡礼服务，或将 compact 全量 JSON 保存到 data/tokyo-atlas.json。

```powershell
New-Item -ItemType Directory -Force data/tokyo/public
Copy-Item web/tokyo/package*.json data/tokyo/
Push-Location data/tokyo
npm.cmd ci --ignore-scripts
python -m pip install --target lib pmtiles==3.8.2
$env:PYTHONPATH='lib'
python ../../web/tokyo/extract.py 20261226
Pop-Location
.\.venv\Scripts\python.exe web/tokyo/serve.py
```

打开 [本地试验页](http://127.0.0.1:8794/)。日期参数选用 [Protomaps 构建列表](https://build-metadata.protomaps.dev/builds.json) 中仍可下载的 v4 构建。仅适配瓦片数据在叶目录之前的 clustered 存档。提取时通过 curl.exe 分段下载，缓存放在 data/tokyo/日期 目录。生成的 PMTiles 和依赖都保存在 git 忽略的 data 下。修改前端代码后重启试验服务以刷新静态文件。

底图来自 [Protomaps](https://protomaps.com/) 和 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，遵循 ODbL。巡礼数据沿用项目 Anitabi 快照和 CC BY-NC-SA 4.0 署名。MapLibre GL JS 使用设备字体，浏览器只向本机发请求。预览图由本地服务按快照索引从 image.anitabi.cn 取回，离线时仅显示文字。未连接账号、写入收藏或更改主站。若迁移到静态托管，需要支持 HTTP Range，另行保留预览图接口。

验收时禁用浏览器代理，依次切换五个街区，确认 tokyo.pmtiles 返回 206，点击彩色圆点查看截图，再点击空白关闭。关闭巡礼点检查商家标注，在 15 至 22 级之间缩放。源数据最高 15 级，更高层级放大矢量几何，不会增加原始数据没有的店铺。

## 日本全国本地版

[全国版入口](http://127.0.0.1:8793/atlas/japan) 和 [Google 版](http://127.0.0.1:8793/atlas) 共用主应用、登录会话和本地存储。底图只覆盖日本，作品和个人档案仍保留全部地点。封面、头像和截图由浏览器向 Anitabi 请求。主应用运行时无需另外启动 8795，前提是已准备好 data/tokyo/japan 下的底图和前端依赖。

在仓库根目录运行以下命令启动主应用。

```powershell
.\.venv\Scripts\python.exe -m uvicorn src.api:app --host 127.0.0.1 --port 8793
```

底图构建完成后，在仓库根目录执行 `python web/tokyo/assets.py` 即可准备前端依赖。需要独立预览和跳转入口时，另开终端执行 ` .\.venv\Scripts\python.exe web/tokyo/serve.py --japan `，将前端依赖复制到对应目录，同时启用 8795 的跳转入口。独立试验页保留在 [8795/index.html](http://127.0.0.1:8795/index.html)。运行 `python -X utf8 tests/browser_atlas_japan.py` 验证主应用，运行 `python -X utf8 web/tokyo/check_japan.py` 验证独立试验页。

首次构建先执行上面的 npm ci 及 pmtiles 安装命令，在 data/tokyo 目录执行以下操作。日期换成 Protomaps 仍然提供的 v4 版本，两个命令须使用同一日期。

```powershell
python -m pip install --target lib shapely numpy
$env:PYTHONPATH='lib'
python ../../web/tokyo/japan.py 20261226 --estimate
python ../../web/tokyo/japan.py 20261226
```

脚本依据 web/atlas-regions.zip 的 47 个都道府县边界选择相交的 z11 瓦片并下载至 z15，低倍附带周边背景。高倍只保证日本覆盖范围，海上和国外会缺少细节。独立试验页的地标按同一瓦片范围筛选，不作严格国界判定。作品搜索限于此快照中有地标的作品。都道府县跳转使用主要陆块，离岛可搜市町村。

独立试验页首次运行服务会从 8793 保存 data/japan-atlas.json。更新地标时从 8793 重新获取快照并重启 8795。地图与地标没有自动同步。浏览器访问本机数据，只有点开截图时本机后端需要联网。data/tokyo/japan 为独立运行目录，依赖和构建数据均未纳入 Git。jp-日期 目录为断点续传缓存，生成后可清理。构建新版请先停止读取底图的服务，完成后重新启动并刷新，防止客户端同时读取不同版本的分段数据。
