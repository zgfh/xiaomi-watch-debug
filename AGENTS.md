# 手环 CI 与发布

GitHub Actions 的 ci.yml 在 main 构建成功后创建 `dev-*` GitHub prerelease，当前只发布一个 BandDebug RPK 与独立诊断 FACE。唯一 RPK 内含可选 Lua 表盘联动，默认关闭；不再构建独立桥接版 RPK。下载页直接查询 Release 并链接资产。历史基础版/桥接版包只代表旧版本。

旧的 `scripts/publish-ci.py` 仅为历史实现，勿再配置定时轮询。下载域名为 `https://watch.c.daozzg.com`；`BandDebug` 源码仍使用 `xiaomi-watch.t.daozzg.com` 调试 API；2026-12-10 公网 `/debug/` 与 `/api/debug/` 均实测 404，不能据此认为旧入口可用。`watch.c` 提供 `/debug/data`，基础版和桥接版的息屏流地址已切到该域名；但没有 `/api/debug` 路由，主 API 尚待恢复或部署兼容服务。

## BandDebug Web 部署

205 的 Kubernetes 在 xiaomi-watch-diy 命名空间运行单副本 Deployment banddebug-web。GitOps 清单为 0-project/xiaomi-watch-debug/deployment.yaml。成功的 CI 47346314091 提供 banddebug-web-linux-amd64 产物，其中的 Docker 归档可用 ctr -n k8s.io images import 导入，再按清单标记提交版本。数据目录为 /var/lib/xiaomi-watch-debug/data，归 UID/GID 10001 所有。凭据保存在同命名空间的 banddebug-web-auth Secret，升级时复用。

台湾 home-frpc-taiwan 原配置将 xiaomi-watch.t.daozzg.com 的 /debug/ 与 /api/debug/ 转发到 192.168.1.205:32115。2026-12-10 HTTP/HTTPS `/debug/` 和 `/api/debug/ping` 均返回 404；修复时需先核对 FRPC 注册及代理路由，再分别验证管理页 Basic Auth 和设备 Bearer API。

BandDebug 发布任务在资源清单中区分基础微应用、表盘桥接微应用和诊断表盘。重复发布相同内容时保留原安装包的修改时间。

2026-12-05 发布提交 45e9e74（CI 47492115675），基础 RPK 0.3.0、表盘桥接 RPK 0.3.1。两者同包名，均在 Fetch 测试页手动选择原生或 SimpleFetch。公网 HTTP /api/debug/ping 直接返回 200；HTTPS 回显、大小、延迟、状态和 SSE 探针已验证，调试脚本接口继续要求设备令牌。RPK 已核对 system.fetch 声明和 ResonaUI MIT 许可文件。250 条历史日志恢复、继续添加与 ACK 清理通过桌面测试；9 Pro 固件网络能力、后台回调与触控响应需真机验证。205 的服务镜像为 banddebugweb:45e9e74。

提交 05972a9、CI 47493792446 已发布基础版 0.4.0 与表盘桥接版 0.4.1。管理页生成四位一次性配对码，手表「设备配对」使用已选传输模式兑换并保存凭据。码有效五分钟、最多五次尝试。205 已部署 banddebugweb:05972a9，公网已验证配对、凭据读取 JS 和拒绝配对码重放。

a55df02 已上线，替代原五分钟时限。管理员打开 /debug/ 即可看到四位码，当前码与剩余尝试次数保存在 /data/pairing.json，刷新及重启保留；一次性兑换和五次输错锁定继续生效。已验证公网页面直接读取当前码，支持配对的手表版本无需更新。

ae3277e（CI 47502238523）发布基础微应用 0.5.0 和桥接微应用 0.5.1，默认 Native Fetch。配对依次兑换、写入、本地回读比较，再通过 GET /api/debug/auth/check 校验设备权限；公网已验证无凭据返回 401、配对设备凭据返回 200。上传、配对、网络和功能测试各自显示结果，息屏后手动上传。配对与同步的历史 HTTP 状态可从台湾入口 Nginx 访问日志核对；服务容器日志不记录每次配对，排查时不要输出配对码、Token 或客户端 IP。

