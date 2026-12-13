-- BandDebug Face: target Band 9 Pro, 336x480. No always-on or remote auto-execution.
local lvgl = require('lvgl')
local cfg = require('config')
local J = require('journal')
local root,ui,buttons
local alive,screen,pageVisible=true,true,true
local function visible() return alive and screen and pageVisible end
local function module(name) local ok,v=pcall(require,name);if ok then return v end;return nil end
local dataman,vibrator,topic=module('dataman'),module('vibrator'),module('topic')
local shared=J.write(cfg.shared_dir..'bd-lua-probe.txt','BandDebug Face\n') == true
local dir=shared and cfg.shared_dir or (SCRIPT_PATH or '')
local journal=J.open(dir,cfg)
local status=shared and 'Shared path writable' or 'LOCAL ONLY: check path'
local p,logIndex,selected=1,0,1
local script,ctx,lastMotor=nil,nil,nil
local timers,subs,topics={},{},{}
local function log(level,msg,data,c)
  c=c or ctx
  local ok=journal:add(level,msg,data,c and c.script_id,c and c.run_id)
  print('[BD]',level,msg,J.json(data)); if not ok or journal.error then status=journal.error or 'Log full' end
end
local function newRun(id)
  ctx={script_id=id,run_id=journal.run_id..'-'..tostring(journal.seq+1)}
  log('INFO','run.start',{id=id,visible=visible()})
  return ctx
end
local function call(name,fn,...)
  if type(fn)~='function' then log('WARN','UNSUPPORTED',{api=name});return false end
  local a=table.pack(pcall(fn,...));local out={n=a.n-1};for i=2,a.n do out[tostring(i-1)]=a[i]==nil and '[nil]' or a[i] end
  log(a[1] and 'INFO' or 'ERROR',a[1] and 'CALL_RETURN' or 'THROW',{api=name,values=out})
  return table.unpack(a,1,a.n)
end
local render
local function arm(id,seconds,cb,count)
  if not alive or type(seconds)~='number' or seconds<1 or seconds>3600 or (count and (count<1 or count>10)) then return nil end
  if timers[id] then log('WARN','timer.duplicate',{id=id});return nil end
  local c=ctx;local expected=os.time()+seconds;local left=count or 1;local token={};timers[id]=token
  local ok,h=pcall(lvgl.Timer,{period=math.floor(seconds*1000),repeat_count=left,cb=function()
    if not alive or timers[id]~=token then return end
    local actual=os.time();left=left-1;if left==0 then timers[id]=nil end
    log('INFO','timer.callback',{id=id,expected=expected,actual=actual,delay_s=actual-expected,screen=screen,page_visible=pageVisible},c)
    expected=expected+seconds
    if cb then local good,e=pcall(cb);if not good then log('ERROR','timer.callback.throw',tostring(e),c) end end
    if visible() and render then render() end
  end})
  if not ok or not h then timers[id]=nil;log('ERROR','timer.create',tostring(h),c);return nil end
  token.handle=h;log('INFO','timer.armed',{id=id,seconds=seconds,expected=expected},c);return h
end
local function stop()
  local old=timers;timers={};for id,t in pairs(old) do call('timer.delete.'..id,function() t.handle:delete() end) end
  for _,s in pairs(subs) do s.active=false;if s.token~=nil and dataman then call('dataman.pause',dataman.pause,s.token) end end
  for id,t in pairs(topics) do call('topic.unsubscribe.'..id,function() t:unsubscribe() end) end;topics={}
  log('INFO','run.stop',{});ctx=nil
end
local function start(id) stop();return newRun(id) end
local function motor(name)
  local kind=vibrator and vibrator.type and vibrator.type[name]
  if kind==nil then log('WARN','vibration.unsupported',{name=name});return end
  local c=ctx;lastMotor={name=name,ctx=c,at=os.time()}
  log('INFO','vibration.request',{name=name,value=kind,repeat_mode=false,screen=screen},c)
  call('vibrator.start',vibrator.start,kind,false)
  log('INFO','vibration.physical_pending',{name=name},c)
