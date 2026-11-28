# Endfield-Material-Design-style-Local-Archive
注意，本项目为vibe coding产物，ai量极高，谨慎使用
EFMD Local Archive 是一个面向个人和家庭内网的自托管图像、音乐与文件库：它把普通文件夹变成分类，把本地媒体变成可浏览、可播放、可上传下载的私人档案馆，并提供安卓客户端、安卓 Server APK、局域网发现、HTTPS、登录权限和多语言界面。

项目定位
它不是网盘，也不是在线音乐平台，而是运行在自己电脑或手机上的本地媒体档案系统：

媒体文件始终保存在自己的磁盘或手机存储里。
不依赖云服务，不上传第三方。
电脑和手机在同一 Wi-Fi 下即可访问。
可以通过内网穿透在外部访问，但需要自己配置 HTTPS 和认证。
适合：

家庭照片、截图、扫描件归档
本地音乐、LRC 歌词、封面管理
旧手机改造成局域网媒体服务器
NAS / 小主机 / Windows 电脑上的私人媒体入口
想自己掌控数据、又不想折腾复杂媒体服务器的人
核心功能
媒体库
library/ 下每个一级文件夹自动成为一个分类。
图片按 EXIF 拍摄时间或文件时间排列。
音乐读取标签、封面、作者、专辑、年份。
自动读取同名 .lrc，逐行同步歌词。
图片网格按图片自身比例排布，查看器只缩放、不拉伸。
浏览器界面
首页、文件夹、搜索、连接、播放器完整响应式。
手机底部导航，播放器可关闭、下滑收起、安卓返回键收起。
支持 HTTP Range，音频可拖动进度。
深浅主题、8 套强调色、自定义颜色。
Android 12+ APK 内支持 Material You / 莫奈取色，不支持时回退默认。
六种界面语言：中文、English、日本語、Français、Deutsch、Русский；非中文标注为 AI 翻译。
文件管理
上传自动分流：
图片、音频、LRC → 媒体库
APK、EXE、MIDI、ZIP 等其他文件 → 共享区
共享区媒体可一键移入媒体库。
支持下载、删除、移动、重扫。
安装包下载中心：客户端 APK、Server APK、Windows Setup。
上传限制：单文件 2 GB，单次最多 30–40 个。
MIDI 与音频工具
上传 .mid/.midi，解析 Standard MIDI。
钢琴卷帘可视化。
客户端合成 22.05 kHz WAV，用标准 <audio> 播放，避免 Android WebView 的 Web Audio 静音问题。
浏览器内音频转换：WAV 16-bit PCM、MP3 192 kbps。
转换结果可直接下载或保存回媒体库。
Android 客户端
原生 APK，WebView 加载服务端页面。
UDP EFMD_DISCOVER_V1 自动发现局域网服务。
支持手动输入 http://、https:// 域名和 URL。
原生文件选择器、DownloadManager 下载。
证书异常弹窗：过期、未生效、域名不匹配、自签名、格式无效。
状态栏/导航栏适配 Android 15 edge-to-edge。
新 EFMD 自适应图标。
Android Server APK
内置 Node 18，不依赖 Termux 或电脑。
直接读取 /sdcard/EFMD/library。
前台服务保持运行。
监听 UDP 45888，可被客户端自动发现。
内置完整 server、文件管理、MIDI、转换、登录与配置页面。
仅 arm64，约 100 MB，需手动侧载。
服务端
Node.js + Express。
媒体扫描、缩略图缓存、封面、歌词、Range 流。
可选直接 HTTPS，或放在 Caddy / Nginx / Cloudflare Tunnel 后面。
trust proxy 已开启。
本机配置服务：
http://127.0.0.1:8788
。
登录默认关闭；开启后支持：
viewer：只读
editor：上传、移动、删除、重扫
admin：全部权限
密码使用 scrypt 哈希，会话使用 HttpOnly Cookie。
默认限速：普通 300 次/分钟/IP，登录 10 次/5 分钟/IP。
最后一个管理员不能删除或降级。
第三版终端
/v3/ 基于 MIT 许可的 RhineLabUI 源码改造。仓库：https://github.com/LBEILC/RhineLabUI。
保留启动序列、三维档案阵列、搜索、详情结构。
数据源换成真实 EFMD 媒体。
详情内可看图、听歌、看 LRC。
手机竖屏提供列表版入口，避免把 1920 宽的终端压扁。
技术架构
代码块


浏览器 / Android WebView
        │
        ├── 静态 HTML/CSS/JS
        ├── REST API
        └── HTTP Range / 文件流
                │
        Node.js + Express
        ├── 媒体扫描与缓存
        ├── 登录、权限、限速
        ├── 文件上传/下载
        ├── 本机配置服务
        └── UDP 发现
                │
        library/ + shared/
前端：原生 HTML、CSS、ES Module、无框架。
后端：Node 18+、Express 5、busboy、sharp、music-metadata。
安卓：Java + WebView + nodejs-mobile 18.20.4。
构建：直接调用 aapt2、javac、d8、zipalign、apksigner，不依赖 Gradle。
Windows：Inno Setup 安装程序。
开源：MIT。
当前状态
这是一个个人向、实验性但可实际使用的开源项目，不是商业级媒体服务器。

已经验证：

Windows 本机与局域网访问
安卓客户端发现、播放、上传、下载
安卓 Server APK 内置 Node、前台服务、UDP 应答
文件自动分流、MIDI、音频转换
登录/权限/限速
多语言、莫奈取色
Android 15 状态栏适配
仍需注意：

登录默认关闭，公网暴露前必须手动启用。
没有内置证书，HTTPS 需要自备证书或反向代理。
没有内置用户注册、2FA、审计日志。
Android Server APK 只支持 arm64
AI 翻译不是人工校对版本。
