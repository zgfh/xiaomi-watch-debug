import { api, loadErrors } from './native.js'
import { journal } from './logger.js'
import { uid, invoke, probeDynamic, compileScript, validateScript } from './core.js'
import { reason } from './errors.js'
import { config } from './config.js'
let active=null, visibility='unknown', lastMotor=null
export function lifecycle(state) { visibility=state; journal.add('INFO','lifecycle.'+state,{active:active&&active.ctx.run_id}) }
export function isRunning(){return !!active}
export function confirmMotor(answer){if(lastMotor)journal.add('MANUAL','motor confirmation',{answer,notVerifiedByAPI:true},lastMotor)}
function context(id) {
  const failures=[];const ctx={run_id:uid(),script_id:id};const timers=[];const cleanups=[];let stopped=false;let pending=0
  const record=(level,msg,data)=>journal.add(level,msg,{visibility,value:data},ctx)
  function schedule(fn,ms,repeat){
    if(stopped)throw new Error('run stopped');if(timers.length>=32)throw new Error('timer limit');let id
    const handler=()=>{if(stopped)return; if(!repeat){const n=timers.findIndex(t=>t.id===id);if(n>=0)timers.splice(n,1)};try{const r=fn();if(r&&typeof r.then==='function')r.catch(e=>record('ERROR','timer rejection',e))}catch(e){record('ERROR','timer throw',e)}}
    id=repeat?setInterval(handler,Math.max(100,ms)):setTimeout(handler,Math.max(0,ms));timers.push({id,repeat});return id
  }
  function cancel(id){const n=timers.findIndex(t=>t.id===id);if(n>=0){const t=timers.splice(n,1)[0];t.repeat?clearInterval(id):clearTimeout(id)}}
  const log=(msg,data)=>record('INFO',msg,data), warn=(msg,data)=>record('WARN',msg,data),error=(msg,data)=>record('ERROR',msg,data)
  const sleep=ms=>new Promise((resolve,reject)=>{let done=false; const id=schedule(()=>{done=true;resolve()},ms,false);cleanups.push(()=>{if(!done){done=true;cancel(id);reject(new Error("run stopped"))}})})
  async function call(module,method,args={},timeout=5000){
    if(stopped)throw new Error("run stopped")
    const target=typeof module==='string'?api[module]:module
    log('api.call',{module:typeof module==='string'?module:'object',method,args});pending++
    try{return await invoke(target,method,args,timeout,(event,data)=>record(event==='FAIL'||event==='THROW'||event==='TIMEOUT'?'ERROR':'INFO',method+'.'+event,data))}
    finally{pending--}
  }
  function sync(module,method,...args){if(stopped && method.indexOf("unsubscribe")!==0 && method!=="delete")throw new Error("run stopped");const target=api[module];if(!target||typeof target[method]!=='function')throw new Error('UNSUPPORTED '+module+'.'+method);log('api.call',{module,method,args});try{const ret=target[method](...args);log('api.return',{module,method,ret});return ret}catch(e){error('api.throw',e);throw e}}
  async function test(name,fn){if(stopped)throw new Error("run stopped");log('test.start',name);try{const v=await fn();log('test.result',{name,result:v===undefined?'CALL_OK':v});return v}catch(e){failures.push(name+' · '+reason(e));error('test.fail',{name,error:e});if(stopped)throw e;return 'FAIL'}}
  const consoleProxy={log:(...a)=>log('console.log',a),info:(...a)=>log('console.info',a),warn:(...a)=>warn('console.warn',a),error:(...a)=>error('console.error',a),debug:(...a)=>log('console.debug',a)}
  return {ctx,failures,log,warn,error,call,sync,sleep,test,consoleProxy,schedule,cancel,cleanups,loadErrors,api,
    counts:()=>({timers:timers.length,pending}),
    stop(){stopped=true;while(timers.length)cancel(timers[0].id);while(cleanups.length){try{cleanups.pop()()}catch(e){error('cleanup error',e)}}},
    motor(){lastMotor=ctx}}
}
export async function run(id,fn){
  if(active)throw new Error('已有测试运行，先停止或结束');if(!journal.ready)throw new Error('日志尚未初始化')
  const c=context(id);c.topDone=false;active=c;c.log('run.start',{dynamic:probeDynamic()})
  try{const value=await Promise.race([Promise.resolve().then(()=>fn(c)),new Promise((resolve,reject)=>{c.abort=()=>reject(new Error("run stopped"))})]);c.log('script.return',{value,remaining:c.counts()});if(id.startsWith('builtin.') && c.failures.length) return c.failures.length+' 项异常 · '+c.failures[0];return value}
  catch(e){c.error('script.exception',e);throw e}
  finally{c.topDone=true;if(active===c&&c.counts().timers===0&&c.counts().pending===0){c.stop();active=null;c.log('run.finished',{});await journal.save()}else if(active===c)c.log('run.awaiting callbacks',c.counts())}
}
export function stop(){if(active){const c=active;active=null;c.stop();if(c.abort)c.abort();c.log('run.stopped',{});journal.save().catch(()=>{})}}
export function finishIfIdle(){if(active&&active.topDone&&active.counts().timers===0&&active.counts().pending===0){const c=active;active=null;c.stop();c.log('run.finished',{});journal.save().catch(()=>{})}}
export function runRemote(input, extraApi = {}) {
  const script = validateScript(
    input,
    config.maxScriptChars
  )

  return run(script.script_id, c => {
    const fn = compileScript(script.code)

    return fn(
      Object.assign({}, api, extraApi),
      c.log,
      c.warn,
      c.error,
      c.consoleProxy,
      c.call,
      c.sleep,
      c.test,
      (fn, ms) => c.schedule(fn, ms, false),
      c.cancel,
      (fn, ms) => c.schedule(fn, ms, true),
      c.cancel,
      loadErrors
    )
  })
}
