# 日语学习第一版：实现与运行说明

日期：2026-10-14。此文档记录已经写入源码的版本，区别于完整项目规划。网站新增入口为 `/japanese/`，使用既有 Bangumi OAuth 与 `bgmlikes_session`，没有新建账号系统。

## 已实现

- 首页及推荐、每日放送、评分页新增“日语学习”入口；功能关闭时隐藏入口。
- 今日学习、教材课程、词汇复习、私人材料、学习记录、提醒设置六个视图。
- Irodori A2/B1 全18课、63个学习指引。前两课的七个任务有经页码核对的中文说明、原创示例及小测；其余56个任务按官方 Can-do 活动定位原教材。
- 登录后阅读18课 PDF，播放256段 MP3；另有教材目录 PDF，共275份带 SHA256 校验的私有资产。
- 每天默认30分钟，复习8分钟、教材12分钟、官方原版活动10分钟。当天计划固定，预算修改对下一份计划生效。
- 未完成教材任务在后续日计划继续安排，漏学不叠加双倍时长；可选择今天的教材活动和私人阅读材料，已完成任务不能被替换。全部任务完成后进入阶段复习。
- FSRS 6.3.2，七张启动词汇卡、用户收藏词条、评级和下次复习时间；重复提交幂等。
- 私人文本、TXT/SRT/VTT导入；字幕导入去除时间标记，内容按纯文本保存与转义显示。
- 私人材料分段阅读、跨设备保存阅读位置、完成标记、选词收藏；未读材料可进入后续每日计划，笔记不自动进入阅读任务。
- 小测由服务端判分，保存答题快照和解释；重复请求幂等，错题可重新作答，订正后移出待订正列表。
- 按稳定 Bangumi user_id 保存计划、任务进度、词汇、材料和有效学习时长。
- 学习 API 的会话验证、同源与 CSRF 校验、材料接口鉴权、账号隔离。
- OAuth 登录可以通过本地白名单路径返回学习页，原站默认仍回到 `/likes`。
- 标准 Web Push 订阅、设备取消、测试消息与独立 Worker；按时区每日调度、完成后跳过、两小时有效期、有限重试、失效订阅处理。
- 退出账号时暂停该设备学习订阅；通知使用稳定 tag，已发出的消息不承诺撤回。
- 学习数据导出、SQLite 一致快照备份命令、独立 Worker systemd 配置。

## 当前边界

2026-10-14 已部署到 https://bgmhiway.asia/japanese/ 。服务器已配置 VAPID，API、Caddy 与提醒 Worker 正常运行。公网页面、静态资源、登录跳转和未登录教材鉴权已验证；真实用户登录后的学习操作、通知授权及电脑消息送达仍需实机验收。测试通过不代表通知已经送达。

暂未接入外部 AI、漫画 OCR、音视频剪辑。18课的教材和活动指引已接入，但只有前七个任务配有原创小测，其余活动需阅读原教材并按活动编号学习。原版专项通过官方活动/读物入口和用户私人材料提供，尚无完整现代 ACGN 片段题库。

课程完成表示完成学习任务，长期掌握程度仍需通过复习与真实阅读观察。后续优先补充课程解释、小测和适合使用的原文片段，再增加 AI 辅助解析。

## 本地运行