本地构建 0.5.2（versionCode 9）新增「后台接口检测」，逐项检查 schedule、event、audio、request、geolocation、alarm、serviceclient 的加载状态和对象接口描述，并记录 loadErrors。该检查只读取属性描述，不调用模块方法或 getter；结果进入现有本地日志，可从手环日志页查看并上传。尚需 9 Pro 真机确认固件实际暴露的接口。


## 自动调试与后台下载探针（2026-12-07）

BandDebug 0.6.1 基础版与桥接版使用同一自动任务轮询实现：在「自动任务」页点击开始后连接并每 5 秒读取既有 JS 脚本接口，任务 ID 持久化后才执行以避免重放；运行期间周期上传日志，网络恢复或亮屏后重试补传。后台下载测试模板通过 `system.request.download` 读取 `http://xiaomi-watch.t.daozzg.com/debug/data?seconds=90`，接受下载后启动 60 秒震动定时器并记录状态。只有该下载测试运行时暂停普通脚本轮询；恢复亮屏时清除此暂停。

Go 服务 `/debug/data` 默认流式响应 90 秒，允许 1–180 秒、最多两个并发，不要求设备令牌；每秒写入并 Flush，支持客户端断开。服务器 WriteTimeout 必须长于最长探针（当前 4 分钟）。桌面测试与构建通过；自动轮询、息屏定时器和震动效果仍需手环 9 Pro 实测，轮询本身不代表后台保活。模板检查脚本依赖 Lua 5.4 共享库。

2026-12-07 真机 `service.background` 探测中，`@system.serviceclient` 的静态导入和 `require()` 都返回空模块（`MODULE_RETURNED_EMPTY`），服务未收到连接或 `ARMED`；这不能证明系统完全不支持微服务，只能说明当前 BandDebug/固件组合无法通过客户端接口启动。上一轮息屏下载中 `system.request.download` 持续到服务端 90 秒正常 HTTP 200，但放在页面运行上下文的 JS 定时器晚约 37 秒，回调发生在 `lifecycle.show` 后。下一轮改把后台请求和定时器放进 `app.ux` 应用级上下文，按官方建议验证。

0.6.3 首次 app.ux 测试发现 app.ux 内的动态 `require('@system.request')` 返回空模块，虽然页面上下文 `api.request.download` 可用；失败发生在发起请求前。0.6.4 改为在 app.ux 静态导入，并允许传入页面已验证的 request/vibrator/file 模块作为兼容路径；需安装新版后再测。

0.6.5 将页面传入、app.ux 静态导入和动态 require 的 request/vibrator/file 模块接口及选择路径写入 `background.app.api.probe` 日志；app.ux 收到 show/hide 时记录后台测试生命周期。Web 模板会传入页面已验证的三个原生模块。基础版 12 项单测通过，基础版及桥接版均由 aiot-toolkit 2.0.5 构建成功；仍需 9 Pro 实机验证下载能否在 app.ux 启动，以及息屏期间 app.ux 定时器/震动实际行为。确认页面收到 `ARMED` 后再执行息屏测试，避免把 API 加载失败误判成后台调度失败。

0.6.6 在首页显示版本号和基础/桥接标识，并把版本写入 `app.version` 与设备状态日志。自动任务分为前台轮询和息屏后台轮询两种；后台模式由 app.ux 运行 5 秒调度回调，并用 180 秒 `system.request.download` 流续期后台运行，用户停止后不再重启流。后台回调会复用页面的既有任务下载、执行和日志上传协议，息屏期间是否能跨上下文触发页面轮询仍需真机验证。后台下载震动助手接受 Web 脚本传入的 `timerOffsets`，网页保留单次 60 秒测试，并新增可配置的三次震动模板；默认 60/90/180 秒。基础版 12 项与桥接版 13 项单测通过，两个 RPK 均由 aiot-toolkit 2.0.5 本地构建成功。Go 工具链在当前构建机缺失，Web 服务需以 CI 的 Go 测试与容器产物验证。