end
local keys={'healthHeartRate','healthPressureIndex','healthOxygenSpO2','healthStepCount','healthCalorie','healthSleepDuration','systemStatusBattery','systemStatusCharge','systemStatusBluetooth','timeMinute','weatherCurrentTemperature'}
local function subscribe(key,limit)
  if not dataman or not dataman.subscribe then log('WARN','dataman.unavailable',key);return end
  local s=subs[key];local c=ctx
  if s then
    if s.token==nil or not dataman.resume then log('WARN','dataman.cannot_resume',key);return end
    s.active,s.count,s.limit,s.ctx=true,0,limit,c;call('dataman.resume',dataman.resume,s.token);return
  end
  s={active=true,count=0,limit=limit,ctx=c};subs[key]=s
  local ok,token=call('dataman.subscribe.'..key,dataman.subscribe,key,root,function(_,raw)
    if not alive or not s.active then return end
    s.count=s.count+1
    local decoded=type(raw)=='number' and raw~=2147483647 and raw/256 or nil
    log('INFO','dataman.data',{key=key,raw=raw,raw_type=type(raw),q24_8_candidate=decoded,invalid=raw==2147483647,screen=screen},s.ctx)
    if s.count>=s.limit then s.active=false;if s.token~=nil and dataman.pause then call('dataman.pause',dataman.pause,s.token) end end
    if visible() and render then render() end
  end)
  if not ok or token==false then subs[key]=nil;return end
  s.token=token;if not s.active and token~=nil and dataman.pause then call('dataman.pause',dataman.pause,token) end
end
local function subtopic(name)
  if not topic or not topic.subscribe then log('WARN','topic.unavailable',name);return end
  local c=ctx;local n=0;local ok,h=call('topic.subscribe',topic.subscribe,name,function(data)
    if not alive or c~=ctx or n>=5 then return end;n=n+1;log('INFO','topic.data',{name=name,data=data,screen=screen},c)
  end);if ok and h then topics[name]=h end
end
local function modules()
  for _,name in ipairs({'lvgl','dataman','vibrator','topic','sensor','accelerometer','motion','imu','gravity','activity','navigator','screen','miwear','animengine','io','os'}) do
    local m=module(name);local names={};if type(m)=='table' then for k,v in pairs(m) do names[tostring(k)]=type(v) end end
    log(m and 'INFO' or 'WARN','module.probe',{name=name,loaded=m~=nil,members=names})
  end
  local ok,fn=pcall(load,'return 42','probe','t',{});local result=ok and type(fn)=='function' and fn()==42
  log('INFO','dynamic.probe',{supported=result,lua=_VERSION,shared=shared,dir=dir})
end
local sensorKeys={'accelerometer','sensorAccelerometer','gravity','gravityVector','orientation','gyroscope','magnetometer'}
local sensorKeyIndex=1
local function probeSensorModules()
  start('sensor.module.probe')
  for _,name in ipairs({'sensor','accelerometer','motion','imu','gravity','dataman'}) do
    local m=module(name);local members={}
    if type(m)=='table' then for k,v in pairs(m) do members[tostring(k)]=type(v) end end
    log(m and 'INFO' or 'WARN','sensor.lua.module',{name=name,loaded=m~=nil,members=members,called=false})
  end
  status='Module/API inventory logged; no unknown function invoked'
