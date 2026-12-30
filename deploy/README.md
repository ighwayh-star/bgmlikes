# 部署到公网服务器

## 20 Mbps 共享出口与自建地图缓存

正式站在 eth0 上使用 `bgmlikes-qos.service`。网站 TCP 80/443、UDP 443 共用 12 Mbps，SSH 使用 1 Mbps，代理和其余流量共用 5.6 Mbps。各队列都可借用空闲带宽，总出口上限为 18.6 Mbps。只在原队列为 mq、接口与端口符合上述配置的服务器上使用。脚本位于 `/opt/bgmlikes/deploy/atlas-qos.sh`，可通过 `/etc/default/bgmlikes-qos` 设置 DEVICE 和 RATE_KBIT。使用 `tc -s class show dev eth0` 查看计数，使用 `sudo systemctl disable --now bgmlikes-qos` 停用并恢复默认多队列和 fq_codel。

先启动应用，再运行 `venv/bin/python scripts/build_atlas_parts.py --site http://127.0.0.1:8000`。本地开发默认端口 8793，可省略参数。此脚本只读取公开地图快照，先写入按作品位置分组的详情文件，再原子替换索引。分区索引不可用时，浏览器会回退到完整快照。重新生成时若修改了分区格式，请先移除 `data/atlas-parts.etag`。

将 `bgmlikes-atlas-parts.service` 和同名 timer 放入 `/etc/systemd/system/`，运行 `sudo systemctl daemon-reload`、`sudo systemctl enable --now bgmlikes-atlas-parts.timer`。每 10 分钟检查版本，未变化时不重建。正式站将 `atlas-parts.caddy` 放入 `/etc/caddy/`，在主域名配置块中加入 `import /etc/caddy/atlas-parts.caddy`，校验后热重载。只允许访问索引和指定格式的公开分区文件。未配置 Caddy 时应用也可提供这些文件。

## 日本自建底图

`/atlas/japan` 与 `/atlas` 共用后端。先按[构建说明](../web/tokyo/README.md)在本地生成全国底图并运行 `python web/tokyo/assets.py`，再将 `data/tokyo/japan/` 下的 `japan.pmtiles`、`coverage.json`、`maplibre-gl.js`、`maplibre-gl.css` 和 `pmtiles.js` 放入服务器同一相对路径。文件需让 www-data 可读。应用从 web/tokyo 加载样式和适配器，无需在服务器开启 8795 端口。

底图约 2.68 GB，独立于巡礼地标的每日同步。更新时在暂存目录验证 SHA-256，保留旧版以便回滚，维护窗口内成套更新底图和 coverage.json。反向代理必须保留 Range 和 Content-Range。可执行 `curl -sS -r 0-126 -D - -o /dev/null https://bgmhiway.asia/atlas-japan/japan.pmtiles` 检查返回码 206 和 127 字节响应。勿将整个 data 目录公开为静态目录。

## 巡礼账号和定时更新

地图支持独立用户名密码和 Bangumi 授权两种登录方式。密码注册和重置时仅显示一次恢复码。服务器保存 Argon2id 密码哈希、恢复码摘要和有效期 30 天的会话摘要。其他站点模块的 OAuth 登录不授予巡礼档案访问权。只有仍有有效旧站会话且有旧档案的用户可以在密码注册时勾选一次性接续。公开收藏来源并非身份凭证。

巡礼授权沿用本站 OAuth 配置和 `/auth/callback`，回调域名需与地图一致。启动时自动在 `pilgrimage.personal.db` 创建 `atlas_bangumi`（唯一身份关联）和 `atlas_oauth`（十分钟有效的一次性授权请求）。地图授权不保存 Bangumi 访问令牌。备份和还原时请保留整个个人数据库。

登录后打开 `/atlas`，个人档案通过 `/v1/pilgrimage/personal` 写入 `data/pilgrimage.personal.db`，以登录 UID 隔离。保存时校验版本，前台每 30 秒及窗口获得焦点时检查更新。游客数据不上传。不同站点迁移时在「我的 → 个人档案」导出 JSON，登录新站点后导入。档案包含想去、到访、笔记与行程，不含照片、浏览器设置和作品偏好。

