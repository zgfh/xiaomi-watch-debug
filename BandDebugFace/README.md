# BandDebug Face 0.1.0 / BandDebug QuickApp 0.2.0

当前统一版 BandDebug RPK 已将 Lua 表盘联动合入同一微应用，并默认关闭；本目录 `quickapp/` 仅保留为历史参考，不再单独构建或分发桥接 RPK。日常传感器测试只安装统一版微应用；安装诊断表盘并在应用“Lua 表盘（可选）”页手动启用后，才使用两者共享目录。

独立的手环 9 Pro (336×480) Lua 诊断表盘，以及上一版 BandDebug JS 微应用的完整升级源码。现有番茄钟表盘不需要修改。手动执行，不做远程自动启动、不强制亮屏。

## 1. 构建

### 表盘

本目录 `app/lua/` 是 Lua 表盘源码，不是独立 Mi Create 工程。已上传的 V11 只有编译后的 `.face`，缺少原始工程描述、预览图与构建工具，因此不能安全地生成已验证的安装包。

1. 在现有能够成功 Windows 原生编译的 MiBand9Pro 表盘工程中复制一份独立工程。分配新的表盘 ID、名称、预览图，避免覆盖正式番茄钟。
2. 将 `app/lua/main.lua`、`journal.lua`、`config.lua` 加入同一个 Lua 资源目录，设置入口为 `lua/main.lua`；确保三个文件均打包为 Lua 源码。若工程使用 `app/_lua/...` 目录，按其现有 Lua 资源布局放置，`require` 模块名不变。
3. 移除旧 Lua 入口和旧交互控件，保留宿主 Screen 容器，普通表盘模式尺寸 336×480。新根对象使用不透明背景，不依赖任何旧表盘图片。AOD 不执行诊断脚本。
4. 用原有 Windows Mi Create/MiWatchCompiler 4.22.0.0 流程构建，安装独立诊断 `.face`。首次只测试首页、日志、模块检测；再测试定时及振动。

### 微应用

`quickapp/` 是上一版完整源码（保留包名 `com.daozzg.banddebug`，manifest version 0.2.0）。沿用原签名、构建和已经适配的 `src/common/forward-adapter.js`、`config.js`，不要覆盖已配置的透传适配或密钥。若此前已经改过通信模块，只合并 `lua-protocol.js`、`lua-bridge.js`、`pages/index/index.ux` 的 Lua 页面增量和 manifest 版本。

```sh
cd quickapp
npm test
npm install
npm run build
```

## 2. 先验证共享路径

`internal://files/` 是微应用私有目录。表盘侧候选真实路径为 `/data/quickapp/file/com.daozzg.banddebug/`，来自社区文件系统资料，不保证当前固件实际允许 Lua 写入。若包名更改，必须同步修改 `app/lua/config.lua`。不要通过绕过系统权限解决共享失败。

1. 先安装并打开微应用，确保它的私有目录已创建。
2. 打开诊断表盘，Environment → Shared path probe。
3. 打开微应用第六页 Lua 表盘 → 检测共享目录。应读到 `BandDebug Face`。
4. 点击读取 Lua 日志，应该返回记录数。若提示失败，检查 Lua 表盘的路径及 I/O 错误。
5. 若表盘显示 `LOCAL ONLY`，它在初始化时共享写入失败，日志改写到 `SCRIPT_PATH`（该目录也可能只读，此时仅有内存日志）。在修复路径后重新加载表盘。旧的本地日志不会自动迁移或覆盖共享日志。

## 3. 远程代码测试

服务器：`GET /api/debug/script?runtime=lua`，返回 `{"script_id":"sleep-001","name":"息屏测试","code":"..."}`，ID 仅 ASCII 字母数字 `_` `-`，最长 100，代码最多 24000 UTF-8 字节。没有任务返回 `{"script_id":null}`。下载后不自动执行。

