import { probeDynamic, safe } from './core.js'
import { run } from './runtime.js'
const methods={device:['getInfo'],battery:['getStatus'],brightness:['getValue','getMode'],vibrator:['vibrate','start','stop','getSystemDefaultMode'],sensor:['subscribeAccelerometer','unsubscribeAccelerometer','subscribePressure','unsubscribePressure','subscribeCompass','unsubscribeCompass'],file:['readText','writeText','get','delete'],storage:['get','set','delete'],alarm:['getProvider','setAlarm'],interconnect:['instance'],serviceclient: ['connect']}
async function inventory(c){c.log('dynamic',probeDynamic());for(const name of Object.keys(methods)){const m=c.api[name];const available={};methods[name].forEach(k=>available[k]=!!m&&typeof m[k]==='function');c.log('module.'+name,{loaded:!!m,error:c.loadErrors[name],methods:available})}return 'PASS'}
function inspectInterface(module){
  const methods=[],properties=[],seen=Object.create(null)
  let current=module==null?null:Object(module),depth=0
  try{
    while(current&&current!==Object.prototype&&depth<5){
      for(const name of Object.getOwnPropertyNames(current)){
        if(name==='constructor'||seen[name])continue
        seen[name]=true
        const descriptor=Object.getOwnPropertyDescriptor(current,name)
        if(!descriptor)continue
        if(descriptor.get||descriptor.set)properties.push(name+':accessor')
        else if(typeof descriptor.value==='function')methods.push(name)
        else properties.push(name+':'+typeof descriptor.value)
      }
      current=Object.getPrototypeOf(current);depth++
    }
    methods.sort();properties.sort()
    return {methods:methods.slice(0,40),properties:properties.slice(0,40),truncated:methods.length>40||properties.length>40}
  }catch(e){return {methods:methods.slice(0,40),properties:properties.slice(0,40),inspectionError:String(e)}}
}
async function backgroundInterfaces(c){
  const names=['schedule','event','audio','request','geolocation','alarm','serviceclient']
  let loaded=0
  for(const name of names){
    const module=c.api[name],isLoaded=module!==null&&module!==undefined
    if(isLoaded)loaded++
    const detail={module:name,loaded:isLoaded,loadError:c.loadErrors[name]||null,...inspectInterface(module)}
    c.log('background.interface',detail)
    await c.test('background.'+name,()=>isLoaded?'LOADED':'UNAVAILABLE')
  }
  return loaded+'/'+names.length+' 模块已加载，详情见日志'
}
async function basics(c){for(const pair of [['device','getInfo'],['battery','getStatus'],['brightness','getValue'],['brightness','getMode']])await c.test(pair.join('.'),async()=>{await c.call(pair[0],pair[1]);return 'PASS_CALLBACK'});await c.test('alarm.provider',()=>c.sync('alarm','getProvider'));await c.test('vibrator.default',()=>c.sync('vibrator','getSystemDefaultMode'));return 'COMPLETE'}
async function files(c){const value='banddebug-'+Date.now(),key='banddebug-probe',uri='internal://files/banddebug-probe.txt';await c.test('storage roundtrip',async()=>{try{await c.call('storage','set',{key,value});const r=await c.call('storage','get',{key});if(r!==value)throw new Error('mismatch');return 'PASS'}finally{await c.call('storage','delete',{key})}});await c.test('file roundtrip',async()=>{try{await c.call('file','writeText',{uri,text:value,append:false});const r=await c.call('file','readText',{uri});if(!r||r.text!==value)throw new Error('mismatch');return 'PASS'}finally{await c.call('file','delete',{uri})}});return 'COMPLETE'}
function sensor(c,name,unsubscribe,args){return new Promise((resolve,reject)=>{const m=c.api.sensor;if(!m||typeof m[name]!=='function'||typeof m[unsubscribe]!=='function'){reject(new Error('UNSUPPORTED '+name));return}let count=0,done=false,timer;function cleanup(){if(done)return;done=true;c.cancel(timer);try{c.sync('sensor',unsubscribe)}catch(e){c.error('unsubscribe failed',e)}}c.cleanups.push(cleanup);function finish(err){if(done)return;cleanup();err?reject(err):resolve(count?'PASS_CALLBACK':'NO_DATA')}timer=c.schedule(()=>finish(null),5000,false);try{c.log('sensor.subscribe',{name,args});const r=m[name](Object.assign({},args,{callback(data){if(done)return;count++;c.log('sensor.sample',{name,count,data});if(count>=3)finish(null)},fail(data,code){c.error('sensor.fail',{name,data,code});finish(new Error('sensor fail '+code))}}));c.log('sensor.return',r)}catch(e){finish(e)}})}
async function sensors(c){await c.test('accelerometer',()=>sensor(c,'subscribeAccelerometer','unsubscribeAccelerometer',{interval:'normal'}));await c.test('barometer hPa',()=>sensor(c,'subscribePressure','unsubscribePressure',{}));return 'COMPLETE'}
async function vibration(c,mode){c.motor();c.sync('vibrator','vibrate',{mode});c.log('physical confirmation required',{mode});return 'MANUAL'}
async function timing(c,seconds,motor){const start=Date.now(),target=start+seconds*1000;c.log('timer.armed',{start,target,seconds,motor});await c.sleep(seconds*1000);const actual=Date.now();c.log('timer.callback',{target,actual,delayMs:actual-target});if(motor)await vibration(c,'long');return 'CALLBACK_OBSERVED'}
async function sleepSuite(c){c.log('sleep instructions','手动息屏，等待约3分钟；回调时间用于区分延迟，不证明深度睡眠。');await Promise.all([10,30,60,180].map(s=>timing(c,s,s===60)));return 'COMPLETE'}
async function repeat(c){return new Promise(resolve=>{let count=0;let started=Date.now();const id=c.schedule(()=>{count++;c.log('interval.tick',{count,actual:Date.now(),expected:started+count*2000});if(count===3){c.cancel(id);resolve('PASS_CALLBACK')}},2000,true)})}
async function cancelTimer(c){let fired=false;const id=c.schedule(()=>{fired=true;c.error('cancelled timer fired',{})},2000,false);c.cancel(id);await c.sleep(3000);return fired?'FAIL':'PASS'}
async function alarm(c){const d=new Date(Date.now()+180000);await c.call('alarm','setAlarm',{hour:d.getHours(),minute:d.getMinutes(),message:'BandDebug',vibrate:true},90000);c.log('alarm request accepted','请手动确认是否响铃/震动；测试后在系统闹钟中清理。');return 'MANUAL'}
async function connection(c){if(!c.api.interconnect)throw new Error('UNSUPPORTED interconnect');await c.call(c.api.interconnect.instance(),'getReadyState');return 'PASS_CALLBACK'}
export const tests=[
 {id:'inventory',name:'模块与动态执行',fn:inventory}, {id:'background',name:'后台接口检测',fn:backgroundInterfaces}, {id:'basic',name:'设备 / 电量 / 亮度',fn:basics}, {id:'files',name:'文件 / 存储',fn:files}, {id:'sensor',name:'加速度 / 大气压',fn:sensors}, {id:'ble',name:'蓝牙连接状态',fn:connection},
 {id:'short',name:'短震动',fn:c=>vibration(c,'short')}, {id:'long',name:'长震动',fn:c=>vibration(c,'long')}, {id:'timer',name:'亮屏 10 秒定时',fn:c=>timing(c,10,true)}, {id:'repeat',name:'重复定时 3 次',fn:repeat}, {id:'cancel',name:'取消定时',fn:cancelTimer}, {id:'sleep',name:'息屏 10/30/60/180 秒',fn:sleepSuite}, {id:'alarm',name:'系统闹钟（需确认）',fn:alarm}
]
export function runTest(id){const t=tests.find(x=>x.id===id);if(!t)throw new Error('unknown test');return run('builtin.'+id,t.fn)}
export function runSafe(){return run('builtin.safe',async c=>{for(const id of ['inventory','background','basic','files','sensor','ble','repeat','cancel']){await c.test(id,()=>tests.find(t=>t.id===id).fn(c))}return 'COMPLETE'})}