`bgmlikes-personal.timer` 每 5 分钟检查距上次成功已满 24 小时的订阅。首次导入 Bangumi 公开收藏后默认开启，可在个人档案关闭。每个账号保存一个来源，更换时替换自动导入的作品，保留手动偏好和巡礼档案。不回写 Bangumi。每天首次运行备份个人库到同机 `data/atlas-personal-backups/`，保留最近 14 份。旧版显示偏好首次启动时复制到个人库。迁移时应保留两个数据库并限制备份访问权限，恢复旧备份后清空 atlas_sessions 使旧会话失效。检查任务用 `journalctl -u bgmlikes-personal.service`。

`make_services.sh` 会安装并启用 `bgmlikes-anitabi.timer`。任务按服务器本地时间每天 04:00 执行，错过后由 systemd 补跑。首次启动主服务并初始化 `data/pilgrimage.db` 后可执行 `systemctl start bgmlikes-anitabi.service` 立即检查。通过 `systemctl list-timers bgmlikes-anitabi.timer` 和 `journalctl -u bgmlikes-anitabi.service` 查看状态。

部署时包含 `scripts/`，并保留已有 `data/pilgrimage.db` 的历史地标与偏好。全新库只会导入当时官网可见的数据，无法重建更早的历史 ID。详见[更新和备份说明](../docs/ANITABI_COVERAGE.md)。公开使用前应确认 Anitabi 数据和截图的使用条件。

一键部署 bgmlikes 到东京 Ubuntu/Debian，启用 HTTPS + Bangumi OAuth 登录。

## 前提

- 服务器已开通，能 SSH 登录（root 或有 sudo）
- 域名 `bgmhiway.asia` 的 **A 记录已指向服务器公网 IP**，且已开 80/443 端口
- 本地已有项目代码（含 data/ 语料）

## 文件

| 文件 | 用途 |
|---|---|
| `setup_server.sh` | 装 Python/Caddy/venv/依赖（服务器端，root 跑） |
| `bgmlikes.service` | systemd 守护：uvicorn 绑 127.0.0.1:8000，开机自启、崩溃重启 |
| `Caddyfile` | 反向代理 + 自动 HTTPS（域名 → 127.0.0.1:8000） |
| `make_services.sh` | 装 systemd 服务 + 配 Caddy 并启动（代码 clone 好、.env 填好后跑） |
| `.env.server.example` | 服务器 `.env` 模板（含 OAuth 凭证位） |

## 步骤

1. **代码上服务器**：`git clone <你的仓库>` 到 `/opt/bgmlikes`（含 `deploy/`、`src/`、`web/`、`requirements.txt`）。
2. **填 `.env`**：`cp deploy/.env.server.example /opt/bgmlikes/.env`，填入：
   - `BGM_TOKEN`（主账号 PAT）
   - `OAUTH_CLIENT_ID` / `OAUTH_CLIENT_SECRET`（刚注册的应用）
   - `OAUTH_REDIRECT_URI=https://bgmhiway.asia/auth/callback`（与注册一致）
   - `SESSION_SECRET`（`openssl rand -base64 48`）
3. **数据**：把本地 `data/collections.db` 迁到服务器 `data/`（scp，3.8GB 需些时间）。
4. **装环境**：`bash deploy/setup_server.sh`（root）。
5. **起服务**：`bash deploy/make_services.sh`。

> 也可在服务器上重新爬/导入数据，省去 3.8GB 传输——见 scripts/。

## 验证

- `curl http://127.0.0.1:8000/v1/health`
- 浏览器开 `https://bgmhiway.asia` → 登录 → 隐藏 → 刷新 → 恢复
- OAuth 回调 `https://bgmhiway.asia/auth/callback`（注册时的回调地址）

## 安全

- `.env` 含密钥，已在 `.gitignore`，**别提交/外传**。
- `data/`（auth.db 含登录会话、collections.db）也在 gitignore。
- 部署完成后**务必轮换**曾在聊天里出现过的服务器密码/密钥。
