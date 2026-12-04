# 服务端与透传接口

本项目默认服务端地址为 https://xiaomi-watch.t.daozzg.com，需在现有服务端实现以下两个接口。该地址下是否已经存在这些接口未验证。

## GET /api/debug/script?runtime=js

200 JSON：

```json
{"script_id":"vib-001","name":"长震动","code":"log('start'); api.vibrator.vibrate({mode:'long'}); log('manual confirmation');"}
```

无任务：`{"script_id":null}`。脚本长度最大 16000 字符（实际传输按现有协议分片）。服务器必须认证并校验设备/操作者授权。

## POST /api/debug/logs

```json
{"source":"quickapp","logs":[{"source":"quickapp","run_id":"run-01","script_id":"vib-001","seq":1,"timestamp":1796361600000,"level":"INFO","message":"api.call","data":{"mode":"long"}}]}
```

持久化后返回 HTTP 200 `{"ok":true}`。重复记录也返回成功；唯一键建议 source + run_id + seq。不要在仅接收到内存队列时返回 ACK。服务器认证失败返回 401/403。时间戳毫秒。服务器日志不应公开暴露。

## 示例 BLE 信封（需适配真实插件）

发送：

```json
{"type":"http_request","id":"unique-id","method":"GET","url":"https://xiaomi-watch.t.daozzg.com/api/debug/script?runtime=js","headers":{},"body":null}
```

收到：

```json
{"type":"http_response","id":"unique-id","status":200,"body":{"script_id":null}}
```

body 可以是对象或 JSON 字符串。网络失败使用 error 字段。现有插件如有自己的 RPC，直接对接，不需要实现示例信封。request 只允许一个在途请求，默认超时 15 秒。服务端返回需由插件通过原协议送回手环。
