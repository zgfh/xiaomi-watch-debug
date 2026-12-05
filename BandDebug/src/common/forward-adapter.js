import { attachInterconnect } from './interconnect.js'
import { requestFrame, receiveResponse } from './simpleFetch.js'

export function createForward(connection, observe = () => {}, timeout = 15000) {
  let enabled = true, active = false, counter = 0
  let handshake, pending, ping, pong, retry, pingAt
  const prefix = Date.now().toString(36)
  const send = attachInterconnect(connection, receive, () => {
    if (enabled) connect().catch(() => {})
  }, lost, observe)

  function transmit(frame, fail = lost) {
    const data = frame.data || {}
    observe('发送 ' + frame.type, {id:data.id, method:data.method})
    send(frame, fail)
  }
  function finish(error, response) {
    if (!pending) return
    const request = pending
    pending = null
    clearTimeout(request.timer)
    if (error) request.reject(error)
    else request.resolve(response)
  }
  function settleHandshake(ok, reason) {
    if (!handshake) return
    clearTimeout(handshake.timer)
    const waiter = handshake
    handshake = null
    if (ok) waiter.resolve()
    else waiter.reject(new Error('SimpleFetch 握手 · '+reason))
  }
  function lost(reason) {
    clearInterval(ping)
    clearTimeout(pong)
    clearTimeout(retry)
    active = false
    settleHandshake(false,reason)
    finish(new Error(reason))
    observe(reason, {})
    if (enabled) retry = setTimeout(() => connect().catch(() => {}), 5000)
  }
  function activate() {
    clearTimeout(retry)
    settleHandshake(true)
    if (active) return
    active = true
    observe('握手成功', {})
    ping = setInterval(() => {
      pingAt = Date.now()
      pong = setTimeout(() => lost('心跳超时'), 5000)
      transmit({type:'SF_PING', data:{ts:Date.now()}})
    }, 10000)
  }
  function connect() {
    enabled = true
    clearTimeout(retry)
    if (active) return Promise.resolve()
    if (handshake) return handshake.promise
    let resolve, reject
    const promise = new Promise((yes,no) => { resolve=yes; reject=no })
    handshake = {promise,resolve,reject,timer:setTimeout(() => lost('握手超时'), 5000)}
    transmit({type:'SF_HANDSHAKE',data:{}})
    return promise
  }
  function close() { enabled = false; lost('已断开') }
  function receive(frame) {
    if (!enabled) return
    const data = frame.data || {}
    observe('接收 ' + frame.type, {id:data.id, chunk:data.chunk, total:data.totalChunks, http:data.statusCode})
    switch (frame.type) {
      case 'SF_HANDSHAKE':
        activate()
        transmit({type:'SF_HANDSHAKE_ACK',status:'OK',data:{}})
        break
      case 'SF_HANDSHAKE_ACK':
        if (handshake && frame.status === 'OK') activate()
        break
      case 'SF_CLOSE_BRIDGE':
        close()
        transmit({type:'SF_CLOSE_BRIDGE_ACK',status:'OK',data:{}}, () => {})
        break
      case 'SF_PONG':
        if (frame.status === 'OK') { clearTimeout(pong); observe('心跳往返', {ms:Date.now()-pingAt}) }
        break
      case 'SF_SSE_EVENT':
        if (pending && pending.events && data.id === pending.id && pending.events.length < 16) pending.events.push(String(data.data).slice(0,200))
        break
      case 'SF_SSE_END':
        if (pending && pending.events && data.id === pending.id) finish(null,{body:pending.events})
        break
      case 'SF_SSE_ERROR':
        if (pending && data.id === pending.id) finish(new Error('SimpleFetch SSE error'))
        break
      case 'SF_RESPONSE':
        if (!pending || data.id !== pending.id) break
        try {
          const result = receiveResponse(pending,frame)
          if (result && !Number.isInteger(result.status)) throw new Error('Invalid HTTP status')
          if (result) finish(null,result)
        } catch (e) { finish(e) }
        break
    }
  }
  return {
    connect, close,
    state:() => active ? '已连接' : handshake ? '握手中' : enabled ? '等待连接' : '已断开',
    async request(req) {
      if (!enabled) throw new Error('请先连接 SimpleFetch')
      await connect()
      if (!active) throw new Error('连接已断开')
      if (pending) throw new Error('请求进行中')
      const id = prefix + '-' + (++counter)
      return new Promise((resolve,reject) => {
        const limit = req.timeout || timeout
        pending = {id,resolve,reject,events:req.sse ? [] : null,timer:setTimeout(() => {
          if (req.sse) transmit({type:'SF_CLOSE',data:{id}}, () => {})
          finish(new Error('HTTP response timeout'))
        },limit)}
        const frame = requestFrame(id,req,limit)
        frame.data.sse = !!req.sse
        transmit(frame, reason => {
          if (pending && pending.id === id) finish(new Error(reason))
        })
      })
    }
  }
}
