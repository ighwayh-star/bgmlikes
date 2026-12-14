# bgmLikes 相似动画用户脚本

版本 0.2.2。两个版本任选其一。「相似动画」显示在「角色介绍」下方，没有角色列表时显示在简介和收藏盒下方。默认展示 5 部作品，点「查看更多」最多展示 10 部。

[安装浏览器用户脚本](https://raw.githubusercontent.com/ighwayh-star/bgmlikes/main/userscripts/bgmlikes-similar.user.js) · [查看站内组件源码](bgmlikes-gadget.js)

推荐由开发者自建的 bgmLikes 服务提供，结合动画标签和共同观看数据生成。插件不读取个人收藏或 Bangumi 登录凭据，不主动采集浏览器指纹。服务会收到条目 ID、IP 地址及常规网络请求信息。

## Bangumi 站内组件

在 Bangumi 开发者平台创建应用，类型选择「组件」，将 `bgmlikes-gadget.js` 的完整内容粘贴到 JavaScript 代码栏，保存后启用并在动画条目页查看。拟公开分享时按平台流程提交审核。

站内组件支持 [bgm.tv](https://bgm.tv/subject/400602)、[bangumi.tv](https://bangumi.tv/subject/400602) 和 [chii.in](https://chii.in/subject/400602) 的 HTTPS 动画详情页。推荐链接保留当前域名。请在组件设置中勾选「组件会调用第三方脚本 / API」。组件请求 bgmLikes 推荐接口时不携带登录凭据，服务会收到条目 ID 和正常的网络请求信息。样式已包含在脚本内。

升级时先部署后端跨域配置，再将组件版本的「脚本」全文替换为新版并保存。仅更新脚本时，旧后端会阻止另两个域名读取推荐，此时可以点击「在 bgm.tv 查看本条目」。三个域名只共享公开的条目、相似动画和封面读取权限，登录与个人收藏接口沿用原策略。

## 浏览器用户脚本

在浏览器中安装 Tampermonkey、Violentmonkey 或其他兼容的用户脚本管理器，新建脚本，将 `bgmlikes-similar.user.js` 的完整内容粘贴并保存。打开 `bgm.tv`、`bangumi.tv` 或 `chii.in` 的动画条目页即可看到「相似动画」。

脚本向 `https://bgmhiway.asia` 匿名请求当前条目的相似作品，并从该站加载封面。无需 Bangumi 登录。旧服务过渡期内，bangumi.tv 和 chii.in 的封面使用普通图片请求，遵循浏览器的第三方 Cookie 设置。证据不足时显示「暂无相似动画」，服务不可用时可点击重试。

## 接口与维护

优先请求 `GET /api/subject/{id}/similar`。仅当服务器返回 FastAPI 的路由缺失响应时回退到旧详情接口，这时不展示推荐理由。「同系列参考」表示部分推荐来自同系列作品。服务端模型重载后重建索引和缓存，浏览器可缓存 15 分钟。

修改 `bgmlikes-gadget.js` 后在仓库根目录运行以下命令。浏览器测试需要 Playwright 和 Chromium，可设置 `CHROMIUM_PATH` 指向本地浏览器可执行文件。

```sh
python -m scripts.build_userscript
python -m pytest -q
python tests/browser_similar.py
python -m scripts.eval_similar
python -m scripts.eval_similar --coverage
```

发布时先更新 API 和推荐器、重启服务，再确认 `/api/subject/400602/similar` 返回 200 和理由字段。分别在实际动画、书籍和剧集页验收。出现冲突时可停用脚本，旧详情接口仍保留。
