# Lua / QuickApp 文件协议 v1

单写入方文件，手动执行模式。JS 使用 `internal://files/` 前缀；Lua 使用 config.lua 的 shared_dir。不要让两个程序同时写同一个文件。

| 文件 | 写入 | 读取 |
|---|---|---|
| bd-lua-script.txt | JS | Lua |
| bd-lua-log-0.txt / bd-lua-log-1.txt | Lua | JS |
| bd-lua-ack.txt | JS | Lua |
| bd-lua-probe.txt | Lua | JS |

脚本 UTF-8 文本，结尾换行必需：

```
BDSCRIPT1 example-001
log('hello', {at=os.time()})
END BDSCRIPT1
```

日志快照格式：`BDLOG1 <generation> <count>\n` + JSONL 正文 + `\nEND BDLOG1\n`。空正文也保留换行。写入另一槽，成功后才更新当前槽，读取选择有效且 generation 最大者。结构校验防止一般截断，不是密码学完整性保护。

JSON 单条示例：

```json
{"run_id":"1700000000-1-run-1","seq":1,"source":"lua","script_id":"example-001","timestamp":1700000000000,"level":"INFO","message":"hello","data":{"at":1700000000}}
```

时间戳以毫秒传输，但 Lua os.time 实际只有秒级精度。Lua 日志的 run_id/seq 字段固定排在最前，便于 ACK 前缀匹配。上传采用旧服务端接口 `POST /api/debug/logs`，body `{"source":"lua","logs":[记录]}`；每条上传确认 `{ "ok": true }` 后才允许写 ACK。若上传中断，下次重传；服务器须幂等。完整快照全部上传成功后 JS 写入 `BDACK1 <count> <last_run_id> <last_seq>\n`，Lua 只移除前 count 条且最后身份吻合的前缀。JS 不删除 Lua 文件。

插件仍使用原有 HTTP 请求/响应透传；载荷长度及分片由实际适配层负责。不得将脚本接口暴露给非授权用户。
