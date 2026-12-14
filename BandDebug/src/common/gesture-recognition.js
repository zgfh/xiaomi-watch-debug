const DEG=180/Math.PI

function angles(data) {
  return {
    pitch:Math.atan2(-data.x,Math.sqrt(data.y*data.y+data.z*data.z))*DEG,
    roll:Math.atan2(data.y,data.z)*DEG
  }
}

export function createDirectionRecognizer(options={}) {
  const enter=options.enterDeg||12,exit=options.exitDeg||8
  let filtered=null,neutral=null,startedAt=0,pitchSum=0,rollSum=0,neutralSamples=0
  let pitchSide=0,rollSide=0,direction='准备中'
  function reset(now=Date.now()) {filtered=null;neutral=null;startedAt=now;pitchSum=0;rollSum=0;neutralSamples=0;pitchSide=0;rollSide=0;direction='准备中'}
  function axis(value,previous) {if(previous!==0&&Math.abs(value)>=exit)return previous;if(Math.abs(value)<enter)return 0;return value>0?1:-1}
  function sample(data,now=Date.now()) {
    if(!data||![data.x,data.y,data.z].every(v=>typeof v==='number'&&isFinite(v)))return direction
    if(!filtered)filtered={x:data.x,y:data.y,z:data.z}
    else {const a=0.2;filtered={x:filtered.x*(1-a)+data.x*a,y:filtered.y*(1-a)+data.y*a,z:filtered.z*(1-a)+data.z*a}}
    const magnitude=Math.sqrt(filtered.x*filtered.x+filtered.y*filtered.y+filtered.z*filtered.z)
    if(magnitude<5||magnitude>15)return direction
    const value=angles(filtered)
    if(!neutral) {
      if(!startedAt)startedAt=now
      pitchSum+=value.pitch;rollSum+=value.roll;neutralSamples++
      if(now-startedAt>=800&&neutralSamples>=5){neutral={pitch:pitchSum/neutralSamples,roll:rollSum/neutralSamples};direction='停止'}
      return direction
    }
    const pitch=value.pitch-neutral.pitch,roll=value.roll-neutral.roll
    pitchSide=axis(pitch,pitchSide);rollSide=axis(roll,rollSide)
    const longitudinal=pitchSide>0?'前':pitchSide<0?'后':''
    const lateral=rollSide>0?'右':rollSide<0?'左':''
    direction=longitudinal&&lateral?longitudinal+lateral:longitudinal||lateral||'停止'
    return direction
  }
  return {sample,reset,get direction(){return direction}}
}
