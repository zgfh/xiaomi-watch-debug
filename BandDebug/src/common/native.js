// 静态 import 对照测试
import nativeServiceclient from '@system.serviceclient'
import nativeAlarm from '@system.alarm'
import nativeBattery from '@system.battery'

// 记录原生模块加载异常
export const loadErrors = {}

// 统一模块加载及错误处理
function load(name, fn) {
  try {
    const m = fn()

    if (m === null || m === undefined) {
      loadErrors[name] = 'MODULE_RETURNED_EMPTY'
      return null
    }

    return m.default || m
  } catch (e) {
    loadErrors[name] = String(e)
    return null
  }
}

// 原生 API 注册
export const api = {
  fetch: load(
    'fetch',
    () => require('@system.fetch')
  ),

  interconnect: load(
    'interconnect',
    () => require('@system.interconnect')
  ),

  file: load(
    'file',
    () => require('@system.file')
  ),

  storage: load(
    'storage',
    () => require('@system.storage')
  ),

  device: load(
    'device',
    () => require('@system.device')
  ),

  battery: load(
    'battery',
    () => require('@system.battery')
  ),

  vibrator: load(
    'vibrator',
    () => require('@system.vibrator')
  ),

  sensor: load(
    'sensor',
    () => require('@system.sensor')
  ),

  bluetoothBLE: load('bluetoothBLE', () => require('@system.bluetooth.ble')),

  brightness: load(
    'brightness',
    () => require('@system.brightness')
  ),

  alarm: load(
    'alarm',
    () => require('@system.alarm')
  ),

  serviceclient: load(
    'serviceclient',
    () => require('@system.serviceclient')
  ),

  schedule: load('schedule', () => require('@system.schedule')),
  event: load('event', () => require('@system.event')),
  audio: load('audio', () => require('@system.audio')),
  request: load('request', () => require('@system.request')),
  geolocation: load('geolocation', () => require('@system.geolocation')),

  // 静态 import 对照组
  staticServiceclient: load(
    'staticServiceclient',
    () => nativeServiceclient
  ),

  staticAlarm: load(
    'staticAlarm',
    () => nativeAlarm
  ),

  staticBattery: load(
    'staticBattery',
    () => nativeBattery
  )
}
