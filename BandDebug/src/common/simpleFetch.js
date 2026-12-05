/*!
MIT License

Copyright (c) 2026 B4QAQ@MCNS

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// Adapted from ResonaUI simpleFetch.js and interconnect.js at 7c050516.
function _buildHeaders(header, body) {
  const h = Object.assign({}, header || {})
  if (body !== null && body !== undefined) {
    const hasCT = Object.keys(h).some(k => k.toLowerCase() === 'content-type')
    if (!hasCT) {
      const first = String(body).replace(/^\s+/, '').charAt(0)
      h['Content-Type'] = (first === '{' || first === '[')
        ? 'application/json;charset=UTF-8'
        : 'application/x-www-form-urlencoded'
    }
  }
  return h
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
let base64Table = null

/**
 * 查表解码 base64，直接产出 Uint8Array（不经过二进制字符串，避免高字节被编码污染）
 */
function decodeBase64(base64) {
  if (!base64Table) {
    const table = new Int16Array(256)
    table.fill(-1)
    for (let i = 0; i < BASE64_CHARS.length; i++) table[BASE64_CHARS.charCodeAt(i)] = i
    base64Table = table
  }
  const input = base64
  const len = input.length
  if (len === 0) return new Uint8Array(0)
  const padding = input[len - 1] === '=' ? (input[len - 2] === '=' ? 2 : 1) : 0
  const output = new Uint8Array((len >> 2) * 3 - padding)
  let out = 0
  for (let i = 0; i < len; i += 4) {
    const c1 = base64Table[input.charCodeAt(i)]
    const c2 = base64Table[input.charCodeAt(i + 1)]
    const c3 = input.charCodeAt(i + 2) === 61 ? 0 : base64Table[input.charCodeAt(i + 2)]
    const c4 = input.charCodeAt(i + 3) === 61 ? 0 : base64Table[input.charCodeAt(i + 3)]
    const v = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4
    output[out++] = (v >> 16) & 0xff
    if (out < output.length) output[out++] = (v >> 8) & 0xff
    if (out < output.length) output[out++] = v & 0xff
  }
  return output
}

// Decode after assembling all parts: UTF-8 characters may cross a BLE boundary.
function decodeText(encoded) {
  if (encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error('Invalid Base64')
  const bytes = decodeBase64(encoded)
  const escaped = []
  for (let i = 0; i < bytes.length; i++) escaped.push('%' + ('0' + bytes[i].toString(16)).slice(-2))
  return decodeURIComponent(escaped.join(''))
}

export function requestFrame(id, request, timeout) {
  const body = request.body == null ? null : request.body
  return {type:'SF_REQUEST', data:{
    id, url:request.url, method:request.method, headers:_buildHeaders(request.headers,body), body, sse:false, timeout
  }}
}

export function receiveResponse(pending, message) {
  const {id, statusCode, headers, body, chunk, totalChunks} = message.data
  if (message.status !== 'OK') throw new Error('SimpleFetch 响应 · '+(statusCode?'HTTP '+statusCode+' · ':'')+String(message.status).slice(0,100))
  if (!totalChunks) return {id, status:statusCode, headers, body}
  if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 256 ||
      !Number.isInteger(chunk) || chunk < 1 || chunk > totalChunks || typeof body !== 'string') {
    throw new Error('Invalid SimpleFetch chunk')
  }
  if (!pending.parts) {
    pending.parts = new Map()
    pending.total = totalChunks
    pending.size = 0
  }
  if (pending.total !== totalChunks) throw new Error('Inconsistent chunk count')
  if (pending.parts.has(chunk) && pending.parts.get(chunk) !== body) throw new Error('Inconsistent duplicate chunk')
  if (!pending.parts.has(chunk)) pending.size += body.length
  if (pending.size > 256 * 1024) throw new Error('Response too large')
  pending.parts.set(chunk, body)
  if (chunk === 1) {
    pending.status = statusCode
    pending.headers = headers
  }
  if (pending.parts.size !== totalChunks) return
  const parts = []
  for (let i = 1; i <= totalChunks; i++) parts.push(pending.parts.get(i))
  return {id, status:pending.status, headers:pending.headers, body:decodeText(parts.join(''))}
}
