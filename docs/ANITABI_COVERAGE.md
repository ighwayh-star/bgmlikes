# Anitabi 公开地标覆盖率调查

## 正式更新与历史地标

2026-12-25 已完成正式导入。运行 `python -m scripts.update_anitabi` 检查官网版本，也可用 `--source data/anitabi-1798156831246.json` 导入已验证的快照。旧的 `import_pilgrimage` 是全量替换工具，不适合日常更新。

- 索引版本未增加时不下载分块。更新时按索引大小顺序读取全部分块，按作品比较，只写入变化的记录。校验失败或作品数、地标数任一减少超过 10% 时中止。事务失败自动回滚。
- 变更前使用 SQLite 备份 API 保存到 `data/anitabi-backups/`。备份含账号作品偏好，请勿公开。备份不自动删除，需定期检查磁盘占用。恢复旧版本时先停止应用与任务，保留当前库的副本，避免覆盖后来修改的偏好。
- 当前数据在 `snapshot`，消失的旧 ID 在 `atlas_history`，重新收录后自动解除归档。网页加载时通过 `atlas?full=true` 一次读取同一版本的当前和历史数据。历史地标仅用于解析旧记录。网页本地收藏和行程仍需单独迁移。
- Windows 本机任务 `bgmLikes-Anitabi-Daily` 使用当前账号，每天 04:00 检查，错过后在可运行时补跑。需要账号登录和网络连接。运行日志在 `data/anitabi-update.log`。浏览器刷新后重新匹配已同步的 Bangumi 收藏，未同步的新收藏仍需在作品库中同步。

## 2026-12-25 官网地图快照复查

