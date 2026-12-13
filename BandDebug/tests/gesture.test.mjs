import test from 'node:test'
import assert from 'node:assert/strict'
import { createGesture } from '../src/common/gesture.js'

test('calibration captures a quiet gravity reference and reports frequency', () => {
  const g=createGesture();g.beginCalibration()
  for(let i=0;i<51;i++)g.sample({x:0,y:0,z:9.8},1000+i*20)
  const ref=g.finishCalibration();assert.ok(Math.abs(ref.z-9.8)<0.05)
  g.sample({x:0,y:0,z:9.8},2020)
  assert.equal(g.state.direction,'stop');assert.equal(g.state.valid,true);assert.equal(g.state.frequency,50)
})

test('tilt maps proportionally, supports configurable axes and stops on timeout', () => {
  const g=createGesture({pitchAxis:'x',rollAxis:'y',filter:1})
  g.beginCalibration();for(let i=0;i<10;i++)g.sample({x:0,y:0,z:9.8},i*20);g.finishCalibration()
  const result=g.sample({x:5,y:0,z:8.5},220)
  assert.equal(result.direction,'forward');assert.ok(result.throttle>0&&result.throttle<100)
  const stale=g.protocol(1,521);assert.equal(stale.valid,false);assert.equal(stale.throttle,0)
})

test('abnormal data zeros controls and hysteresis preserves the neutral band', () => {
  const g=createGesture({filter:1})
  g.beginCalibration();for(let i=0;i<10;i++)g.sample({x:0,y:0,z:9.8},i*20);g.finishCalibration()
  g.sample({x:1,y:0,z:9.7},220);assert.equal(g.state.direction,'stop')
  const bad=g.sample({x:NaN,y:0,z:0},240);assert.equal(bad.throttle,0);assert.equal(bad.steering,0);assert.equal(bad.error,'传感器数据异常')
})
