# API 模板清单（59 项）

基于 BandDebug JS 0.2.0 和 Lua Face 0.1.0 已有远程执行环境。预计用时为操作建议，不是回调保证。

## JS

| ID | 分类 | 测试 | 预期日志 | 操作 |
|---|---|---|---|---|
| `js.safe-suite` | 组合测试 | 一键基础安全测试 | 模块清单、设备、电池、亮度、连接、取消定时；各项单独日志。 | safe；不包含震动、闹钟、写文件或传感器。 |
| `js.subscribeAccelerometer` | 传感器 | 加速度计 | 最多 3 次采样，5 秒后退订；NO_DATA 不等于不支持。 | manual；保持应用运行至退订。 执行期间不要点击 Stop 或退出，等待脚本完成退订。 |
| `js.subscribeCompass` | 传感器 | 指南针候选探测 | 最多 3 次采样，5 秒后退订；NO_DATA 不等于不支持。 | probe；9 Pro 文档标注不支持；仅探测。 执行期间不要点击 Stop 或退出，等待脚本完成退订。 |
| `js.subscribePressure` | 传感器 | 大气压传感器 | 最多 3 次采样，5 秒后退订；NO_DATA 不等于不支持。 | manual；大气压不是人体压力。 执行期间不要点击 Stop 或退出，等待脚本完成退订。 |
| `js.sleep-motor` | 定时与生命周期 | 息屏多定时 + 震动 | 对比生命周期日志与实际时间，区分准时、延迟、无回调；不能证明深度睡眠。 | manual；测试中停止通信，恢复后上传。 |
| `js.sleep-multi` | 定时与生命周期 | 息屏多定时 | 对比生命周期日志与实际时间，区分准时、延迟、无回调；不能证明深度睡眠。 | manual；测试中停止通信，恢复后上传。 |
| `js.timer-10` | 定时与生命周期 | 10 秒一次性定时 | 回调实际时间及偏差。 | safe； |
| `js.timer-30` | 定时与生命周期 | 30 秒一次性定时 | 回调实际时间及偏差。 | safe； |
| `js.timer-5` | 定时与生命周期 | 5 秒一次性定时 | 回调实际时间及偏差。 | safe； |
| `js.timer-60` | 定时与生命周期 | 60 秒一次性定时 | 回调实际时间及偏差。 | safe； |
| `js.timer-cancel` | 定时与生命周期 | 取消定时器 | 取消后 3 秒无回调。 | safe； |
| `js.timer-repeat` | 定时与生命周期 | 周期定时 3 次 | 三次回调后清理。 | safe； |
| `js.file` | 文件与存储 | 文件写入、读取、删除 | 比对原始内容并删除诊断临时文件。 | safe； |
| `js.storage` | 文件与存储 | 存储写入、读取、删除 | 比对原始内容并删除临时键。 | safe； |
| `js.alarm-getProvider` | 系统数据 | 闹钟服务提供者 | 同步返回值或异常；不证明闹钟或震动有效。 | safe； |
| `js.battery-getStatus` | 系统数据 | 电池状态 | API 原始回调、返回值、错误码。 | safe； |
| `js.brightness-getMode` | 系统数据 | 亮度模式 | API 原始回调、返回值、错误码。 | safe； |
| `js.brightness-getValue` | 系统数据 | 屏幕亮度 | API 原始回调、返回值、错误码。 | safe； |
| `js.device-getInfo` | 系统数据 | 设备信息 | API 原始回调、返回值、错误码。 | safe； |
| `js.vibrator-getSystemDefaultMode` | 系统数据 | 系统默认震动模式 | 同步返回值或异常；不证明闹钟或震动有效。 | safe； |
| `js.alarm` | 系统服务 | 系统闹钟（需确认） | 用户确认界面及回调；实际响铃需确认。 | manual；会尝试添加系统闹钟，测试后手动删除。9 Pro 支持待验证。 |
| `js.dynamic` | 运行环境 | 动态执行验证 | Function、eval 返回 true 或异常。 | safe； |
| `js.inventory` | 运行环境 | 模块及方法能力清单 | 各模块存在性、函数存在性；存在不代表功能可用。 | safe； |
| `js.ble` | 通信 | 蓝牙连接状态 | 连接状态回调；不覆盖现有通信事件处理器。 | safe； |
| `js.vibration-both` | 震动 | 长短震动组合 | 间隔 4 秒，两种模式人工确认。 | manual； |
| `js.vibration-long` | 震动 | 长震动 | 调用结果和实际震动需分别确认。 | manual； |
| `js.vibration-short` | 震动 | 短震动 | 调用结果和实际震动需分别确认。 | manual； |