1. 微应用第六页：下载 Lua 代码。
2. 手动切到表盘 Remote Lua：Load server script，确认 ID，再点 Execute loaded script。
3. 手动息屏、切换或操作设备，测试期间不要主动蓝牙轮询。
4. 测试完成后进入微应用 → 上传 Lua 日志。
5. 服务器 ACK 后，回表盘会尝试清理已确认的日志前缀；也可以点击 Apply upload ACK。新产生的日志不会一起删除。

`examples/` 有 vibration、sleep、health 三个脚本。执行器支持 `log(msg,data)`、`print(...)`、`call(name,fn,...)`、`timer(id,seconds,callback[,count])`、`motor(name)`、`subscribe(key,maxSamples)`、`subscribeTopic(name)` 和 `api.vibrator/dataman/topic`，以及 `root`。`load` 的兼容性需要真机验证。只能执行受信开发者的代码；这个便利环境不是安全沙箱，脚本不得包含无限循环、系统文件操作或破坏性代码。执行与日志接口须使用已有鉴权。重复点击执行会启动新 run_id，便于对比；不会自动执行旧代码。若宿主不支持 load，可使用内置测试页面。

## 4. 六个表盘页面

英文短标签避免依赖尚未确认的中文字体。Prev/Next 切换。

- Remote Lua：加载、运行、停止、应用上传 ACK。
- Vibration：选择 8 种已知模式逐个运行，或一次执行 WATCH_FACE/TARGET_DONE/SYSTEM_EVENT/CLOCK_ALARM 四种（5/10/15/20 秒）；人工记下实际震动时间，YES/NO 只标记最近一次。调用返回不等于震动。
- Timers / Sleep：亮屏、10/30/60/180 秒息屏、重复、取消测试；30 秒尝试震动。记录预期及实际时间、屏幕状态、偏差。无 RTC 唤醒保证。
- Data / Topics：健康、系统、分钟数据，screen_status/event_basic_timer 候选事件。记录 raw、类型、Q24.8 候选值；不能对所有数据统一解码。订阅采用已知 token pause/resume，如果固件无相应能力需重新加载表盘清理。
- Environment：模块枚举、动态执行探测、共享目录、文件读写。
- Logs：分页浏览记录（屏幕预览截断；完整记录通过微应用上传）。日志最多 160 条/48000 字节，满后拒绝新记录并显示错误，不静默覆盖未上传记录。单条超过 2400 字节保留截断标记。每个事件写入双槽持久化，适用于低频诊断，不用于持续高频传感器监控。

## 5. API / 协议

详见 `docs/lua-protocol.md`。沿用微应用已有 `POST /api/debug/logs`，增加 source=lua；服务器以 source+run_id+seq 去重，持久化后 ACK。现有插件无需增加业务逻辑。

## 6. 验证范围

在本地 Lua 5.4 执行语法检查及 6 项模拟测试，并使用 Node 执行 9 项微应用单元测试；另外测试实际 Lua 生成的日志由 JS 解析。没有进行真机验证，也没有生成 .face/.rpk。模拟宿主主动调用定时回调不代表真实深度休眠可执行。屏幕状态来自宿主回调，若固件未发送相关回调，日志中的可见性不能作为硬件休眠的证据。

参考：用户上传 V11 `.face` 的 `lua/main.lua` 中的 LVGL、dataman、Timer、ScreenStateChangedCB/pageOnPause/pageOnResume 实现；Vela Lua 社区资料 https://docs.b4qaq.cn/docs/vela/LUA/ ；9 Pro 联动案例 https://github.com/Ziyimiao5054/Xiaomi-Smart-Band-9Pro-com.liangyi.lua.sync ；路径参考 https://docs.luoxe.cn/docs/vela/system/filesystem/data/ ；官方文件 URI https://iot.mi.com/vela/quickapp/zh/guide/framework/project-structure.html 。本项目独立实现，未复制第三方项目源码。
