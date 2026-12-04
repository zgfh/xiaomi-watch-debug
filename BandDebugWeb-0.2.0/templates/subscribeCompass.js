return test('subscribeCompass',function(){return new Promise(function(resolve,reject){
var m=api.sensor,n=0,done=false,t; if(!m||typeof m.subscribeCompass!=='function'||typeof m.unsubscribeCompass!=='function'){reject(Error('UNSUPPORTED'));return;}
function finish(err){if(done)return;done=true;clearTimeout(t);try{m.unsubscribeCompass();log('unsubscribe','unsubscribeCompass');}catch(e){error('unsubscribe failed',e);reject(e);return;} if(err)reject(err);else resolve(n?'PASS_CALLBACK':'NO_DATA');}
t=setTimeout(function(){finish();},5000);
try{var ret=m.subscribeCompass(Object.assign({"interval": "normal"},{callback:function(d){if(done)return;log('sensor.sample',d);if(++n>=3)finish();},fail:function(d,c){error('sensor.fail',{data:d,code:c});finish(Error('sensor fail '+c));}}));log('sensor.return',ret);}catch(e){finish(e);}
});});
