export function uid() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) }
export function safe(value, limit = 1500) {
  const seen = []
  try {
    const text = JSON.stringify(value, (k, v) => {
      if (v instanceof Error) return { name: v.name, message: v.message, stack: v.stack }
      if (typeof v === 'undefined') return '[undefined]'
      if (typeof v === 'function') return '[function]'
      if (v && typeof v === 'object') { if (seen.indexOf(v) !== -1) return '[repeated]'; seen.push(v) }
      return v
    })
    if (!text) return null
    return text.length > limit ? { truncated: true, length: text.length, preview: text.slice(0, limit) } : JSON.parse(text)
  } catch (e) { return { serializationError: String(e) } }
}
export function invoke(module, method, args = {}, timeoutMs = 5000, observe = () => {}) {
  return new Promise((resolve, reject) => {
    if (!module || typeof module[method] !== 'function') { reject(new Error('UNSUPPORTED: ' + method)); return }
    let settled = false
    let timer
    function finish(ok, value) { if (settled) return; settled = true; clearTimeout(timer); ok ? resolve(value) : reject(value) }
    timer = setTimeout(() => { observe('TIMEOUT', {method}); finish(false, new Error('TIMEOUT: ' + method)) }, timeoutMs)
    try {
      const ret = module[method](Object.assign({}, args, {
        success(data) { observe(settled ? 'LATE_SUCCESS' : 'SUCCESS', data); finish(true, data) },
        fail(data, code) { const err = { method, data, code }; observe(settled ? 'LATE_FAIL' : 'FAIL', err); finish(false, err) },
        complete(data) { observe('COMPLETE', data) }
      }))
      observe('RETURN', ret)
    } catch (e) { observe('THROW', e); finish(false, e) }
  })
}
export function validateScript(s, max = 16000) {
  if (!s || typeof s.script_id !== 'string' || !s.script_id || typeof s.code !== 'string' || !s.code.trim() || s.code.length > max) throw new Error('Invalid script_id/code or size limit')
  return { script_id: s.script_id, name: String(s.name || s.script_id).slice(0, 100), code: s.code }
}
export function probeDynamic() {
  const result = {}
  try { result.Function = new Function('return 42')() === 42 } catch (e) { result.Function = false; result.functionError = String(e) }
  try { result.eval = eval('6 * 7') === 42 } catch (e) { result.eval = false; result.evalError = String(e) }
  return result
}
// 仅对可信开发者的脚本调用；不是沙箱。
export function compileScript(code) {
  const names = ['api','log','warn','error','console','call','sleep','test','setTimeout','clearTimeout','setInterval','clearInterval','loadErrors']
  try { return new Function(...names, '"use strict";\n' + code) }
  catch (e) {
    if (probeDynamic().Function) throw e
    return eval('(function(' + names.join(',') + '){"use strict";\n' + code + '\n})')
  }
}
