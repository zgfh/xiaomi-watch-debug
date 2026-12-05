const id = 'web-' + Date.now().toString(36)
const url = 'https://xiaomi-watch.t.daozzg.com/api/debug/ping'
if (!api.fetch || typeof api.fetch.fetch !== 'function') { log('FETCH_UNAVAILABLE', {id}); return }
return call('fetch','fetch',{url,method:'GET',header:{'X-Test-ID':id,'X-Debug-Test':'native'},responseType:'text'},8000)
