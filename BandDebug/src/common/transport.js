import { config } from './config.js'
import { api } from './native.js'
import { invoke } from './core.js'
import { createForward } from './forward-adapter.js'

export const modes = ['simple','native']
let mode = 'simple', bridge, inFlight = false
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
        fail(data,code) {record(done?'FETCH_LATE_FAIL':'FETCH_FAIL',{code,detail:String(data).slice(0,100)});settle(reject,new Error('native fail '+code))},
        complete(){record('FETCH_COMPLETE',{})}
      })
    } catch(e) {record('FETCH_ERROR',{});settle(reject,e)}
  })
}
export async function dispatch(req, record = () => {}) {
  if (inFlight) throw new Error('已有网络请求')
  inFlight = true
  try {
    if (mode === 'native') return await nativeRequest(req,record)
    return await client().request(req)
  } finally {inFlight=false}
}
export async function pairDevice(code) {
  if (!/^[0-9]{4}$/.test(code)) throw new Error('请输入四位数字')
  const response = await dispatch({method:'POST',url:config.baseUrl+'/api/debug/pair',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({code})})
  if (response.status === 401) throw new Error('配对码无效，请在管理页重新生成')
  if (response.status !== 200) throw new Error('配对失败 HTTP '+response.status)
  const data = typeof response.body === 'string' ? JSON.parse(response.body) : response.body
  if (!data || typeof data.token !== 'string' || !data.token.startsWith('bd1_')) throw new Error('配对响应无效')
  await invoke(api.storage,'set',{key:'bd.device.token',value:data.token})
}
export async function request(method,path,body) {
  if (!path.startsWith('/api/debug/')) throw new Error('invalid debug endpoint')
  const headers=Object.assign({'Content-Type':'application/json'},config.headers)
  if (!headers.Authorization) {
    const saved=await invoke(api.storage,'get',{key:'bd.device.token',default:''})
    const token=typeof saved==='string' ? saved : saved && saved.value
    if (!token) throw new Error('请在设备配对页输入四位数字')
    headers.Authorization='Bearer '+token
  }
  const r=await dispatch({method,url:config.baseUrl+path,headers,body:body==null?null:JSON.stringify(body)})
  if(r.status<200||r.status>=300) throw new Error('HTTP '+r.status)
  return typeof r.body==='string'?JSON.parse(r.body):r.body
}
export function getScript(){return request('GET','/api/debug/script?runtime=js')}
export function sendLogs(logs){return request('POST','/api/debug/logs',{source:'quickapp',logs})}