2026-12-07 追加真机后台运行验证（BandDebug 0.6.6 基础版，versionCode 16，Native）：`background.app-context` 的 90 秒 `system.request.download` 期间，app.ux 60 秒定时回调在 `lifecycle.hide` 与 `lifecycle.show` 之间触发，目标 60.107 秒、实际 60.058 秒（提前 49 ms）；震动 API 返回 `called`，用户感到震动但主观感觉较短；下载完成状态为 `COMPLETE`。后台自动轮询模式下，Web 一次性标记脚本在设备日志 `visibility: hide` 时执行完成，约 147 ms 后服务端收到日志；后续轮询记录“已执行，跳过重复任务”。测试探针已撤销，日志保留。此结果证明当前流程至少一次在隐藏生命周期中取任务、执行并上传；物理屏幕状态未独立采样，多次震动模板、主动亮屏、系统通知、强杀/长期息屏能力仍未验证。完整记录见 `docs/background-running-test-report-2026-12-07.md`。

2026-12-07 `screen.wakeup.vibration` 真机尝试（0.6.6 基础版）：脚本返回 `COMPLETE`，但服务端记录脚本 `visibility: show`，`lifecycle.hide` 在结束后约 2.7 秒才出现，因此没有验证息屏唤醒。日志未见 `screen.wakeup.success/failed/error` 或两条震动标记；不能据 `COMPLETE` 认定接口回调或马达效果成功。脚本先短震动再调用 `setKeepScreenOn(true)`，会混淆亮屏原因；该 API 语义为保持常亮，不等于唤醒。任务 `0b5a8bd791f2f3e64a310ac5eec6bfe2` 已撤销。下次需在已确认隐藏后运行无前置震动探针。详见后台测试报告的测试三。

2026-12-07 隐藏状态复测 `screen.wakeup.vibration`（任务 `e0208a4dc20476ade52775dcdbaef80d`）：运行从 `visibility: hide` 开始；短震动标记仍为 hide。5 秒后长震动标记为 hide，约 95 ms 后记录 `lifecycle.show`，约 152 ms 后收到 `screen.wakeup.success`。只能确认这组“长震动 + setKeepScreenOn(true)”操作期间应用转入 show，无法隔离具体唤醒原因。此后未见 `screen.keepOn.disabled`、`script.return` 或 `run.finished`，不能确认 8 秒关闭回调；撤销了服务端脚本但不会中止已运行的设备脚本。检查设备是否仍常亮，必要时手动退出应用。详见后台运行报告测试四。

2026-12-07 用户退出 BandDebug 回到表盘后复测：最后一次 `/api/debug/script` 请求为 10:39:55 UTC；`/debug/data` 的 system.request 保活流于 10:40:05 被客户端取消。10:41:45 下发的表盘状态测试没有被请求，服务器无对应执行日志；任务已撤销。当前结论：0.6.6 可在应用隐藏生命周期内至少执行一次任务，但离开/退出应用到表盘后保活和自动轮询停止，不能实现退出应用后自动取任务；退出时是否自动释放屏幕常亮未验证。详见后台运行报告测试五。

2026-12-10 修复 BandDebug 发布迁移：下载页和资源目录使用 `https://watch.c.daozzg.com`；旧下载脚本任务已停用，改由 GitHub dev Release 页面供包。公网核对发现旧 `.t` 的下载与调试路径均返回 404；`watch.c` 的 `/debug/data` 返回 200，但 `/api/debug/ping` 返回 404。

## BandDebug 0.7.0 手环传感器测试（2026-12-13）

统一版增加本机「传感器/姿态」页，使用 `@system.sensor.subscribeAccelerometer`；默认 game 模式，采样每秒写一条摘要到现有日志，可手动上传。页面有开始/停止、约 1 秒静止校准、重置、采样模式、轴映射和左右手选择；应用销毁时退订。加速度计单位、9 Pro 真实轴向和后台/息屏持续采集仍未实机验证，不要从 API 名称推断结果。官方 Vela sensor 文档列出 9 Pro 加速度计，game 标称约 20ms；文档未给单位、最大频率或功耗。官方支持表将 9 Pro 罗盘列为不支持，BLE GATT 客户端也列为不支持。Lua 表盘只盘点候选模块和 dataman key，不将候选视作能力。

