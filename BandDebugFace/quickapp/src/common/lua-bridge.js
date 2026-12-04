import { api } from './native.js'
import { invoke } from './core.js'
import { request } from './transport.js'
import { encodeLuaScript, parseLuaLog, encodeLuaAck } from './lua-protocol.js'
const prefix='internal://files/bd-lua-'
async function read(name){const r=await invoke(api.file,'readText',{uri:prefix+name},5000);return r.text}
async function write(name,text){await invoke(api.file,'writeText',{uri:prefix+name,text,append:false},5000);if(await read(name)!==text)throw new Error('Readback mismatch: '+name)}
export async function syncLua(){const s=await request('GET','/api/debug/script?runtime=lua');if(!s||s.script_id==null)return 'No Lua script';await write('script.txt',encodeLuaScript(s));return 'Lua: '+s.script_id}
export async function probeLua(){return await read('probe.txt')}
export async function getLuaLogs(){
  const valid=[], errors=[]
  for(let i=0;i<2;i++){try{const p=parseLuaLog(await read('log-'+i+'.txt'));if(p)valid.push(p);else errors.push('slot '+i+' invalid')}catch(e){errors.push('slot '+i+' '+(e.code||e.message||String(e)))}}
  if(!valid.length)throw new Error('No valid Lua logs: '+errors.join('; '))
  valid.sort((a,b)=>b.generation-a.generation);return valid[0].records
}
export async function uploadLua(){
  const logs=await getLuaLogs()
  for(const record of logs){const result=await request('POST','/api/debug/logs',{source:'lua',logs:[record]});if(!result||result.ok!==true)throw new Error('Lua log not acknowledged')}
  const ack=encodeLuaAck(logs);if(ack)await write('ack.txt',ack)
  return logs.length
}
