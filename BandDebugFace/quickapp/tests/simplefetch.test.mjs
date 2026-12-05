import test from 'node:test'
import assert from 'node:assert/strict'
import {createForward} from '../src/common/forward-adapter.js'
import {Journal} from '../src/common/journal.js'

test('SimpleFetch handshakes, reordered UTF-8 fragments, disconnect, explicit resume',async()=>{
  const frames=[]
  const ble={send(o){frames.push(o.data);o.success()}}
  const f=createForward(ble)
  const rx=(type,data={},status='OK')=>ble.onmessage({data:JSON.stringify({type,status,data})})
  const connecting=f.connect()
  assert.equal(frames.pop().type,'SF_HANDSHAKE')
  rx('SF_HANDSHAKE_ACK');await connecting
  rx('SF_HANDSHAKE');assert.equal(frames.pop().type,'SF_HANDSHAKE_ACK')
  const req=f.request({url:'https://example.org',method:'POST',headers:{Test:'yes'},body:'中文'})
  await Promise.resolve()
  const {data}=frames.pop()
  assert.equal(data.headers.Test,'yes')
  assert.equal(data.body,'中文')
  const encoded=Buffer.from('中文🚀').toString('base64')
  rx('SF_RESPONSE',{id:data.id,chunk:2,totalChunks:2,body:encoded.slice(5)})
  rx('SF_RESPONSE',{id:data.id,chunk:1,totalChunks:2,body:encoded.slice(0,5),statusCode:200})
  assert.equal((await req).body,'中文🚀')
  f.close();rx('SF_HANDSHAKE');await assert.rejects(f.request({}),/连接/)
  const again=f.connect();rx('SF_HANDSHAKE_ACK');await again;f.close()
})
test('250+ stored logs accept local events without queuing a write per event',async()=>{
  let writes=0
  const rows=Array.from({length:250},(_,seq)=>({run_id:'old',seq,message:'历史'}))
  const store={read:async i=>i?'':JSON.stringify({revision:4,records:rows}),write:async()=>{writes++}}
  const j=new Journal(store,{maxLogs:384,maxChars:160000});await j.init()
  for(let i=0;i<90;i++)assert.equal(j.add('INFO','测试',i),true)
  await j.save();assert.ok(writes<8)
  let sent=0
  await j.upload(async part=>{sent+=part.length;return {ok:true}})
  assert.equal(sent,341);assert.equal(j.records.length,0)
})