本机用 aiot-toolkit 2.0.5 曾成功构建 0.7.0 基础版与桥接版（历史双包）。当前唯一包构建流程见 0.7.2 记录。手环 9 Pro 安装、传感器回调、方向映射和息屏行为仍待佩戴者实测。Lua `.face` 需要 CI 中 Windows Mi-Create 原生构建工作流生成。

## 后续本地离线包交付约定（2026-12-13）

BandDebug 改动后优先只从 `BandDebug/` 用 aiot-toolkit 2.0.5 构建一个统一 RPK。Lua 表盘联动包含在该包中，默认关闭，用户可在“Lua 表盘（可选）”页手动启用。不要为普通测试另构建 `BandDebugFace/quickapp/` 桥接 RPK。复制到 `download/` 时以 `BandDebug-<版本>-<构建标识>.rpk` 命名。使用下列 SSH 跳板上传到线上持久下载目录：

```bash
scp -o BatchMode=yes -o ProxyJump=root@38.147.186.61 <本地RPK文件...> root@hanguo.daozzg.com:/data/xiaomi-watch-diy/downloads/
```

下载服务扫描 `DOWNLOAD_DIR` 中的 `.rpk` 并自动在 `/download` 和 `/download/manifest.json` 展示；直接下载不要求改 `catalog.json`。仅在需要 AstroBox 一键安装入口时才添加资源目录记录。上传后确认 manifest 含文件名、页面 `https://watch.c.daozzg.com/download?type=rpk` 有列表项，并对 `/downloads/<文件名>` 收到 HTTP 200；将下载页和直链给用户。无需等待 CI Release；RPK 默认不加入 Git 提交或推送。

2026-12-13 已验证基础版与桥接版 0.7.0（sensor，构建标识 `1f4911b`）经上述 SCP 流程上传成功。文件分别为 `BandDebug-0.7.0-sensor-1f4911b.rpk`（SHA-256 `f04462616cd9acbe8e6c9b51b1a1230dd4eaa1be71b8bcbc5d454efbaa2a123b`）与 `BandDebug-FaceBridge-0.7.0-sensor-1f4911b.rpk`（SHA-256 `3f4a51e895423cba2c6a4c18ff683fa7ddbf387253a1cf506379925b590fc605`）。manifest、下载页和两条 HTTPS 下载均实测 200。

## BandDebug 0.7.1 姿态图（2026-12-13）

手环传感器页增加九方向姿态盘，实时高亮当前控制方向，停止时高亮中央圆点；基础版和桥接版均已本地构建并 SCP 上传。姿态角与图示仅由加速度计数据估算。当前应用没有订阅陀螺仪，页面会说明“加速度计（非陀螺仪）”并显示陀螺仪接口探测状态；除非后续验证订阅回调与真机数据，不要称其为陀螺仪图或陀螺仪读数。

版本 0.7.1/versionCode 18 的两个包在 aiot-toolkit 2.0.5 下构建成功，RPK ZIP 完整性通过。已上传并验证清单及 HTTPS 下载 HTTP 200：`BandDebug-0.7.1-tilt-visual-20261213.rpk`，SHA-256 `3e3ab6a995b00a48d75d15c052456afda4c1c3826df86b4ee2e69717886cfb37`；`BandDebug-FaceBridge-0.7.1-tilt-visual-20261213.rpk`，SHA-256 `4a7eed900a24ca74829a816791829a85eed519fcef1871d86ec53e088e475719`。

## BandDebug 0.7.2 单包合并（2026-12-13）

基础版作为唯一主工程，合入 Lua 表盘联动页与协议。Lua 联动默认关闭，只有用户手动启用后才显示下载脚本、共享目录检测、读日志和上传日志操作；没有诊断表盘可只用传感器和其他测试页。唯一 RPK 版本为 0.7.2/versionCode 19。CI 只构建/发布一个 BandDebug RPK，独立诊断 FACE 仍单独构建。`BandDebugFace/quickapp/` 保留为历史参考源码，不作为另一个安装包。

