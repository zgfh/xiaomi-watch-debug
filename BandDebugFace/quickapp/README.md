# BandDebug 0.1.0 — 小米手环 9 Pro 微应用诊断器

源码工程，目标是一次安装、手动执行、服务器收集日志。当前仅 JS 微应用，不含 Lua、AstroBox 插件或 Go 服务端实现。

## 构建

建议优先将 src 合并到自己已成功出包的 Vela 工程，保留原有包名（如需通信）、签名、toolkit、构建配置。独立构建可使用 AIoT-IDE，或者：

```bash
npm install
npm run build
```

package.json 选择公开项目使用的 aiot-toolkit 2.0.5，尚未在本环境安装验证；如已有可用版本则沿用。构建后的 RPK 位于 toolkit 输出目录（一般 dist/）。不要覆盖其他应用，确认 manifest 包名与插件路由规则匹配。默认 com.daozzg.banddebug 为新建开发包名。现有插件如按包名过滤，需要登记该包名。按现有签名流程构建，不附带任何私钥。

## 第一次操作（无网络也可以）

1. 手动安装并打开 BandDebug。
2. 界面有五组页面，通过上一页/下一页切换。
3. 内置测试页选择模块检测，或执行一键安全测试。
4. 震动页手动测试短/长震动，分别点击确认震动或没有震动。确认关联最近一次震动测试的 run_id，不会自动认定马达工作。
5. 息屏组合测试会注册 10/30/60/180 秒回调，60 秒回调尝试长震动。自然息屏，等待约 3 分钟后打开应用看日志。若回调未出现，不要把其标记为通过。应用 show/hide 与硬件屏幕状态不是同一概念。实际回调时间和人工记录用于分析，不保证能唤醒深睡。
6. 日志页可逐条翻阅；通信页可检测 interconnect 状态。系统闹钟是独立手动项目，会尝试创建 3 分钟后的一次性闹钟，需要系统同意，结束后手动清除。

内置 12 个场景；传感器只采样最多 3 次并取消订阅，大气压不是人体压力。内置安全批量不执行震动/闹钟。重复震动 start/stop 只检测函数存在性，官方标注 9 Pro 不支持，不主动执行。

## 联网与 Fetch 测试

在 AstroBox 市场安装 SimpleFetch，启用包名 com.daozzg.banddebug。通信页提供连接、断开与 HTTPS 测试。启动默认 Native Fetch。Fetch 页可选 SimpleFetch 或原生 Fetch，选择同时用于后续同步和上传。选择 native 后可在不启用桥接时测试固件原生 Fetch。公开探针免鉴权，下载脚本和上传日志需在管理页生成四位配对码，再到手表「设备配对」输入数字并点「配对」。配对码兑换后依次写入、回读并比较凭据，再请求设备认证接口。已有凭据可以直接点击「校验已有凭据」复查。

原生网络断线和恢复由操作者切换物理连接后分别点单项测试。息屏请求和息屏回调需要人工熄屏，前者等待 30 秒再发送，后者发送延迟请求后立即息屏。用日志中的测试 ID 与服务端 fetch_probe 记录关联。pageVisible 表示页面生命周期，物理屏幕状态需现场记录。所有测试只走选中的通信模式。

SimpleFetch 普通请求和互联回调改编自 ResonaUI 7c050516，MIT，Copyright (c) 2026 B4QAQ@MCNS。完整许可证见 src/common/simpleFetch.js 和 src/common/ResonaUI-LICENSE.txt。AstroBox 市场插件独立安装，上游许可证为 AGPL-3.0。

## 下发代码

服务端返回 `script_id/name/code`，下载后显示名称、ID 和前 100 字符。再次手动点击执行才会运行；不自动轮询、自动执行或重复执行。允许手动重复执行同一个 script_id，每次新 run_id。

示例代码位于 examples/。动态运行接口：

- `api.vibrator`, `api.sensor`, `api.device`, `api.battery`, `api.storage`, `api.file`, `api.alarm`, `api.brightness`, `api.interconnect`。
- `log(message,data)`, `warn`, `error`, `console.log/warn/error/info/debug`：只捕获注入的日志函数和 console，不是全局异常拦截。
- `call('device','getInfo',{},5000)`：Promise 封装有 success/fail 回调的 API，记录参数、同步返回、回调及超时；无回调的 vibrator.vibrate 不要使用 call。
- `sleep(ms)` 和注入的 `setTimeout/clearTimeout/setInterval/clearInterval`，执行时记录错误；手动停止释放已跟踪的定时器。直接调用宿主 API 的异步回调须由脚本自己处理、返回 Promise，并清理订阅。已发出的原生调用无法撤销。停止不能中断无限循环或任意原生操作。
- `test(name,fn)`：捕获单项结果和错误。

`new Function` 优先，若不可用尝试 eval。两者均不支持则使用内置测试；不能声称无需重新安装。动态执行没有安全沙箱，仅运行自己信任的开发代码，不下发陌生脚本，不放在公开生产环境。禁止无限循环及高频长时间任务。

## 日志

双槽 journal 文件（internal://files/banddebug-journal-0/1.json），按 revision 选择最新可解析快照。串行写入，收到服务器持久化 ACK 后才移除；若断线，剩余记录保留；服务端按 source/run_id/seq 去重。默认最多 384 条和 160000 字符，超限计数并停止新增，不静默覆盖。设备文件系统容量、写入挂起、重启保存及 301 文件不存在错误码仍需真机验证。文件读取失败会显示错误，防止直接覆盖旧日志。系统断电可能丢失尚未落盘的记录。日志含设备信息，按开发环境敏感数据管理。

## 验证状态

`npm test` 使用 Node 22 原生测试运行器，不需要安装 toolkit。测试覆盖 callback、错误/超时、脚本编译、循环数据序列化、双槽恢复、上传 ACK、BLE 响应匹配。

当前环境未安装 AIoT-toolkit，npm DNS 查询失败，故未实际生成 RPK、未做 Vela 模拟器或 9 Pro 真机验证。UX 和 manifest 仅静态检查。JS 引擎动态执行、原生 require 的实际支持、透传信封、签名及权限需在现有工程中验证。如果某个未支持 feature 导致构建或启动失败，从 manifest 和 native.js 中同时移除该模块，再用内置清单记录不支持。

## 资料

- https://iot.mi.com/vela/quickapp/zh/tools/toolkit/start.html
- https://iot.mi.com/vela/quickapp/zh/guide/framework/manifest.html
- https://iot.mi.com/vela/quickapp/zh/features/network/interconnect.html
- https://iot.mi.com/vela/quickapp/zh/features/system/vibrator.html
- https://iot.mi.com/vela/quickapp/zh/features/system/sensor.html
- https://iot.mi.com/vela/quickapp/zh/features/system/alarm.html
- https://iot.mi.com/vela/quickapp/zh/features/data/file.html
- https://iot.mi.com/vela/quickapp/zh/features/data/storage.html

## Lua 表盘联动（0.2.0）

新增第六页，见上级项目 README 和 docs/lua-protocol.md。

功能测试、网络探测、配对和上传分别显示状态。离线可运行内置测试，日志在日志页手动上传；息屏测试结束后不会自动上传或修改测试结果。
