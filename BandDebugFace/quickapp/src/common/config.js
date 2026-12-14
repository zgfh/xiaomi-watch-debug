export const config = {
  versionName: '0.7.1',
  versionCode: 18,
  buildFlavor: '历史桥接版',
  baseUrl: 'https://xiaomi-watch.t.daozzg.com',
  // 配置真实鉴权。不要提交生产密钥；优先沿用现有插件鉴权。
  headers: {},
  requestTimeout: 15000,
  // 单条日志也可能超过 BLE 上限，接入已有分片协议后再提高。
  maxLogDataChars: 1500,
  maxScriptChars: 16000,
  maxLogs: 384,
  maxJournalChars: 160000
}
