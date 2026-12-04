import { config } from './config.js'
import { api } from './native.js'
import { createForward } from './forward-adapter.js'
let forward
// 传输日志进入独立 UI 状态，不写入待上传日志队列，避免自我递归。
let events = []
function observe(message, data) { events.push({timestamp:Date.now(),message,data}); if(events.length>30) events.shift() }
export function transportEvents() { return events.slice() }
function getForward() {
  if (!forward) {
    if (!api.interconnect || !api.interconnect.instance) throw new Error('interconnect unavailable')
    forward = createForward(api.interconnect.instance(), observe, config.requestTimeout)
  }
  return forward
}
export async function request(method,path,body) {
  if (!path.startsWith('/api/debug/')) throw new Error('invalid debug endpoint')
  const response = await getForward().request({method,url:config.baseUrl+path,headers:Object.assign({'Content-Type':'application/json'},config.headers),body:body == null ? null : JSON.stringify(body)})
  if (response.status < 200 || response.status >= 300) throw new Error('HTTP '+response.status)
  return typeof response.body === 'string' ? JSON.parse(response.body) : response.body
}
export function getScript() { return request('GET','/api/debug/script?runtime=js') }
export function sendLogs(logs) { return request('POST','/api/debug/logs',{source:'quickapp',logs}) }