end
local function loadScript()
  if not shared then status='Shared directory unavailable';return end
  local raw,e=J.read(dir..'bd-lua-script.txt',cfg.max_script+512)
  if not raw then script=nil;status='Read failed: '..tostring(e);return end
  local id,code=raw:match('^BDSCRIPT1 ([%w_%-]+)\n(.*)\nEND BDSCRIPT1\n$')
  if not id or #id>100 or #code>cfg.max_script then script=nil;status='Bad script envelope';return end
  script={id=id,code=code};status='Loaded '..id;log('INFO','script.loaded',{id=id,bytes=#code})
end
local function execute()
  if not script then status='Load script first';return end
  local c=start(script.id)
  -- Trusted developer code only; restricted convenience environment is NOT a sandbox.
  local env={assert=assert,error=error,ipairs=ipairs,pairs=pairs,next=next,pcall=pcall,select=select,tonumber=tonumber,tostring=tostring,type=type,math=math,string=string,table=table,os={time=os.time,date=os.date},api={vibrator=vibrator,dataman=dataman,topic=topic},root=root}
  env.log=function(msg,data) log('INFO',msg,data,c) end;env.print=function(...) local a=table.pack(...);log('INFO','print',a,c) end
  env.call=call;env.timer=arm;env.subscribe=subscribe;env.motor=motor;env.subscribeTopic=subtopic
  if type(load)~='function' then log('ERROR','load.unavailable',{});return end
  local ok,fn,e=pcall(load,script.code,'@'..script.id,'t',env)
  if not ok or not fn then log('ERROR','script.compile',tostring(e or fn));status='Compile failed';return end
  local ran,result=pcall(fn);log(ran and 'INFO' or 'ERROR',ran and 'script.return' or 'script.throw',result,c);status=ran and 'Script returned' or 'Script failed'
end
local function applyAck() if shared then local ok,n=journal:ack();if ok then status='ACK cleared '..n end end end
local names={'WATCH_FACE','TARGET_DONE','SYSTEM_EVENT','CLOCK_ALARM','HEALTH_ALERT','CROWN','KEY_BOARD','SYSTEM_OPRATION'}
local pages={'Remote Lua','Vibration','Timers / Sleep','Data / Topics','Environment','Logs','Sensor Probe'}
local function action(fn) return function() if not alive then return end;local ok,e=pcall(fn);if not ok then status='ERROR '..tostring(e);log('ERROR','ui.throw',tostring(e)) end;if visible() then render() end end end
local function label(x,y,w,h,text,size,col) return lvgl.Label(root,{x=x,y=y,w=w,h=h,text=text,font_size=size,text_color=col or '#E6F1F5',bg_opa=0,text_align=lvgl.ALIGN.CENTER}) end
local function button(i,y)
  local obj=lvgl.Object(root,{x=16,y=y,w=304,h=44,bg_color='#243945',bg_opa=255,border_width=0,pad_all=0,radius=8})
  obj:clear_flag(lvgl.FLAG.SCROLLABLE);obj:add_flag(lvgl.FLAG.CLICKABLE);obj:add_flag(lvgl.FLAG.EVENT_BUBBLE)
  local l=lvgl.Label(obj,{x=4,y=8,w=296,h=30,text='',font_size=20,text_color='#FFFFFF',bg_opa=0,text_align=lvgl.ALIGN.CENTER})
  local b={obj=obj,label=l};obj:onevent(lvgl.EVENT.CLICKED,function() if b.fn then action(b.fn)() end end);return b
end
local function nav(x,text,fn)
  local o=lvgl.Object(root,{x=x,y=70,w=78,h=40,bg_color='#243945',bg_opa=255,border_width=0,pad_all=0});o:add_flag(lvgl.FLAG.CLICKABLE);o:add_flag(lvgl.FLAG.EVENT_BUBBLE)
  lvgl.Label(o,{x=0,y=8,w=78,h=26,text=text,font_size=20,text_color='#FFFFFF',text_align=lvgl.ALIGN.CENTER,bg_opa=0});o:onevent(lvgl.EVENT.CLICKED,action(fn))
end
local function display(i,text,fn) local b=buttons[i];if text then b.obj:clear_flag(lvgl.FLAG.HIDDEN);b.label:set{text=text};b.fn=fn else b.obj:add_flag(lvgl.FLAG.HIDDEN);b.fn=nil end end
render=function()
  if not visible() or not ui then return end
  ui.title:set{text=pages[p]..' '..p..'/7'};ui.status:set{text=status:sub(1,90)};ui.detail:set{text=''}
  for i=1,5 do display(i) end
  if p==1 then
    display(1,'Load server script',loadScript);display(2,'Execute loaded script',execute);display(3,'Stop / cleanup',stop);display(4,'Apply upload ACK',applyAck)
    ui.detail:set{text=script and ('ID: '..script.id..' / '..#script.code..' B') or 'Download via BandDebug app first'}
  elseif p==2 then
    display(1,'Type: '..names[selected],function() selected=selected%#names+1 end)
    display(2,'Test selected',function() start('vibration');motor(names[selected]) end)
    display(3,'Batch (4 types)',function() start('vibration.batch');for i=1,4 do local name=names[i];arm('vib.'..i,i*5,function() motor(name) end) end end)
    display(4,'Motor YES (last)',function() if lastMotor then log('INFO','motor.confirm',{name=lastMotor.name,at=lastMotor.at,confirmed=true},lastMotor.ctx) end end)
    display(5,'Motor NO (last)',function() if lastMotor then log('INFO','motor.confirm',{name=lastMotor.name,at=lastMotor.at,confirmed=false},lastMotor.ctx) end end)
    ui.detail:set{text=lastMotor and ('Last: '..lastMotor.name) or 'Batch: 5/10/15/20s; note which vibrates'}
  elseif p==3 then
    display(1,'Foreground 5 / 10s',function() start('timer.foreground');arm('5s',5);arm('10s',10) end)
    display(2,'Sleep 10/30/60/180s',function() start('timer.sleep');for _,s in ipairs({10,30,60,180}) do arm('sleep.'..s,s,s==30 and function() motor('WATCH_FACE') end or nil) end;subscribe('timeMinute',5);status='Let screen sleep naturally' end)
    display(3,'Repeat 3 x 2s',function() start('timer.repeat');arm('repeat',2,nil,3) end)
    display(4,'Cancel test',function() start('timer.cancel');arm('must_not_fire',15);arm('cancel',3,function() local t=timers.must_not_fire;timers.must_not_fire=nil;if t then call('timer.cancel',function() t.handle:delete() end) end end) end)
    display(5,'Stop all',stop);ui.detail:set{text='No polling, no forced wakeup'}
  elseif p==4 then
    display(1,'Health data',function() start('data.health');for i=1,6 do subscribe(keys[i],2) end;arm('cleanup',30,stop) end)
    display(2,'System data',function() start('data.system');for i=7,#keys do subscribe(keys[i],2) end;arm('cleanup',30,stop) end)
    display(3,'Screen / timer topics',function() start('topics');subtopic('screen_status');subtopic('event_basic_timer');arm('cleanup',180,stop) end)
    display(4,'Stop subscriptions',stop);ui.detail:set{text='Raw and candidate decoded values in logs'}
  elseif p==5 then
    display(1,'Probe modules',function() start('runtime');modules() end)
    display(2,'Shared path probe',function() local ok,e=J.write(cfg.shared_dir..'bd-lua-probe.txt','BandDebug Face\n');log(ok and 'INFO' or 'ERROR','shared.probe',{ok=ok==true,error=e,path=cfg.shared_dir});status=ok and 'Writable; reload face if local' or 'Shared write failed' end)
    display(3,'File roundtrip',function() start('file');local path=dir..'bd-lua-test.txt';local ok,e=J.write(path,'test');local s=J.read(path,64);log(ok and s=='test' and 'INFO' or 'ERROR','file.roundtrip',{write=ok==true,read=s,error=e}) end)
    display(4,'Stop all',stop);ui.detail:set{text=shared and 'Shared logs enabled' or 'Local logs only; check config.lua'}
  elseif p==6 then
    display(1,'Older log',function() logIndex=math.min(logIndex+1,math.max(0,#journal.lines-1)) end);display(2,'Newer log',function() logIndex=math.max(0,logIndex-1) end);display(3,'Apply upload ACK',applyAck)
    logIndex=math.min(logIndex,math.max(0,#journal.lines-1));local line=journal.lines[#journal.lines-logIndex] or 'No logs';ui.detail:set{text=(#journal.lines-logIndex)..'/'..#journal.lines..' dropped '..journal.dropped..'\n'..line:sub(1,185)}
  else
    display(1,'Inspect Lua sensor modules',probeSensorModules)
    display(2,'Candidate key: '..sensorKeys[sensorKeyIndex],function() sensorKeyIndex=sensorKeyIndex%#sensorKeys+1 end)
    display(3,'Subscribe candidate (5)',function() start('sensor.dataman.probe');subscribe(sensorKeys[sensorKeyIndex],5);arm('sensor.cleanup',60,stop) end)
    display(4,'Stop / unsubscribe',stop)
    display(5,'Log lifecycle state',function() log('INFO','sensor.lifecycle.snapshot',{screen=screen,page_visible=pageVisible,active_subscriptions=(function()local n=0;for _,v in pairs(subs)do if v.active then n=n+1 end end;return n end)()}) end)
    ui.detail:set{text='Exploratory only. No Lua accelerometer API verified; candidate names are not claims of support.'}
  end
  if journal.error then ui.status:set{text=journal.error:sub(1,90)} end
end
local function lifecycle(name)
  if not alive then return end
  if visible() then applyAck() end
  log('INFO','lifecycle.'..name,{screen=screen,page_visible=pageVisible,at=os.time()});if visible() then render() end
end
function ScreenStateChangedCB(_,current) screen=current=='ON';lifecycle('screen.'..tostring(current)) end
function pageOnPause() pageVisible=false;lifecycle('pause') end
function pageOnResume() pageVisible=true;lifecycle('resume') end
root=lvgl.Object(nil,{x=0,y=0,w=336,h=480,bg_color='#101418',bg_opa=255,border_width=0,pad_all=0});root:clear_flag(lvgl.FLAG.SCROLLABLE);root:add_flag(lvgl.FLAG.EVENT_BUBBLE)
ui={title=label(10,12,316,34,'BandDebug',25,'#61DFCA'),status=label(10,45,316,24,'',15),detail=label(12,380,312,96,'',15)}
nav(16,'Prev',function() p=(p+5)%7+1 end);nav(242,'Next',function() p=p%7+1 end)
buttons={};for i=1,5 do buttons[i]=button(i,120+(i-1)*50) end
if lvgl.EVENT.DELETE then root:onevent(lvgl.EVENT.DELETE,function() if alive then log('INFO','lifecycle.destroy',{});alive=false;stop() end end) end
applyAck();log('INFO','lifecycle.load',{version=cfg.version,shared=shared,path=dir});render()
