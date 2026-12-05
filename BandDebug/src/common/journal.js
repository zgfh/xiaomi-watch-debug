import { safe, uid } from './core.js'
// 双槽快照：读取最新有效 revision，写入另一槽。仅在 ACK 后移除日志。
export class Journal {
  constructor(store, options = {}) {
    this.store = store; this.maxLogs=options.maxLogs||180; this.maxChars=options.maxChars||48000; this.maxData=options.maxData||1500
    this.records=[]; this.revision=0; this.slot=0; this.seq=0; this.systemRun=uid(); this.writing=null; this.dirty=false; this.chars=0; this.pause=false; this.ready=false; this.error=''; this.dropped=0; this.uploading=false
  }
  async init() {
    const snapshots=[]; let readErrors=0
    for (let i=0;i<2;i++) {
      try { const raw=await this.store.read(i); if(raw) { const p=JSON.parse(raw); if(!Number.isInteger(p.revision)||!Array.isArray(p.records)) throw new Error('bad journal'); snapshots.push({p,i}) } }
      catch(e) { readErrors++; this.error='journal read: '+String(e) }
    }
    if(readErrors && !snapshots.length) throw new Error(this.error)
    snapshots.sort((a,b)=>b.p.revision-a.p.revision)
    if(snapshots.length) { const s=snapshots[0]; this.revision=s.p.revision;this.slot=s.i;this.records=s.p.records.concat(this.records);this.dropped=s.p.dropped||0 }
    this.chars=this.records.reduce((sum,item)=>sum+JSON.stringify(item).length+1,0)
    this.ready=true
    this.add('INFO','journal recovered',{count:this.records.length,readErrors})
  }
  add(level,message,data,ctx={}) {
    const rec={source:'quickapp',run_id:ctx.run_id||this.systemRun,script_id:ctx.script_id||'system',seq:++this.seq,timestamp:Date.now(),level,message:String(message).slice(0,180),data:safe(data,this.maxData)}
    const size=JSON.stringify(rec).length+1
    if(this.records.length>=this.maxLogs || this.chars+size>this.maxChars) {
      this.dropped++
      return false
    }
    this.chars+=size
    this.records.push(rec)
    if(this.ready) this.save().catch(()=>{})
    return true
  }
  save() {
    this.dirty=true
    if(!this.writing) {
      this.writing=Promise.resolve().then(async()=>{
        try {
          while(this.dirty) {
            this.dirty=false
            const slot=1-this.slot, revision=this.revision+1
            await this.store.write(slot,JSON.stringify({revision,records:this.records,dropped:this.dropped}))
            this.slot=slot;this.revision=revision;this.error=''
          }
        } catch(e) {this.error='journal write: '+String(e);throw e}
        finally {this.writing=null}
      })
    }
    return this.writing
  }
  async upload(send) {
    if(!this.ready||this.uploading) throw new Error('journal not ready or uploading')
    this.uploading=true;this.pause=false
    try {
      await this.save(); const batch=this.records.slice(); let n=0
      for(let i=0;i<batch.length && !this.pause;) {
        const part=[]; let chars=0
        while(i<batch.length && part.length<8) {
          const rec=batch[i], size=JSON.stringify(rec).length+1
          if(part.length && chars+size>2400)break
          part.push(rec);chars+=size;i++
        }
        const ack=await send(part); if(!ack||ack.ok!==true) throw new Error('missing persistence ACK')
        this.records.splice(0,part.length);this.chars-=chars;n+=part.length
        await this.save()
      }
      return n
    } finally {this.uploading=false}
  }
}
