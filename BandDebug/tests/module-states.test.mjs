import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {api} from '../src/common/native.js'
import {currentMode} from '../src/common/transport.js'
import {pairDevice,verifyDevice} from '../src/common/device-auth.js'
import {journal} from '../src/common/logger.js'
import {runTest} from '../src/common/tests.js'

test('native default, pairing commits, re-reads and authenticates the stored token',async()=>{
  assert.equal(currentMode(),'native')
  const trace=[]
  let stored
  api.storage={set(o){stored=o.value;trace.push('write');o.success()},get(o){trace.push('read');o.success({value:stored})}}
  api.fetch={fetch(o){
    if(o.url.endsWith('/pair')){trace.push('exchange');o.success({code:200,data:{token:'bd1_example'}})}
    else{trace.push('verify');assert.equal(o.header.Authorization,'Bearer '+stored);o.success({code:200,data:'{"authenticated":true}'})}
  }}
  assert.match(await pairDevice('0012'),/HTTP 200/)
  assert.deepEqual(trace,['exchange','write','read','verify'])
  api.storage.get=o=>o.success('other')
  await assert.rejects(pairDevice('0001'),/回读.*不一致/)
  api.fetch.fetch=o=>o.success({code:401,data:{error:'设备凭据未获授权'}})
  await assert.rejects(verifyDevice(),/设备认证校验.*HTTP 401.*未获授权/)
  api.storage.get=o=>o.fail('无法读取',300)
  await assert.rejects(verifyDevice(),/回读.*300.*无法读取/)
})
test('unpaired local test completes while upload is pending; failed upload preserves result and queue',async()=>{
  const pageURL=new URL('../src/pages/index/index.ux',import.meta.url)
  const ux=await readFile(pageURL,'utf8')
  const script=ux.split('<script>')[1].split('</script>')[0].replace(/from '([^']+)'/g,(_,path)=>"from '"+new URL(path,pageURL).href+"'")
  const page=(await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'))).default
  Object.assign(page,page.private)
  api.file={readText:o=>o.success({text:''}),writeText:o=>o.success()}
  let endRead,started
  const reading=new Promise(resolve=>{started=resolve})
  api.storage={get(o){endRead=()=>o.success('');started()}}
  api.fetch={fetch(){throw new Error('unexpected HTTP')}}
  await page.prepareJournal()
  const upload=page.upload()
  await reading
  await page.localTest('本机清单',()=>runTest('inventory'))
  assert.match(page.testStatus,/本机清单.*PASS/)
  const result=page.testStatus
  endRead()
  await upload
  assert.match(page.uploadStatus,/日志上传.*回读.*请先配对/)
  assert.equal(page.testStatus,result)
  assert.ok(journal.records.some(r=>r.message==='run.finished'))
})
