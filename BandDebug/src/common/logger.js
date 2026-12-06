import { api } from './native.js'
import { invoke } from './core.js'
import { Journal } from './journal.js'
import { config } from './config.js'
const store={
  async read(slot) {
    // readText 返回明确的文件不存在错误 301 才当作空槽。
    const uri='internal://files/banddebug-journal-'+slot+'.json'
    try { const data=await invoke(api.file,'readText',{uri},5000);return data.text }
    catch(e){if(Number(e.code)===301) return '';throw e}
  },
  write(slot,text){return invoke(api.file,'writeText',{uri:'internal://files/banddebug-journal-'+slot+'.json',text,append:false},5000)}
}
export const journal=new Journal(store,{maxLogs:config.maxLogs,maxChars:config.maxJournalChars,maxData:config.maxLogDataChars})
let initialization=null
export function initializeJournal(){
  if(journal.ready)return Promise.resolve()
  if(!initialization)initialization=journal.init().catch(error=>{initialization=null;throw error})
  return initialization
}