## LUA

| ID | 分类 | 测试 | 预期日志 | 操作 |
|---|---|---|---|---|
| `lua.safe-suite` | 组合测试 | 一键基础安全测试 | 模块存在性、8 个数据源、5 秒定时；各项原始日志。 | safe；数据源无回调时仍需 Stop / cleanup；不包含震动或系统状态修改。 |
| `lua.healthCalorie` | 健康数据 | 卡路里 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 无有效数据时可先使用手环原生健康应用测量。 |
| `lua.healthHeartRate` | 健康数据 | 心率 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 无有效数据时可先使用手环原生健康应用测量。 |
| `lua.healthOxygenSpO2` | 健康数据 | 血氧 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 无有效数据时可先使用手环原生健康应用测量。 |
| `lua.healthPressureIndex` | 健康数据 | 压力指数 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 无有效数据时可先使用手环原生健康应用测量。 |
| `lua.healthSleepDuration` | 健康数据 | 睡眠 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 无有效数据时可先使用手环原生健康应用测量。 |
| `lua.healthStepCount` | 健康数据 | 步数 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 无有效数据时可先使用手环原生健康应用测量。 |
| `lua.sleep-motor` | 定时与生命周期 | 息屏多定时 + 震动 | 比对 timer.callback 的 screen、expected、actual 和生命周期。 | manual；测试期间停止通信；结束后 Stop / cleanup。 |
| `lua.sleep-multi` | 定时与生命周期 | 息屏多定时 | 比对 timer.callback 的 screen、expected、actual 和生命周期。 | manual；测试期间停止通信；结束后 Stop / cleanup。 |
| `lua.timer-10` | 定时与生命周期 | 10 秒一次性定时 | timer.armed / timer.callback 及偏差。 | safe； |
| `lua.timer-30` | 定时与生命周期 | 30 秒一次性定时 | timer.armed / timer.callback 及偏差。 | safe； |
| `lua.timer-5` | 定时与生命周期 | 5 秒一次性定时 | timer.armed / timer.callback 及偏差。 | safe； |
| `lua.timer-60` | 定时与生命周期 | 60 秒一次性定时 | timer.armed / timer.callback 及偏差。 | safe； |
| `lua.timer-cancel` | 定时与生命周期 | 取消定时器（手动 Stop） | run.stop、timer.delete 返回，之后不应出现回调。 | manual； |
| `lua.timer-repeat` | 定时与生命周期 | 周期定时 3 次 | 3 次回调，记录实际时间。 | safe； |
| `lua.topic-event_basic_timer` | 系统事件 | event_basic_timer 事件 | 最多记录 5 个事件；订阅不代表能创建系统定时。 | manual；测试后手动 Stop / cleanup。 |
| `lua.topic-screen_status` | 系统事件 | screen_status 事件 | 最多记录 5 个事件；订阅不代表能创建系统定时。 | manual；测试后手动 Stop / cleanup。 |
| `lua.systemStatusBattery` | 系统数据 | 电量与充电 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 |
| `lua.systemStatusBluetooth` | 系统数据 | 蓝牙状态 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 |
| `lua.timeMinute` | 系统数据 | 分钟事件 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | manual；观察后点 Stop / cleanup；最多 2 个样本/键。 |
| `lua.weatherCurrentTemperature` | 系统数据 | 天气温度 | 原始值、类型、Q24.8 候选值；无效值与无回调独立记录。 | safe；观察后点 Stop / cleanup；最多 2 个样本/键。 |
| `lua.inventory` | 运行环境 | 可访问模块与常量 | 仅枚举远程执行器实际暴露的 3 个模块。 | safe； |
| `lua.runtime` | 运行环境 | Lua 时间及基础运行环境 | 时间、根对象和执行器辅助函数类型。 | safe； |
| `lua.vibration-batch` | 震动 | 4 种震动组合 | 每隔 5 秒一种，人工确认。 | manual； |
| `lua.vibration-clock-alarm` | 震动 | CLOCK_ALARM 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
| `lua.vibration-crown` | 震动 | CROWN 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
| `lua.vibration-health-alert` | 震动 | HEALTH_ALERT 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
| `lua.vibration-key-board` | 震动 | KEY_BOARD 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
| `lua.vibration-system-event` | 震动 | SYSTEM_EVENT 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
| `lua.vibration-system-opration` | 震动 | SYSTEM_OPRATION 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
| `lua.vibration-target-done` | 震动 | TARGET_DONE 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
| `lua.vibration-watch-face` | 震动 | WATCH_FACE 震动 | vibration.request、CALL_RETURN 或 unsupported；人工确认马达。 | manual； |
