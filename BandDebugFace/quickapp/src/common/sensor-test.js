import { api, loadErrors } from './native.js'
import { journal } from './logger.js'
import { createGesture } from './gesture.js'

const sensor = api.sensor
const gesture = createGesture()
let running = false, selectedRate = 'game', runId = '', watchdog = null, summaryTimer = null, lastCallbackAt = 0, sampleCount = 0, latestSample = null, listener = null, subscriptionState = 'idle', subscriptionError = null
const specs = [
  {name:'Accelerometer', subscribe:'subscribeAccelerometer', unsubscribe:'unsubscribeAccelerometer', unit:'m/s²', supported:'官方文档列出手环 9 Pro'},
  {name:'Gyroscope', subscribe:'subscribeGyroscope', unsubscribe:'unsubscribeGyroscope', unit:'待接口确认', supported:'官方接口未列出'},
  {name:'Magnetometer', subscribe:'subscribeMagnetometer', unsubscribe:'unsubscribeMagnetometer', unit:'待接口确认', supported:'官方接口未列出'},
  {name:'Gravity', subscribe:'subscribeGravity', unsubscribe:'unsubscribeGravity', unit:'待接口确认', supported:'官方接口未列出'},
  {name:'Orientation', subscribe:'subscribeOrientation', unsubscribe:'unsubscribeOrientation', unit:'待接口确认', supported:'官方接口未列出'},
  {name:'Compass', subscribe:'subscribeCompass', unsubscribe:'unsubscribeCompass', unit:'radian', supported:'官方支持表标注手环 9 Pro 不支持'}
]
function log(level, message, data={}) { journal.add(level, message, Object.assign({sensor_run_id:runId}, data), {run_id:runId,script_id:'sensor'}) }
export function sensorInventory() {
  return specs.map(s=>({name:s.name,available:!!sensor&&typeof sensor[s.subscribe]==='function',unsubscribe:!!sensor&&typeof sensor[s.unsubscribe]==='function',unit:s.unit,supported:s.supported,loadError:loadErrors.sensor||null})).concat([{name:'BLE GATT client',available:!!api.bluetoothBLE&&typeof api.bluetoothBLE.createGattClientDevice==='function',supported:'官方文档标注手环 9 Pro 不支持；仅检查模块，不尝试连接',loadError:loadErrors.bluetoothBLE||null}])
}
export function getSensorState() { return {running,rate:selectedRate,gesture:gesture.state,calibrated:!!gesture.calibration,subscriptionState,subscriptionError,inventory:sensorInventory()} }
export function startSensorTest(onUpdate, options={}) {
  if(running) return getSensorState()
  if(!sensor||typeof sensor.subscribeAccelerometer!=='function') throw new Error(loadErrors.sensor||'@system.sensor.subscribeAccelerometer unavailable')
  selectedRate=options.interval||selectedRate; runId='sensor-'+Date.now().toString(36);sampleCount=0;latestSample=null;running=true;subscriptionState='waiting-callback';subscriptionError=null;listener=onUpdate;lastCallbackAt=Date.now();gesture.resetMetrics()
  gesture.options.leftWrist=!!options.leftWrist;gesture.options.reverseForward=!!options.reverseForward;gesture.options.reverseTurn=!!options.reverseTurn
  log('INFO','sensor.lifecycle.start',{at:Date.now(),interval:selectedRate,api:'subscribeAccelerometer',declared:true})
  try {
    sensor.subscribeAccelerometer({interval:selectedRate,callback(data){lastCallbackAt=Date.now();subscriptionState='receiving';const state=gesture.sample(data);sampleCount++;latestSample={timestamp:lastCallbackAt,raw:{x:data.x,y:data.y,z:data.z},pitch:state.pitch,roll:state.roll,direction:state.direction,throttle:state.throttle,steering:state.steering,valid:state.valid,frequency:state.frequency,callback_ms:state.callbackMs};if(gesture.badSamples>=3)stopSensorTest('sensor-invalid-data');if(listener)listener(getSensorState());},fail(msg,code){subscriptionState='error';subscriptionError={message:String(msg),code};gesture.stop('sensor callback failed');log('ERROR','sensor.subscribe.fail',{msg:String(msg),code});stopSensorTest('sensor-subscribe-fail');if(listener)listener(getSensorState())}})
  } catch(e) { running=false;gesture.stop('subscribe threw');log('ERROR','sensor.subscribe.throw',{error:String(e)});throw e }
  summaryTimer=setInterval(()=>{if(!running)return;log('INFO','sensor.sample.summary',{samples:sampleCount,frequency_hz:gesture.state.frequency,max_callback_ms:gesture.state.maxCallbackMs,latest:latestSample});sampleCount=0},1000)
  watchdog=setInterval(()=>{if(running&&Date.now()-lastCallbackAt>gesture.options.timeoutMs){log('ERROR','sensor.timeout',{gap_ms:Date.now()-lastCallbackAt,timeout_ms:gesture.options.timeoutMs});stopSensorTest('sensor-timeout')}},50)
  return getSensorState()
}
export function stopSensorTest(reason='user-stop') {
  if(!running)return
  running=false
  if(subscriptionState!=='error')subscriptionState='stopped'
  try { if(sensor&&typeof sensor.unsubscribeAccelerometer==='function') sensor.unsubscribeAccelerometer() } catch(e) { log('ERROR','sensor.unsubscribe.fail',{error:String(e)}) }
  gesture.stop(reason);log('INFO','sensor.stopped',{reason,samples:gesture.state.samples});if(summaryTimer)clearInterval(summaryTimer);if(watchdog)clearInterval(watchdog);summaryTimer=null;watchdog=null
  log('INFO','sensor.lifecycle.stop',{reason,at:Date.now()});listener&&listener(getSensorState());listener=null
}
export function calibrateSensor() {
  if(!running) throw new Error('请先开始采集')
  gesture.beginCalibration();const started=Date.now()
  return new Promise((resolve,reject)=>setTimeout(()=>{if(!running)return reject(new Error('采集已停止'));try{const value=gesture.finishCalibration();log('INFO','sensor.calibrated',{duration_ms:Date.now()-started,reference:value,samples:gesture.state.samples});resolve(value)}catch(e){reject(e)}},gesture.options.calibrationMs))
}
export function configureSensor(options={}) { Object.assign(gesture.options,options);if(options.interval)selectedRate=options.interval;return gesture.options }
export function resetSensorCalibration() { gesture.clearCalibration();log('INFO','sensor.calibration.reset',{}) }
