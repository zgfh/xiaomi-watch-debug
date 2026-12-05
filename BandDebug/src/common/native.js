// 静态字面量 require 便于 toolkit 识别 feature；逐个捕获运行时失败。
export const loadErrors = {}
function load(name, fn) {
  try {
    const m = fn()

    if (!m) {
      loadErrors[name] = 'MODULE_RETURNED_EMPTY'
      return null
    }

    return m.default || m
  } catch (e) {
    loadErrors[name] = String(e)
    return null
  }
}
export const api = {
  fetch: load('fetch', () => require('@system.fetch')),
  interconnect: load('interconnect', () => require('@system.interconnect')),
  file: load('file', () => require('@system.file')),
  storage: load('storage', () => require('@system.storage')),
  device: load('device', () => require('@system.device')),
  battery: load('battery', () => require('@system.battery')),
  vibrator: load('vibrator', () => require('@system.vibrator')),
  sensor: load('sensor', () => require('@system.sensor')),
  brightness: load('brightness', () => require('@system.brightness')),
  alarm: load('alarm', () => require('@system.alarm')),
  serviceclient: load(
  'serviceclient',
  () => require('@system.serviceclient')
)
}
