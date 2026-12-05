import { authorized } from './device-auth.js'
export function getScript(runtime='js') {
  return authorized('下载 '+runtime+' 脚本','GET','/api/debug/script?runtime='+runtime)
}
export async function sendLogs(logs,source='quickapp') {
  const ack=await authorized('发送 '+source+' 日志','POST','/api/debug/logs',{source,logs})
  if(ack.ok!==true) throw new Error('上传日志 · HTTP 200 · 缺少持久化确认')
  return ack
}
