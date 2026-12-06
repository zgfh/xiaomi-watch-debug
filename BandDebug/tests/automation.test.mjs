import test from 'node:test'
import assert from 'node:assert/strict'
import {api} from '../src/common/native.js'
import {journal} from '../src/common/logger.js'
import {startAutomation,stopAutomation} from '../src/common/automation.js'

test('automation executes a published task once and uploads its result',async()=>{
  const oldFetch=api.fetch,oldStorage=api.storage,oldFile=api.file
  const oldSetInterval=globalThis.setInterval,oldClearInterval=globalThis.clearInterval
  const oldReady=journal.ready,oldRecords=journal.records,oldStore=journal.store
  const timers=[]
  const uploaded=[]
  const values={'bd.device.token':'bd1_test-token'}
  let scriptRequests=0
  api.storage={
    get(options){options.success({value:values[options.key]||''})},
    set(options){values[options.key]=options.value;options.success({ok:true})}
  }
  api.file={
    readText(options){options.fail('missing',301)},
    writeText(options){options.success({ok:true})}
  }
  api.fetch={fetch(options){
    let body
    if(options.url.endsWith('/api/debug/ping')) body='BandDebug ping test'
    else if(options.url.includes('/api/debug/script?runtime=js')){
      scriptRequests++
      body=JSON.stringify({script_id:'task-once',name:'一次性任务',code:"log('auto.execution',{ok:true});return 'DONE'"})
    } else if(options.url.endsWith('/api/debug/logs')){
      const payload=JSON.parse(options.data)
      uploaded.push(...payload.logs)
      body=JSON.stringify({ok:true,accepted:payload.logs.length})
    } else {
      options.fail('unexpected URL',500)
      return
    }
    options.success({code:200,data:body})
    options.complete()
  }}
  globalThis.setInterval=(fn,ms)=>{const timer={fn,ms};timers.push(timer);return timer}
  globalThis.clearInterval=()=>{}
  journal.store={read:async()=>'',write:async()=>{}}
  journal.ready=false
  journal.records=[]
  journal.chars=0

  try{
    startAutomation()
    try {
      await waitFor(()=>uploaded.some(row=>row.message==='auto.execution'))
    } catch (error) {
      error.message += ' requests=' + scriptRequests + ' uploaded=' + uploaded.length + ' local=' + journal.records.map(row=>row.message+':'+JSON.stringify(row.data)).join('|')
      throw error
    }
    const poll=timers.find(timer=>timer.ms===5000)
    assert.ok(poll)
    poll.fn()
    await waitFor(()=>scriptRequests>=2)
    await new Promise(resolve=>setTimeout(resolve,20))
    assert.equal(uploaded.filter(row=>row.message==='auto.execution').length,1)
    assert.equal(values['bd.auto.last-task'],'task-once')
    assert.ok(uploaded.some(row=>row.message==='device.status'&&row.data.state==='completed'))
  }finally{
    stopAutomation()
    api.fetch=oldFetch
    api.storage=oldStorage
    api.file=oldFile
    globalThis.setInterval=oldSetInterval
    globalThis.clearInterval=oldClearInterval
    journal.ready=oldReady
    journal.records=oldRecords
    journal.store=oldStore
  }
})

async function waitFor(predicate){
  const until=Date.now()+2000
  while(Date.now()<until){
    if(predicate())return
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  assert.fail('timed out waiting for automatic task')
}
