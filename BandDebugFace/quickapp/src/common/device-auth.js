import { config } from './config.js'
import { api } from './native.js'
import { invoke } from './core.js'
import { dispatch } from './transport.js'
import { reason, stage } from './errors.js'

const key='bd.device.token'

export async function jsonRequest(label, method, path, body, headers={}) {
  const response=await stage(label+'发送',()=>dispatch({
    method,url:config.baseUrl+path,
    headers:Object.assign({'Content-Type':'application/json'},headers),
    body:body==null?null:JSON.stringify(body)
  }))
  const status=response.status
  let data=response.body
  if(typeof data==='string') {
    try {data=JSON.parse(data)}
    catch(e) {data=null}
  }
  if(!Number.isInteger(status)||status<200||status>=300) {
    const fallback=status===401?'凭据或配对码无效':status===403?'权限不足':'服务器未提供原因'
    throw new Error(label+' · HTTP '+status+' · '+reason(data && data.error || fallback))
  }
  if(!data || typeof data!=='object') throw new Error(label+' · HTTP '+status+' · 响应不是 JSON 对象')
  return data
}
async function readToken() {
  return stage('回读设备凭据',async()=>{
    const saved=await invoke(api.storage,'get',{key,default:''})
    const value=typeof saved==='string'?saved:saved && (saved.value || saved.data)
    if(typeof value!=='string'||!value) throw new Error('本机没有设备凭据，请先配对')
    return value
  })
}
export async function authorized(label,method,path,body) {
  const headers=Object.assign({},config.headers)
  if(!headers.Authorization) headers.Authorization='Bearer '+await readToken()
  return jsonRequest(label,method,path,body,headers)
}
export async function verifyDevice(expected) {
  const stored=await readToken()
  if(expected && stored!==expected) throw new Error('回读设备凭据 · 写入与读回的值不一致')
  const reply=await jsonRequest('设备认证校验','GET','/api/debug/auth/check',null,{Authorization:'Bearer '+stored})
  if(reply.authenticated!==true) throw new Error('设备认证校验 · HTTP 200 · 服务端未确认认证')
  return '凭据已回读，认证通过 HTTP 200'
}
export async function pairDevice(code) {
  if(!/^[0-9]{4}$/.test(code)) throw new Error('配对输入 · 请输入四位数字')
  const data=await jsonRequest('兑换配对码','POST','/api/debug/pair',{code})
  if(typeof data.token!=='string'||!data.token.startsWith('bd1_')) throw new Error('兑换配对码 · HTTP 200 · 缺少设备凭据')
  await stage('写入设备凭据',()=>invoke(api.storage,'set',{key,value:data.token}))
  return verifyDevice(data.token)
}
