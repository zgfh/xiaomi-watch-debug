# BandDebug Web 0.2.0

小米手环远程代码调试 Web 服务。与 BandDebug JS 0.2.0 / Lua Face 0.1.0 的 HTTP 协议兼容。不替换现有下载服务或 BLE 插件，不要求自动控制手环。

## 功能

- Web 上分别编辑、发布、撤销 JS/Lua 脚本，最近 30 个发布版本可回载；内置 60 个预置模板（JS 28、Lua 32），分类、关键词搜索、查看代码、一键发布、两种运行环境各自的基础组合测试。
- 三端日志（`quickapp`、`lua`、`plugin`）统一接收，按来源、级别、Script ID、Run ID、消息及原始数据筛选；2.5 秒网页刷新、历史翻页、展开完整 JSON、导出匹配日志 JSONL。
- 每次发布生成新的安全 ID；当前发布对每种 runtime 各保留一份；撤销仅影响服务端，不能取消设备已经下载的代码。
- 日志按 `source + run_id + seq` 去重，磁盘 fsync 后才 ACK；重启恢复，修复未完成的末尾写入，完整行损坏则拒绝启动。
- 管理员 HTTP Basic Auth；设备/插件使用独立 Bearer token，只能获取当前脚本和上传日志。
- Go 标准库 + 原生 HTML/CSS/JS，无 npm 或第三方数据库依赖；单进程、单数据目录。

## 运行（Linux，Go >= 1.23）

```sh
go test ./...
go build -o banddebugweb .
export BD_ADMIN_USER=admin
export BD_ADMIN_PASSWORD="$(openssl rand -hex 16)"
export BD_DEVICE_TOKEN="$(openssl rand -hex 32)"
# 妥善保存以上两个值，不能在生产环境重复随机生成导致旧客户端失效。
./banddebugweb
```

浏览器打开 http://127.0.0.1:8080/debug/ 。登录用管理员用户名和密码。

Docker Compose：复制 `.env.example` 为 `.env`，填入独立随机密码与 token，`chmod 600 .env`，执行 `docker compose up -d --build`。默认仅绑定本机 8080 端口。Docker 镜像尚未在本环境构建。

## 接入现有下载站

建议在 `xiaomi-watch.t.daozzg.com` 的现有 HTTPS 反向代理中，将 `/debug/` 和 `/api/debug/` 转发至本服务，保留其余站点路由。示例 Nginx（合并到已有 HTTPS server；端口根据实际部署修改）：

```nginx
location /debug/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header Authorization $http_authorization;
}
location /api/debug/ {
    client_max_body_size 2m;
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header Authorization $http_authorization;
}
```

Kubernetes 也可直接部署容器，设置 `BD_ADDR=0.0.0.0:8080`、挂载 `/data` PVC（保证 UID 10001 可写），Secret 注入凭据，Service + Ingress 使用 `/debug` 与 `/api/debug` Prefix 路由，不重写路径。replicas=1，避免多进程写同一日志。

### 微应用适配

前版 `quickapp/src/common/config.js` 保持现有 baseUrl，并将设备 token 通过现有安全配置注入 `headers: { Authorization: 'Bearer <实际设备token>' }`。如果插件代为添加 token，则微应用无需保存 token。不要把生产密钥提交到 Git。`forward-adapter.js` 仍须使用真实透传协议（不是本项目默认示例协议）。

### 插件日志

插件可直接向 `POST /api/debug/logs` 上传 `source: 'plugin'` 的批次，沿用同一设备 token。每个运行使用独立 `run_id`，递增 `seq`，重传保持原始 ID。没有关联脚本时 `script_id: 'system'`。建议记录 BLE 发送/接收、HTTP 状态、耗时、异常、请求 ID；不要上传 Authorization、Cookie、密钥或完整私人请求正文。实际插件源码未提供，本包只实现接收端，不声称插件已经回传日志。

### 使用

1. Web 选择 JS 或 Lua，按分类或 API 名称搜索，点击模板「一键发布」或「一键基础测试」。也可查看模板代码后自定义。发布自动筛选本次 Script ID；有副作用或需手动操作的模板显示确认框。
2. JS：打开微应用手动同步、执行、上传日志。
3. Lua：微应用同步 Lua 文件，返回诊断表盘执行，重新打开微应用上传 Lua 日志，按前版流程应用 ACK。
4. Web 查看完整日志，必要时按当前 Script ID 筛选。息屏测试期间不要通过 BLE 不断请求日志，待测试完成后上传。

Web 刷新仅读取服务器，不访问手环。服务端未收到上传前不会出现手环日志。设备物理震动和后台执行能力仍需真机确认。

## 数据、限制及安全

- 默认存储 `./data/events.jsonl`（Docker `/data/events.jsonl`）。容量默认 128 MiB；`BD_MAX_STORE_MB` 可调 1–1024。单进程内存索引开销可能大于文件大小。建议小型开发环境使用默认值。
- 达到容量后新写入返回 HTTP 507，设备不得清理未确认日志；重复已保存日志仍可以得到 ACK。备份需停止服务后复制数据目录；如需清空，先导出和停止，归档整个文件后再重启，注意旧客户端未确认日志会再次上传，当前发布和历史也会清空。无在线自动清理，避免破坏去重承诺。
- `BD_ADMIN_PASSWORD` 至少 12 字符、`BD_DEVICE_TOKEN` 至少 24 字符，必须不同。使用 HTTPS 和可信反向代理；推荐限制管理页面访问网络并配置代理限流。默认不对公网监听。仅可信开发者可发布代码，动态 Lua/JS 执行并非安全沙箱。当前设计是单操作者/单逻辑设备，不含多租户隔离。
- 脚本发布限制与前版一致：JS 16000 UTF-16 单元；Lua 24000 UTF-8 字节。BLE 实际载荷和分片仍由现有插件负责。日志单条 data 最大 64 KiB，批量 1–200 条且请求上限 2 MiB。服务器不执行代码。
- API 见 `docs/api.md`。验证记录见 `docs/test-results.txt`。

## 0.2.0 模板库

- `templates/index.json` 管理元数据，独立 `.js` / `.lua` 文件保存代码；无需修改 Web 代码即可添加模板，重新构建后生效。
- 一键发布仍只替换对应 runtime 的当前脚本，不会自动启动手环。每次同步/执行/上传需手动操作。
- 基础组合测试刻意不调用震动、闹钟和持续传感器，控制日志体积；执行完建议先上传日志，再测试下一组。Lua 数据源无回调时，需要手动 Stop / cleanup。
- JS 传感器测试最多记录 3 个样本或运行 5 秒，等待正常退订，不要提前停止或退出；指南针只作为不支持候选探测。
- 各模板仅使用现有执行器已暴露的接口。Lua 远程脚本没有 require/io/lvgl 直接访问能力；文件读写及全部模块清单需在诊断表盘内置 Environment 页测试。未暴露的 JS 模块需先更新微应用。
- 模板不是固件兼容性保证；日志中 CALL_OK、回调、真实马达震动及后台唤醒分别判断。无数据并不必然表示接口不支持。
- 参见 `docs/templates.md` 全量清单。`python tests/check-templates.py` 需要 Node.js 及 Lua 5.4 共享库，用于静态语法检查。
