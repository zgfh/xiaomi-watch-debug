const DEG = 180 / Math.PI

export const DEFAULTS = {
  interval: 'game', uiHz: 10, commandHz: 20,
  enterDeg: 12, exitDeg: 8, maxDeg: 45, filter: 0.2,
  calibrationMs: 1000, timeoutMs: 300, leftWrist: false,
  reverseForward: false, reverseTurn: false, pitchAxis: 'x', rollAxis: 'y'
}

export function createGesture(config = {}) {
  const options = Object.assign({}, DEFAULTS, config)
  let gravity = null, calibration = null, direction = 'stop', lastAt = 0
  let calibrationSamples = null, badSamples = 0, intervals = []
  const state = { x: 0, y: 0, z: 0, pitch: 0, roll: 0, direction: 'stop', throttle: 0, steering: 0, valid: false, frequency: 0, callbackMs: 0, maxCallbackMs: 0, samples: 0, lastAt: 0, error: null }

  function clearCalibration() { calibration = null; direction = 'stop'; state.direction = 'stop'; state.throttle = 0; state.steering = 0; state.valid = false }
  function beginCalibration() { calibrationSamples = []; clearCalibration() }
  function finishCalibration() {
    if (calibrationSamples.length < 5) throw new Error('校准样本不足')
    const avg = calibrationSamples.reduce((a, v) => ({ x:a.x+v.x, y:a.y+v.y, z:a.z+v.z }), {x:0,y:0,z:0})
    calibration = {x:avg.x/calibrationSamples.length,y:avg.y/calibrationSamples.length,z:avg.z/calibrationSamples.length}
    calibrationSamples = null
    return calibration
  }
  function sample(input, now = Date.now()) {
    if (![input.x,input.y,input.z].every(Number.isFinite) || Math.max(Math.abs(input.x),Math.abs(input.y),Math.abs(input.z)) > 200) {
      badSamples++; state.valid=false; state.error='传感器数据异常'; state.direction='stop'; state.throttle=0; state.steering=0; direction='stop'; return state
    }
    badSamples=0; state.error=null
    const dt=lastAt ? now-lastAt : 0
    if (dt>0) { state.callbackMs=dt; state.maxCallbackMs=Math.max(state.maxCallbackMs,dt);intervals.push(dt);if(intervals.length>50)intervals.shift();state.frequency=1000/(intervals.reduce((a,b)=>a+b,0)/intervals.length) }
    lastAt=now; state.lastAt=now; state.samples++; state.x=input.x; state.y=input.y; state.z=input.z
    if (!gravity) gravity={x:input.x,y:input.y,z:input.z}
    else { const a=Math.min(1,Math.max(0,options.filter)); gravity={x:gravity.x*(1-a)+input.x*a,y:gravity.y*(1-a)+input.y*a,z:gravity.z*(1-a)+input.z*a} }
    const mag=Math.hypot(input.x,input.y,input.z), dynamic=mag<5||mag>15
    if (dynamic) { state.valid=false; state.error='快速运动干扰'; state.direction='stop';state.throttle=0;state.steering=0;direction='stop';return state }
    if (calibrationSamples) { calibrationSamples.push({x:gravity.x,y:gravity.y,z:gravity.z});state.valid=false;state.direction='stop';state.throttle=0;state.steering=0;return state }
    if (!calibration) { state.pitch=0;state.roll=0;state.valid=false;state.direction='stop';state.throttle=0;state.steering=0;return state }
    // Axis mapping is intentionally configurable after physical wrist orientation checks.
    const axes=['x','y','z'], pitchAxis=axes.includes(options.pitchAxis)?options.pitchAxis:'x', rollAxis=axes.includes(options.rollAxis)&&options.rollAxis!==pitchAxis?options.rollAxis:(axes.find(a=>a!==pitchAxis)||'y')
    const angle=(v,axis)=>Math.atan2(v[axis],Math.hypot(...axes.filter(a=>a!==axis).map(a=>v[a])))
    let pitch=(angle(gravity,pitchAxis)-angle(calibration,pitchAxis))*DEG
    let roll=(angle(gravity,rollAxis)-angle(calibration,rollAxis))*DEG
    if(options.leftWrist) roll=-roll
    if(options.reverseForward) pitch=-pitch
    if(options.reverseTurn) roll=-roll
    state.pitch=pitch;state.roll=roll;state.valid=true
    const axis=(v,prev)=>{ const abs=Math.abs(v); if (abs < (prev ? options.exitDeg : options.enterDeg)) return 0; return Math.sign(v)*Math.min(1,abs/options.maxDeg) }
    const f=axis(pitch,direction.includes('forward')||direction.includes('backward'))
    const t=axis(roll,direction.includes('left')||direction.includes('right'))
    const longitudinal=f===0?'':(f>0?'forward':'backward'), lateral=t===0?'':(t>0?'right':'left')
    direction=longitudinal&&lateral?longitudinal+'_'+lateral:longitudinal||lateral||'stop'
    state.direction=direction;state.throttle=Math.round(f*100);state.steering=Math.round(t*100)
    return state
  }
  function protocol(seq, timestamp=Date.now()) { const valid=!!(state.valid && !state.error && lastAt && timestamp-lastAt<=options.timeoutMs);return {type:'car_control',version:1,seq,timestamp,direction:valid?state.direction:'stop',throttle:valid?state.throttle:0,steering:valid?state.steering:0,pitch:state.pitch,roll:state.roll,valid} }
  function resetMetrics(){lastAt=0;intervals=[];badSamples=0;Object.assign(state,{frequency:0,callbackMs:0,maxCallbackMs:0,samples:0,error:null})}
  function stop(reason='stopped') { direction='stop';state.direction='stop';state.throttle=0;state.steering=0;state.valid=false;state.error=reason;return state }
  return { options, state, sample, beginCalibration, finishCalibration, clearCalibration, protocol, resetMetrics, stop, get calibration(){return calibration}, get badSamples(){return badSamples} }
}
