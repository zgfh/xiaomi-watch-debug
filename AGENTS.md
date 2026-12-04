# 手环 CI 与发布

GitHub Actions 的 ci.yml 在 main 成功完成后，205 上的 cc-connect 任务 30a5c2bb 每分钟调用 scripts/publish-ci.py。脚本发布 banddebug-rpk、banddebug-face-bridge-rpk 和 banddebug-face-windows-native，到 https://xiaomi-watch.t.daozzg.com/download 提供下载及 AstroBox 安装。两个 RPK 使用同一包名，桥接版用于配合诊断表盘。

手动复查可在本目录执行 GH_CONFIG_DIR=/root/.config/gh python3 scripts/publish-ci.py。首次发布会核对 Actions 归档摘要、登记下载资源并回读公网文件与资源接口。已验证的同次构建会跳过。
