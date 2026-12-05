// Only report scalar diagnostic fields, never request headers or response payloads.
export function reason(e) {
  if (e == null) return '未提供原因'
  const text = typeof e === 'string' ? e : e.message || e.errMsg || e.error || (typeof e.data === 'string' && e.data)
  const core = typeof text === 'string' && text ? text : '未提供原因'
  return ((e.code != null ? '代码 '+e.code+' ' : '')+core)
    .replace(/Bearer\s+[^\s"]+|bd1_[A-Za-z0-9_-]+/gi,'[凭据]').slice(0,180)
}

export async function stage(name, fn) {
  try { return await fn() }
  catch (e) { throw new Error(name+' · '+reason(e)) }
}
