log('suite.start','read-only baseline');
var methods = {"device": ["getInfo"], "battery": ["getStatus"], "brightness": ["getValue", "getMode"], "vibrator": ["vibrate", "start", "stop", "getSystemDefaultMode"], "sensor": ["subscribeAccelerometer", "unsubscribeAccelerometer", "subscribePressure", "unsubscribePressure", "subscribeCompass", "unsubscribeCompass"], "file": ["readText", "writeText", "get", "delete"], "storage": ["get", "set", "delete"], "alarm": ["getProvider", "setAlarm"], "interconnect": ["instance"]};
Object.keys(methods).forEach(function(m){ var available={}; methods[m].forEach(function(k){available[k]=!!api[m] && typeof api[m][k] === "function";}); log("module."+m,{loaded:!!api[m],methods:available}); });
return (async function(){
for(var pair of [['device','getInfo'],['battery','getStatus'],['brightness','getValue'],['brightness','getMode']]){
 await test(pair.join('.'),async function(){var r=await call(pair[0],pair[1]);log('sample',r);return 'PASS_CALLBACK';});
}
await test('ble',function(){if(!api.interconnect)throw Error('UNSUPPORTED');return call(api.interconnect.instance(),'getReadyState');});
await test('timer cancellation',async function(){var fired=false;var t=setTimeout(function(){fired=true;},1000);clearTimeout(t);await sleep(1500);return fired?'FAIL':'PASS';});
log('suite.end','inspect individual results');})();