2026-12-13 统一包 0.7.2/versionCode 19 已使用 aiot-toolkit 2.0.5 本地构建并上传。唯一文件 `BandDebug-0.7.2-unified-20261213.rpk`，SHA-256 `c9e720e636a15c21807eef4dfd51da3ce8a1bbf609081ad6a89278fb977df46d`；ZIP 完整性通过，包内含 Lua 联动脚本和默认关闭的开关；公开 manifest、RPK 下载页与下载 HTTP 均验证成功。后续以 `BandDebug/` 为唯一 RPK 主工程；`BandDebugFace/quickapp/` 仅保留旧桥接参考，不要单独构建或安装。

BandDebug 自身调试 API 使用 `xiaomi-watch.t.daozzg.com`；后台探针若依赖其他服务，按其实际 API 分开配置并在说明中标注。番茄钟及其他业务项目统一使用 `watch.c.daozzg.com`。

## BandDebug 0.7.3 独立加速度页（2026-12-13）

0.7.3/versionCode 20 在原统一版中新增独立加速度计路由和页面。新页面直接使用 `@system.sensor`，只缓存原始 XYZ、合成模长与采样时序；UI 每 100ms 读取一次，2 秒无数据只显示 timeout，不退订。停止/页面隐藏时尝试退订，订阅代数用于忽略旧回调；旧综合传感器模块也改为幂等清理、代数隔离和 2 秒超时提示，进独立页前先停止旧订阅和自动轮询。该页不调用 gesture、姿态校准、网络或日志上传。Toolkit 2.0.5 构建要求 manifest 声明 `system.router`，否则因页面使用 `@system.router` 构建失败。

本地 RPK `download/BandDebug-0.7.3-accelerometer-20261213.rpk`，SHA-256 `56e4cf151178db6dee42ec067affbac89c2e08cecfd745daa49bf008b374a6c5`。包内 manifest 已核对为 0.7.3/code20、designWidth 336，RPK ZIP 完整性通过。已 SCP 至 Hanguo 下载目录；`https://watch.c.daozzg.com/download/manifest.json`、下载列表与直链均返回 HTTP 200。以上只验证构建和分发，手环实机采样、单位、轴向、资源释放以及长时间运行尚待用户测试，不能据此称传感器稳定性已验证。

## BandDebug 0.7.4 独立传感器菜单（2026-12-13）

删除旧的「传感器/姿态」混合页、九宫格、字符曲线、赛车 throttle/steering、旧校准入口与 `sensor-test.js`/旧 `gesture.js`。主菜单现在进入加速度、倾斜角度、陀螺仪、手势四个独立测试页。四页共用 `sensor-manager.js` 的订阅代数和唯一 UI 轮询定时器；切页、页面隐藏、应用隐藏/退出时退订并清理定时器。2 秒无样本只显示超时；不自动停止。陀螺仪需同时存在真实 subscribe 与 unsubscribe 接口，缺少时显示不支持。角度页用加速度重力分量低通估算绝对 Pitch/Roll，零点只影响显示参考。手势页自动采集初始自然姿势基准，只显示方向，不输出其他传感器指标。

加速度页采用统一等轴测 `project()` 绘制三轴、刻度、向量、端点和辅助线；范围手动切换 ±10/±20/±40，超量程只提示。XYZ 原值不归一化、不扣重力；合成值直接用平方和开根号。BandDebug 0.7.4/versionCode 21 已以 aiot-toolkit 2.0.5 构建，包内五条路由和 designWidth 336 已核对，RPK ZIP 完整性通过。文件 `download/BandDebug-0.7.4-sensor-tests-20261213.rpk`，SHA-256 `fc4d2b35e5f119ee85f3e8e63acd867e8456e4c30c7519d00c26a6531258fe03`。已上传 Hanguo，公网下载页/manifest/RPK/目录均 HTTP 200；AstroBox `banddebug` 0.7.4 资源查询 HTTP 200，返回包 SHA 一致，下载页包含 AstroBox 安装入口。真机传感器接口、角度轴映射、手势方向和订阅释放行为仍待佩戴者验证；未用模拟数据，也未声称实机通过。
