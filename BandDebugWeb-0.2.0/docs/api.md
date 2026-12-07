# BandDebug Web API

设备请求：`Authorization: Bearer $BD_DEVICE_TOKEN`。管理请求：Basic Auth；POST/DELETE 额外 `X-BandDebug-Admin: 1`（浏览器页面自动添加）。所有 JSON 时间戳毫秒，Lua 实际秒级精度。

## 持续下载探针

- `GET /debug/data?seconds=90` 立即返回 `200 text/plain`，随后每秒写入并 Flush 一条短文本，默认持续 90 秒。`seconds` 范围为 1–180；超出范围返回 400，同时最多允许两个并发探针。客户端断开会立即结束处理。此接口不要求设备 Token，仅供 `system.request.download` 后台运行测试使用。

## 兼容前版设备接口

- `GET /api/debug/script?runtime=js` 或 `lua` → `{"script_id":null}` 或 `{"script_id":"32位hex","name":"...","code":"...","runtime":"js","published_at":1796361600000}`。
- `POST /api/debug/logs` → fsync 成功 `{"ok":true,"accepted":1,"duplicates":0}`；重传返回 `ok:true` 且 duplicates 增加。

请求示例：

```json
{"source":"plugin","logs":[{"source":"plugin","run_id":"plugin-run-001","script_id":"system","seq":1,"timestamp":1796361600000,"level":"INFO","message":"HTTP response","data":{"status":200,"elapsed_ms":45,"request_id":"req-1"}}]}
```

source 仅 `lua`、`quickapp`、`plugin`；run_id 必须 1–160 ASCII 字母数字下划线或短横线；日志 script_id 还允许点号（内置测试 ID）；seq 正整数，JavaScript 安全整数。服务器补充 `received_at`。整个批次先校验再保存。HTTP 非 2xx 或 `ok` 不为 true 不得 ACK/删除日志。重复键采用首次已持久化的数据。

## 管理接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | /api/debug/admin/scripts | JSON `{"runtime":"lua","name":"测试","code":"log('hello')"}` → 201 新脚本 |
| GET | /api/debug/admin/scripts?runtime=lua | 最近 30 个版本 |
| DELETE | /api/debug/admin/scripts?runtime=lua | 撤销当前发布 |
| GET | /api/debug/logs | 过滤与分页，`{"logs":[...],"next_before":N}` |
| GET | /api/debug/export | 同过滤条件下载全部 JSONL，按接收顺序 |
| GET | /api/debug/stats | 总数、分来源数量、容量和写入错误状态 |
| GET | /api/debug/admin/automation?limit=50 | 一次返回当前发布任务、最近设备状态与生命周期、设备日志、最近脚本轮询/日志上传和请求追踪；不返回脚本代码 |
| GET | /api/debug/admin/requests?id=请求ID | 单条请求完整诊断详情；包括请求/响应头、正文预览、字节数、截断标记、状态码、耗时和服务端原因 |
| GET | /api/debug/admin/requests | 请求记录分页列表，正文预览最多 4096 字节 |
| GET | /api/debug/templates | 内置测试脚本（60 项；含 id、name、runtime、category、code、expected、seconds、mode、note） |
| GET | /healthz | 进程存活（非设备状态） |

日志过滤参数：source、level、script_id、run_id（精确匹配），q（消息、data、ID 包含搜索，不区分大小写），limit（1–500，默认100），before（上页 next_before，0 表示最新）。export 不分页。

Agent 发布示例：

```sh
curl -u "$BD_ADMIN_USER:$BD_ADMIN_PASSWORD" \
  -H 'X-BandDebug-Admin: 1' -H 'Content-Type: application/json' \
  -d '{"runtime":"lua","name":"Hello","code":"log(\"hello\")"}' \
  https://xiaomi-watch.t.daozzg.com/api/debug/admin/scripts
```

错误响应统一 `{"ok":false,"error":"..."}`。400 参数错误，401 未授权，403 缺少管理请求头，405 方法错误，507 达到容量限制，503 存储异常。设备 token 无权读取历史日志或发布脚本。

`GET /api/debug/templates` 仍返回数组。新增字段 `mode`：`safe`、`manual`、`probe`，表示测试操作类型而非机型兼容性。Web 一键发布复用 `POST /api/debug/admin/scripts`；设备 API 无变化。

管理员打开控制台时，页面读取 GET /api/debug/admin/pair 并显示四位码。首次打开时生成，刷新和服务重启保留当前码，没有时间限制。POST 同一路径可手动换码。手表成功配对后码失效，连续输错五次会锁定；管理员可在页面换码。状态文件 pairing.json 与数据日志保存在同一持久目录。

管理页「手环自动运行」每 2.5 秒读取聚合诊断 API，展示当前任务、手环阶段、屏幕生命周期和最近请求追踪；「发布并重试后台测试」会给后台下载模板创建新任务 ID，手环自动轮询执行。页面的「自动任务诊断数据」提供完整聚合 JSON。服务端请求列表按需调用详情接口，因此列表保持轻量，展开时才加载完整正文。管理员可按接口路径、请求 ID 或错误状态筛选并分页。返回头 X-Request-ID 可关联客户端错误。

数据目录下 requests.jsonl 每 500 条轮转，保留一个历史文件。列表正文预览最多 4096 字节，单条详情最多返回已捕获的 96 KiB，并明确标注原始字节数及是否截断。凭据、配对码及敏感头值会脱敏，静态资源、整库导出和请求记录列表不复制到响应预览。仅记录到达此服务的请求；入口转发失败或手表本地存储错误需在对应端查看。
