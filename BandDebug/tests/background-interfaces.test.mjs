import test from 'node:test'
import assert from 'node:assert/strict'
import {api,loadErrors} from '../src/common/native.js'
import {journal} from '../src/common/logger.js'
import {runTest} from '../src/common/tests.js'

test('background interface check reports module loading and shape without invoking APIs',async()=>{
  const names=['schedule','event','audio','request','geolocation','alarm','serviceclient']
  const previousModules=Object.fromEntries(names.map(name=>[name,api[name]]))
  const previousErrors=Object.fromEntries(names.map(name=>[name,loadErrors[name]]))
  const previousStore=journal.store
  const previousReady=journal.ready
  const previousRecords=journal.records
  let methodCalls=0
  let getterCalls=0
  try{
    api.schedule={schedule(){methodCalls++},state:'ready'}
    api.event={}
    Object.defineProperty(api.event,'lazy',{enumerable:true,get(){getterCalls++;throw new Error('getter must not run')}})
    api.audio={play(){methodCalls++}}
    api.request={request(){methodCalls++}}
    api.geolocation=null
    api.alarm={setAlarm(){methodCalls++}}
    api.serviceclient={connect(){methodCalls++}}
    for(const name of names)delete loadErrors[name]
    loadErrors.geolocation='native module unavailable'
    journal.store={write:async()=>{}}
    journal.ready=true
    journal.records=[]
    journal.chars=0

    const result=await runTest('background')
    assert.match(result,/6\/7 模块已加载/)
    const reports=journal.records.filter(record=>record.message==='background.interface')
    assert.equal(reports.length,7)
    const schedule=reports.find(record=>record.data.value.module==='schedule').data.value
    assert.deepEqual(schedule.methods,['schedule'])
    assert.ok(schedule.properties.includes('state:string'))
    const event=reports.find(record=>record.data.value.module==='event').data.value
    assert.ok(event.properties.includes('lazy:accessor'))
    const geolocation=reports.find(record=>record.data.value.module==='geolocation').data.value
    assert.equal(geolocation.loaded,false)
    assert.equal(geolocation.loadError,'native module unavailable')
    assert.equal(methodCalls,0)
    assert.equal(getterCalls,0)
  }finally{
    for(const name of names){
      api[name]=previousModules[name]
      if(previousErrors[name]===undefined)delete loadErrors[name]
      else loadErrors[name]=previousErrors[name]
    }
    journal.store=previousStore
    journal.ready=previousReady
    journal.records=previousRecords
  }
})
