import { api } from './native.js'
import { uid } from './core.js'
import { config } from './config.js'
import { journal } from './logger.js'
import { dispatch, connect, currentMode, readyState, disconnect, transportEvents } from './transport.js'

const common=['HTTPS GET','GET JSON','POST 中文','Header','1KB','4KB','16KB','超时','404','500']
export function cases(mode) {
  if(mode==='native') return ['模块','HTTP GET',...common,'断线复测','恢复后复测','息屏请求','息屏回调']
  if(mode==='simple') return ['BLE 状态','握手','心跳',...common,'SSE','重连']
  throw new Error('未知通信模式')
}
export const isSleep = name => name.startsWith('息屏')
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
let running=false
export function probeRunning(){return running}
export async function runProbes(names, visible, show) {
  if(running) throw new Error('测试进行中')
  running=true
  try {
    for(const name of names) {
      const id=uid(), mode=currentMode(), start=Date.now()
      const log=(message,details)=>journal.add('INFO',message,Object.assign({id,mode,name,elapsed:Date.now()-start,pageVisible:visible()},details),{run_id:id,script_id:'fetch-probe'})
      try {
        const result=await probe(name,mode,id,log)
        log('FETCH_RESULT',result);show(name+' '+JSON.stringify(result).slice(0,140))
      } catch(e) {
        log('FETCH_TEST_FAIL',{error:String(e)});show(name+' '+String(e))
      } finally {
        if(journal.ready)await journal.save()
      }
    }
  } finally {running=false}
}
async function probe(name,mode,id,log) {
  if(name==='模块') return {module:!!api.fetch,method:!!api.fetch&&typeof api.fetch.fetch==='function'}
  if(name==='BLE 状态') return await readyState()
  if(name==='握手'||name==='重连'){if(name==='重连')disconnect();return {state:await connect()}}
  if(name==='心跳'){
    await connect();const start=Date.now()
    await wait(12000)
    const pong=transportEvents().find(e=>e.timestamp>=start&&e.message==='心跳往返')
    if(!pong)throw new Error('未收到心跳回复')
    return pong.data
  }
  if(isSleep(name)) {
    disconnect();log('SLEEP_FETCH_ARMED',{delay:name==='息屏请求'?30000:0})
    if(journal.ready)await journal.save()
    if(name==='息屏请求') {await wait(30000);log('SLEEP_TIMER_CALLBACK',{})}
  }
  const echo=['GET JSON','POST 中文','Header'].includes(name)
  let path=echo?'echo?value=banddebug':'ping'
  if(name.endsWith('KB'))path='size?bytes='+parseInt(name,10)*1024
  if(name==='超时'||name==='息屏回调')path='delay?ms='+ (name==='超时'?3000:5000)
  if(name==='404'||name==='500')path='status?code='+name
  if(name==='SSE')path='sse'
  const url=(name==='HTTP GET'?config.baseUrl.replace('https:','http:'):config.baseUrl)+'/api/debug/'+path
  const payload={source:'banddebug',message:'小米手环网络测试',timestamp:Date.now()}
  const req={url,method:name==='POST 中文'?'POST':'GET',headers:{'X-Test-ID':id,'X-Debug-Test':mode,'Content-Type':'application/json'},body:name==='POST 中文'?JSON.stringify(payload):null,sse:name==='SSE',timeout:name==='超时'?800:12000}
  log('FETCH_BEGIN',{url,method:req.method})
  let res
  try {res=await dispatch(req,log)} catch(e) {
    if(name==='超时' && /timeout|超时/i.test(String(e)))return {expectedTimeout:true}
    throw e
  }
  const body=typeof res.body==='string'?res.body:JSON.stringify(res.body)
  const result={status:res.status,chars:body.length,preview:body.slice(0,180),url}
  log('FETCH_RESPONSE',result)
  if(name==='SSE'){if(!Array.isArray(res.body)||res.body.join(',')!=='1,2,3')throw new Error('SSE 内容不完整');return result}
  if(name==='超时')throw new Error('未观察到超时')
  const expected=name==='404'||name==='500'?Number(name):200
  if(res.status!==expected)throw new Error('响应校验 · HTTP '+res.status+' · 预期 '+expected)
  if(echo){const json=JSON.parse(body);if(json.id!==id||json.test!==mode||json.value!=='banddebug'||(req.body&&json.body.message!==payload.message))throw new Error('回显不匹配')}
  if(name.endsWith('KB')){const n=parseInt(name,10)*1024;if(body.length!==n||body!=='0123456789abcdef'.repeat(n/16))throw new Error('响应不完整')}
  if(path==='ping'&&!body.startsWith('BandDebug ping '))throw new Error('未收到探针响应')
  return result
}
