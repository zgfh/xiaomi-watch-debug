import { reason } from './errors.js'
import { config } from './config.js'
import { api } from './native.js'
import { invoke } from './core.js'
import { createForward } from './forward-adapter.js'

export const modes = ['native','simple']
let mode = 'native', bridge, inFlight = 0, requestTail = Promise.resolve()
const events = []
export function observe(message,data) {
  events.push({timestamp:Date.now(),message,data})
  if (events.length > 48) events.shift()
}
export function transportEvents() { return events.slice() }
export function currentMode() { return mode }
export function disconnect() { if (bridge) bridge.close() }
export function selectMode(next) {
  if (!modes.includes(next) || inFlight) throw new Error('通信忙或模式无效')
  disconnect()
  bridge = null
  mode = next
  listen()
  observe('模式', {mode})
}
function client() {
  if (!bridge) {
    if (!api.interconnect) throw new Error('interconnect unavailable')
    const connection = api.interconnect.instance()
    bridge = createForward(connection,observe,config.requestTimeout)
  }
  return bridge
}
export function listen() { if (mode === 'simple') client() }
export async function connect() {
  if (mode === 'simple') await client().connect()
  else {
    const r=await dispatch({method:'GET',url:config.baseUrl+'/api/debug/ping',headers:{}})
    if(r.status!==200 || !String(r.body).startsWith('BandDebug ping ')) throw new Error('原生连通性探测 · HTTP '+r.status+' · 未收到预期响应')
    return 'Native Fetch · HTTP 200'
  }
  return connectionState()
}
export function connectionState() {
  if (mode === 'native') return '原生网络'
  if (mode === 'simple' && bridge) return bridge.state()
  return bridge ? '监听中' : '未连接'
}
export function readyState() { return invoke(api.interconnect.instance(),'getReadyState',{},3000) }

function nativeRequest(req, record) {
  if (!api.fetch || typeof api.fetch.fetch !== 'function') throw new Error('@system.fetch unavailable')
  return new Promise((resolve,reject) => {
    let done = false
    const timer = setTimeout(() => {
      done=true; record('FETCH_TIMEOUT',{}); reject(new Error('native timeout'))
    },req.timeout || config.requestTimeout)
    function settle(fn,value) {if (!done) {done=true;clearTimeout(timer);fn(value)}}
    try {
      api.fetch.fetch({
        url:req.url,method:req.method,header:req.headers,data:req.body,responseType:'text',
        success(res) {
          record(done?'FETCH_LATE_SUCCESS':'FETCH_SUCCESS',{code:res.code,length:String(res.data || '').length,contentType:(res.headers || {})['Content-Type']})
          settle(resolve,{status:res.code,body:res.data})
        },
        fail(data,code) {record(done?'FETCH_LATE_FAIL':'FETCH_FAIL',{code,detail:reason(data)});settle(reject,new Error('Native Fetch 错误 '+code+' '+reason(data)))},
        complete(){record('FETCH_COMPLETE',{})}
      })
    } catch(e) {record('FETCH_ERROR',{});settle(reject,e)}
  })
}
export async function dispatch(req, record = () => {}) {
  const selectedMode = mode
  inFlight++
  const request = requestTail.then(() => selectedMode === 'native'
    ? nativeRequest(req,record)
    : client().request(req))
  requestTail = request.then(() => undefined, () => undefined)
  try { return await request }
  finally { inFlight-- }
}