在项目根目录中使用现有推荐系统运行条件：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m scripts.prepare_japanese_assets --full --download
.\.venv\Scripts\python.exe -m uvicorn src.api:app --host 127.0.0.1 --port 8000
```

素材准备命令优先读取相邻 `jpns/resources/learning/irodori` 的缓存；其他目录用 `--source-dir`。`--full --download` 从固定官方地址补齐18课 PDF、目录与音频包，输出275份私有资产到 `data/japanese/materials`，保留来源、校验值与制作署名。`src/japanese/assets.json` 是资源映射，资料不放入 `web`。只准备样本时不加 `--full`；缺少本地素材时页面提供官方入口。

完整应用仍要求既有 `BGM_TOKEN`、推荐语料和 OAuth 配置。真实登录回调沿用现有公网配置。本地 UI 自动验证使用隔离的测试账号与临时数据库，不伪造生产登录。

## 增量部署

1. 核对服务器当前代码和 Python 版本；先备份原站配置、学习数据及现有数据库。
2. 更新代码，在现有 `/opt/bgmlikes/venv` 安装 requirements；不替换 auth.db 和 collections.db。
3. 在服务器运行 `python -m scripts.prepare_japanese_assets --full --download`，或传入已核验的缓存目录。文件与 `data` 目录须供既有 www-data 服务账号读写。
4. 在 `.env` 加入 `.env.example` 中的日语配置；初次私用建议填写 `JAPANESE_ALLOWED_USER_IDS` 为本人现有数字 ID，未填时任何已有登录用户都能使用自己的学习记录。
5. 重启既有 API 服务，验证 `/`、`/likes`、`/daily`、`/rate` 和 `/japanese/`。真实登录进入学习页，确认登录身份和账号隔离。
6. 配置推送并启用 Worker。先发送测试通知，再验证每日定时提醒；仅有订阅不算完成送达验证。

不要用 `tests.preview_app` 部署生产服务。它只是一份 localhost 浏览器测试夹具，不包含真实账号。

### 配置路径的留空行为

学习库和材料路径应留空时使用默认目录。若使用自定义材料目录，要在准备脚本添加 `--output-dir`，并在 `.env` 配置相同 `JAPANESE_MATERIALS_DIR`。

### 推送配置

在服务器私有终端运行：

```bash
venv/bin/python -m scripts.generate_japanese_push_keys
```

将输出公私钥保存到服务器 `.env`，并设置 `JAPANESE_VAPID_EMAIL=mailto:实际联系邮箱`。私钥不进版本库；服务重启使用同一组密钥。VAPID 的生成不修改原站 OAuth 配置。

将 `deploy/bgmlikes-japanese-worker.service` 安装为 systemd 服务并启动。该进程不导入推荐 API，不加载推荐模型，不读取用户的 Bangumi OAuth token。

在网站“提醒与设置”中启用本设备通知、保存每日提醒选项、发送测试消息。浏览器需要保持运行，系统需允许通知，服务器需可连接浏览器推送服务。

## 备份与恢复

```bash
venv/bin/python -m scripts.backup_japanese --destination /path/outside/project/backups
```

命令通过 SQLite backup API 复制数据库，并备份素材和资源映射。不包含 OAuth token、auth.db 或 .env；这些继续使用原站备份策略。应配置异机副本并定期演练恢复。

恢复时停止学习 Worker 与 API，确认目标路径，恢复学习库、素材和 assets.json，再重启并验证。不将学习库恢复操作用于替换旧站账号库或推荐语料。

## 验证结果

- 模块测试覆盖日计划并发幂等、漏学、进度保存、FSRS提交去重、账号隔离、同源/CSRF、素材鉴权、订阅取消、提醒过期与重试。
- 旧站接入测试使用隔离的账号/模型依赖，覆盖旧页面、OAuth默认返回及学习页返回、退出后保留进度、模块关闭。
- 当前30项自动化测试通过，包含课程目录、服务端判分与错题订正、材料阅读位置、任务替换、旧版本迁移与并发迁移、导出和旧站集成。
- 浏览器操作验证了教材iframe、第18课 MP3实际播放、小测与错题订正、选词收藏、阅读位置保存、今日材料替换与完成、纯文本转义、统计和390px手机布局。
- 275份资产的文件校验值与256段 MP3 文件头均已核验。
- 测试预览与真实 Bangumi OAuth、真实电脑推送有区别；上线时仍需执行真实链路验收。

运行测试：

```powershell
.\.venv\Scripts\python.exe -m pip install pytest
.\.venv\Scripts\python.exe -m pytest tests/test_japanese.py tests/test_japanese_learning.py tests/test_japanese_integration.py -q
```

浏览器回归脚本为 `tests/browser_japanese.py`，配合仅绑定 localhost 的 `tests.preview_app` 使用。学习库当前包含两版可重复执行的增量迁移；旧材料和进度保留。
