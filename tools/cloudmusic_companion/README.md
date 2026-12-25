# 网易云歌词赏析入口（Windows）

在当前用户登录 Windows 后运行小型后台组件；网易云播放器处于前台时，在其窗口右上方显示「歌词赏析」。点击按钮打开 Edge 应用窗口，从当前窗口标题提取歌名和歌手；首次使用时请登录 Bangumi。页面自动选择首个歌名和歌手均匹配的搜索结果并开始赏析，结果可能属于同名的不同版本，可在列表中手动选择其他版本。点击入口会触发模型请求。

当前版本依赖本机 Python、pywin32 和 Microsoft Edge，窗口标题格式及播放器界面变化可能影响识别。应用窗口使用 Edge 的用户配置，其登录状态与其他浏览器可能不同。

退出后台程序：在任务管理器结束对应的 pythonw.exe，或使用 PowerShell 按命令行定位。关闭开机运行：删除当前用户注册表 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 下的 `BgmLikesCloudMusic` 值；不会影响网易云自身。
