# 手环 CI 与发布

GitHub Actions 的 ci.yml 在 main 成功完成后，205 上的 cc-connect 任务 30a5c2bb 每分钟调用 scripts/publish-ci.py。脚本发布 banddebug-rpk、banddebug-face-bridge-rpk 和 banddebug-face-windows-native，到 https://xiaomi-watch.t.daozzg.com/download 提供下载及 AstroBox 安装。两个 RPK 使用同一包名，桥接版用于配合诊断表盘。

手动复查可在本目录执行 GH_CONFIG_DIR=/root/.config/gh python3 scripts/publish-ci.py。首次发布会核对 Actions 归档摘要、登记下载资源并回读公网文件与资源接口。已验证的同次构建会跳过。

GitHub Actions workflow runs API 的 `status=success` 查询可能暂时漏掉刚完成的成功运行。发布脚本应读取最近运行后按 `conclusion == success` 过滤，避免重复发布旧 RPK。

## BandDebug Web 部署

205 的 Kubernetes 在 xiaomi-watch-diy 命名空间运行单副本 Deployment banddebug-web。GitOps 清单为 0-project/xiaomi-watch-debug/deployment.yaml。成功的 CI 47346314091 提供 banddebug-web-linux-amd64 产物，其中的 Docker 归档可用 ctr -n k8s.io images import 导入，再按清单标记提交版本。数据目录为 /var/lib/xiaomi-watch-debug/data，归 UID/GID 10001 所有。凭据保存在同命名空间的 banddebug-web-auth Secret，升级时复用。

台湾 home-frpc-taiwan 将 xiaomi-watch.t.daozzg.com 的 /debug/ 与 /api/debug/ 转发到 192.168.1.205:32115。更新 FRP 后要等新旧代理完成交接，同时验证管理页、设备读取脚本接口、旧下载页与 /healthz。管理页使用 Basic Auth，设备使用独立的 Bearer token。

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
