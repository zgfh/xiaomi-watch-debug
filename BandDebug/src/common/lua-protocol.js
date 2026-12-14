// Pure protocol helpers, independently unit-tested.
export function encodeLuaScript(s) {
  if (!s || typeof s.script_id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(s.script_id) || typeof s.code !== 'string' || !s.code.trim()) throw new Error('Invalid Lua script ID/code')
  let bytes=0
  for (let i=0;i<s.code.length;i++) {const n=s.code.charCodeAt(i); if(n<128)bytes++;else if(n<2048)bytes+=2;else if(n>=0xd800&&n<=0xdbff&&i+1<s.code.length&&s.code.charCodeAt(i+1)>=0xdc00&&s.code.charCodeAt(i+1)<=0xdfff){bytes+=4;i++}else bytes+=3}
  if(bytes>24000)throw new Error('Lua script exceeds 24000 bytes')
  return 'BDSCRIPT1 '+s.script_id+'\n'+s.code+'\nEND BDSCRIPT1\n'
}
export function parseLuaLog(text) {
  if(typeof text!=='string'||text.length>50000)return null
  const m=/^BDLOG1 (\d+) (\d+)\n([\s\S]*)\nEND BDLOG1\n$/.exec(text)
  if(!m)return null
  try {
    const records=m[3]?m[3].split('\n').map(x=>JSON.parse(x)):[]
    if(records.length!==Number(m[2])||records.length>160||!Number.isSafeInteger(Number(m[1]))||records.some(r=>!r||r.source!=='lua'||typeof r.run_id!=='string'||!/^[A-Za-z0-9_-]+$/.test(r.run_id)||!Number.isSafeInteger(r.seq)||r.seq<1))return null
    return {generation:Number(m[1]),records}
  }catch(e){return null}
}
export function encodeLuaAck(records) {
  if(!records.length)return null
  const last=records[records.length-1]
  return 'BDACK1 '+records.length+' '+last.run_id+' '+last.seq+'\n'
}
