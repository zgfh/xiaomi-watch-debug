// 唯一需要对接用户现有透传协议的文件。
// 默认实现的是本项目的示例协议，不声称与 Simple Forward 兼容。
// 若项目已有 Promise HTTP client，可替换 createForward，保持 request/close 接口。
export function encodeRequest(r) {
  return { type: 'http_request', id: r.id, method: r.method, url: r.url, headers: r.headers, body: r.body }
}
export function decodeResponse(event) {
  let data = event && event.data !== undefined ? event.data : event
  if (typeof data === 'string') data = JSON.parse(data)
  if (!data || data.type !== 'http_response' || typeof data.id !== 'string') return null
  return { id: data.id, status: Number(data.status), body: data.body, error: data.error }
}
export function createForward(connection, observe = () => {}, timeoutMs = 15000) {
  const pending = Object.create(null)
  let count = 0
  let closed = false
  const prefix = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9)
  function finish(id, err, result) {
    const p = pending[id]; if (!p) return
    delete pending[id]; clearTimeout(p.timer)
    err ? p.reject(err) : p.resolve(result)
  }
  connection.onmessage = event => {
    try {
      const r = decodeResponse(event)
      if (!r) { observe('unmatched message', {}); return }
      observe('response', {id:r.id,status:r.status})
      if (!pending[r.id]) return
      if (r.error || !Number.isFinite(r.status)) finish(r.id, new Error(String(r.error || 'invalid HTTP status')))
      else finish(r.id, null, r)
    } catch (e) { observe('decode error', {error:String(e)}) }
  }
  connection.onopen = () => observe('connected', {})
  connection.onclose = () => { observe('disconnected', {}); Object.keys(pending).forEach(id => finish(id,new Error('BLE disconnected'))) }
  connection.onerror = e => observe('BLE error', e)
  return {
    request(req) {
      return new Promise((resolve,reject) => {
        if (closed) { reject(new Error('transport closed')); return }
        if (Object.keys(pending).length) { reject(new Error('one request at a time')); return }
        const id = prefix + '-' + (++count)
        pending[id] = {resolve,reject,timer:setTimeout(() => finish(id,new Error('HTTP response timeout')),timeoutMs)}
        try {
          observe('send', {id,method:req.method,path:req.url.split('?')[0],bodyChars:(req.body || '').length})
          connection.send({data:encodeRequest(Object.assign({},req,{id})),success(){observe('BLE send accepted',{id})},fail(data,code){finish(id,new Error('BLE send failed: '+code+' '+String(data)))}})
        } catch (e) { finish(id,e) }
      })
    },
    close() { closed = true; Object.keys(pending).forEach(id => finish(id,new Error('transport closed'))) }
  }
}
