import sensor from '@system.sensor'

const definitions = {
  accelerometer: {subscribe:'subscribeAccelerometer',unsubscribe:'unsubscribeAccelerometer'},
  gyroscope: {subscribe:'subscribeGyroscope',unsubscribe:'unsubscribeGyroscope'}
}

let generation=0
let owner=null
let active=false
let subscribed=false
let currentDefinition=null
let uiTimer=null

export function hasSensorInterface(type) {
  const definition=definitions[type]
  return !!(definition && sensor && typeof sensor[definition.subscribe]==='function' && typeof sensor[definition.unsubscribe]==='function')
}

export function startSensorSession(type, interval, onData, onError) {
  if (!stopSensorSession()) throw new Error('旧传感器订阅未能释放')
  const definition=definitions[type]
  if (!definition || !hasSensorInterface(type)) return {supported:false,running:false}
  stopSensorUiTimer()
  const token=++generation
  owner=type
  currentDefinition=definition
  active=true
  subscribed=true
  try {
    sensor[definition.subscribe]({interval:interval||'game',callback(data){
      if (!active || token!==generation || owner!==type) return
      if (onData) onData(data,Date.now())
    },fail(message,code){
      if (token!==generation || owner!==type) return
      active=false
      generation++
      const released=stopSensorSession()
      if (onError) onError({message:String(message),code,released})
    }})
    return {supported:true,running:true}
  } catch (error) {
    active=false
    generation++
    try {
      sensor[definition.unsubscribe]()
      subscribed=false
      owner=null
      currentDefinition=null
    } catch (releaseError) {
      if (onError) onError({message:String(error),code:null,unsubscribeError:String(releaseError),released:false})
      throw new Error(String(error)+'; unsubscribe='+String(releaseError))
    }
    throw error
  }
}

export function stopSensorSession() {
  generation++
  active=false
  stopSensorUiTimer()
  if (!subscribed) {
    owner=null
    currentDefinition=null
    return true
  }
  try {
    if (!sensor || !currentDefinition || typeof sensor[currentDefinition.unsubscribe]!=='function') throw new Error('unsubscribe 接口不可用')
    sensor[currentDefinition.unsubscribe]()
    subscribed=false
    owner=null
    currentDefinition=null
    return true
  } catch (error) {
    return false
  }
}

export function startSensorUiTimer(callback, interval=100) {
  stopSensorUiTimer()
  uiTimer=setInterval(()=>{if(active && owner && callback) callback()},interval)
  return uiTimer
}

export function stopSensorUiTimer() {
  if (uiTimer!==null) clearInterval(uiTimer)
  uiTimer=null
}

export function getSensorSession() {
  return {owner,active,subscribed}
}
