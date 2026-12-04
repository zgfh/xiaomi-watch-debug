import { safe, uid } from './core.js'
// 双槽快照：读取最新有效 revision，写入另一槽。仅在 ACK 后移除日志。
export class Journal {
  constructor(store, options = {}) {
    this.store = store; this.maxLogs=options.maxLogs||180; this.maxChars=options.maxChars||48000; this.maxData=options.maxData||1500
    this.records=[]; this.revision=0; this.slot=0; this.seq=0; this.systemRun=uid(); this.queue=Promise.resolve(); this.ready=false; this.error=''; this.dropped=0; this.uploading=false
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
    this.ready=true
    this.add('INFO','journal recovered',{count:this.records.length,readErrors})
  }
  add(level,message,data,ctx={}) {
    const rec={source:'quickapp',run_id:ctx.run_id||this.systemRun,script_id:ctx.script_id||'system',seq:++this.seq,timestamp:Date.now(),level,message:String(message).slice(0,180),data:safe(data,this.maxData)}
    const next=this.records.concat([rec])
    if(next.length>this.maxLogs || JSON.stringify(next).length>this.maxChars) { this.dropped++;this.error='日志已满，先上传；丢弃 '+this.dropped;return false }
    this.records.push(rec)
    if(this.ready) this.save().catch(()=>{})
    return true
  }
  save() {
    // 在写入实际开始时抓最新快照，避免为每条事件长期保存大字符串。
    this.queue=this.queue.catch(()=>{}).then(async()=>{
      const slot=1-this.slot, revision=this.revision+1
      await this.store.write(slot,JSON.stringify({revision,records:this.records,dropped:this.dropped}))
      this.slot=slot;this.revision=revision
      this.error=this.dropped ? '累计丢弃 '+this.dropped+' 条' : ''
    }).catch(e=>{this.error='journal write: '+String(e);throw e})
    return this.queue
  }
  async upload(send) {
    if(!this.ready||this.uploading) throw new Error('journal not ready or uploading')
    this.uploading=true
    try {
      await this.save(); const batch=this.records.slice(); let n=0
      for(const rec of batch) {
        const ack=await send([rec]); if(!ack||ack.ok!==true) throw new Error('missing persistence ACK')
        this.records=this.records.filter(x=>!(x.run_id===rec.run_id&&x.seq===rec.seq));n++
        await this.save()
      }
      return n
    } finally {this.uploading=false}
  }
}