按 [boiboif 的格式说明](https://boiboif.github.io/anitabi-app/anitabi-api) 实测 [官网索引](https://www.anitabi.cn/d/g.json) 的版本为 1798156831246。每块 250 部，共 7 块。1,589 部作品的 54,189 个地标全部匹配坐标和明细，含图 49,878 个。《孤独摇滚！》有 414 个，公开 points/detail 同轮返回 82 个。

运行 `python -m scripts.stage_anitabi` 仅生成候选文件 `data/anitabi-<版本>.json`。已有原始文件时用 `python -m scripts.stage_anitabi --offline data/anitabi-stage` 复查，无需再次联网。使用临时库测试导入时必须给 import_pilgrimage 指定独立的 `--db` 路径。官网前端格式可能变化，不能视为有兼容性承诺的开放 API。

与 2026-08-07 快照对比，新增 83 部，缺少 1 部。按作品和地标 ID 联合比较，新增 4,296 条，缺少 166 条。正式更新前应核对旧收藏和行程的引用，并处理 works 缓存覆盖新字段的情况。此次仅验证临时库，未更新运行库。

同轮读取 https://api.anitabi.cn/bangumi/{id}/lite 与 /points/detail。总数取 pointsLength，含图取 imagesLength，详情取数组长度，坐标按原始 geo 完全一致去重。每部作品详情 ID 均无重复。样本非随机，数据会更新，不能推算全站覆盖率。

| ID | 作品 | 总数 | 含图 | 详情 | 不同坐标 |
|---|---|---:|---:|---:|---:|
|328609|孤独摇滚！|414|414|82|78|
|115908|吹响吧！上低音号|583|582|85|80|
|27364|冰菓|84|78|50|49|
|160209|你的名字|114|114|86|86|
|326|攻壳机动队 S.A.C. 2nd GIG|2|2|2|2|
|1606|凉宫春日的忧郁 2009|100|100|69|69|
|302|龙猫|7|4|5|5|
|37785|来自新世界|13|13|6|6|
|262897|摇曳露营△ 二期|1073|1071|234|232|

全部样本的 litePoints 都包含在详情中。328609 再加 haveImage=true 仍为 82，本地缓存 82 个 ID 与实测完全相同。328609 和 115908 的旧路径 /points 均返回 404。没有证据表明按固定比例、按是否含图或按坐标唯一性返回。单作品完整清单获取方式待官方确认。

- [开放文档](https://navi.anitabi.cn/docs/api/) 仅列出 haveImage 筛选，未说明分页和详情选择规则。
- [同类问题 #83](https://github.com/anitabi/anitabi.cn-document/issues/83) 调查时仍开放，无回复。
- [全地图问题 #45](https://github.com/anitabi/anitabi.cn-document/issues/45) 讨论全站获取，不代表单部作品限制。
- [更新故障 #93](https://github.com/anitabi/anitabi.cn-document/issues/93) 讨论 404，不能据此推断本次成功响应的差异。

建议保存总数、实际地标数和更新时间，旧缓存缺失总数时按未知处理。对不完整作品显示“已加载 X / 官方收录 Y”，附官方地图 https://anitabi.cn/map?bangumiId=328609 等链接。不要把缺少的记录当成已知坐标。

## 按 BangumiSubjectId 查询与分页复查

对 328609 的 points/detail 分别请求无参数、?page=2、?offset=82&limit=82、?limit=414。四次 HTTP 200，均为 82 条，ID 及顺序完全一致，ETag 均为 8d99f848574c13128f169916ccec37a6。以上参数没有产生新地标，不应循环翻页。不能据此排除未公开的其他机制。

[首次引入详情接口的提交](https://github.com/anitabi/anitabi.cn-document/commit/00d3ff9ce819124f9119e01129de64361ff71734) 和现行文档均仅列 haveImage=true。复查 #83 无评论。[第三方对网页的历史观察](https://boiboif.github.io/anitabi-app/anitabi-api) 记录了前端组合索引和分块数据的流程，不能当作当前受支持的第三方接口。地图链接的 bangumiId 可用于定位作品，不保证公开 API 返回同一全集。

## Bangumi 官方资源

[OpenAPI v0](https://github.com/bangumi/api/blob/master/open-api/v0.yaml) 与 [Archive](https://github.com/bangumi/Archive) 未发现结构化巡礼坐标或镜头映射。不能从作品 ID 推导缺失的 332 条。

- GET /v0/subjects/328609/subjects 实测有漫画 241088、续集 537409、前传 718086，也有音乐、画集等。只展示候选，按 ID 独立匹配，用户确认后添加。不可合并为原作覆盖数。
- GET /v0/users/{username}/collections 可按 subject_type 和 type 过滤。保留 rate、tags 用于个人筛选。GET /v0/users/-/collections/{subject_id}/episodes 仅在本人授权后用于防剧透，不能把累计进度当作逐集记录。
- GET /v0/episodes 配合 subject_id 补标题。SP、MV、CD 等需单独匹配。GET /v0/indices/{index_id}/subjects 可按用户指定目录导入。
- Archive 的 Subject-relations 可离线建立关联索引，减少逐部请求。上线前按官方说明核对归档许可与更新频率。

## 本地快照试验

使用 [boiboif/anitabi-app 中的 2026-08-07 快照](https://github.com/boiboif/anitabi-app/blob/b70bda529ec91625d6607843de23409877e9e023/assets/data/bangumis-map-data.json)，原数据来自 Anitabi 及贡献者。SHA256 为 2094222c92ba0e9e20cb53263906ccfc076b9e3d9d7f5cc8b383647d2efdcb47。文件和数据库仅存 data/，不提交。公开部署前确认第三方数据与图片使用条件。

在项目根目录运行 python -m scripts.import_pilgrimage data/anitabi-20260807.json。导入器校验后事务替换 snapshot 表，保留 prefs、works。前端按索引分批读取，每次最多 40 部。已收录作品按地标 ID 合并既有 API 缓存（包括过期补充记录，不自动联网更新），未收录作品可点击联网补查。更新依赖手动导入快照。截图使用在线缩略图，离线仅含元数据。
