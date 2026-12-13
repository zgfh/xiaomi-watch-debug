package.path='app/lua/?.lua;'..package.path
local J=require('journal')
local cfg=require('config')
local dir=os.tmpname();os.remove(dir);assert(os.execute('mkdir -p '..dir));dir=dir..'/'
local realPrint=print
local function check(name,fn) fn();realPrint('PASS '..name) end
check('journal recover, corrupt-slot fallback',function()
 local j=J.open(dir,cfg);assert(j:add('INFO','one',{a='unmatched { and newline\n'}));assert(j:add('INFO','two',{a=2}));local current=j.slot
 assert(#J.open(dir,cfg).lines==2);assert(J.write(dir..'bd-lua-log-'..current..'.txt','broken'))
 assert(#J.open(dir,cfg).lines==1);assert(j:save());assert(#J.open(dir,cfg).lines==2)
end)
check('ACK matches prefix, keeps new events and rejects stale ACK',function()
 local j=J.open(dir,cfg);local id,seq=J.identity(j.lines[2]);assert(id and seq)
 assert(j:add('INFO','new',{}));assert(J.write(dir..'bd-lua-ack.txt','BDACK1 2 '..id..' '..seq..'\n'))
 assert(j:ack());assert(#j.lines==1 and j.lines[1]:find('new'));assert(not j:ack());assert(#J.open(dir,cfg).lines==1)
end)
check('full journal refuses silent eviction',function()
 local c={max_logs=1,max_bytes=48000};local j=J.open(dir,c);assert(not j:add('INFO','drop',{}));assert(j.dropped==1 and #j.lines==1)
end)
local objects,active={},{}
local function object(parent,props)
 local o={parent=parent,props=props,events={},hidden=false};objects[#objects+1]=o
 function o:set(t) for k,v in pairs(t) do self.props[k]=v end end
 function o:add_flag(f) if f=='HIDDEN' then self.hidden=true end end
 function o:clear_flag(f) if f=='HIDDEN' then self.hidden=false end end
 function o:onevent(e,fn) self.events[e]=fn end
 return o
end
local now=1700000000;os.time=function() return now end
package.loaded.lvgl={Object=object,Label=object,FLAG={CLICKABLE='CLICKABLE',EVENT_BUBBLE='EVENT_BUBBLE',SCROLLABLE='SCROLLABLE',HIDDEN='HIDDEN'},EVENT={CLICKED='CLICKED',DELETE='DELETE'},ALIGN={CENTER=0},Timer=function(t) local h={props=t,left=t.repeat_count};function h:delete()self.deleted=true end;active[#active+1]=h;return h end}
package.loaded.dataman={subscribe=function(key,owner,cb)cb(owner,77*256);return {key=key,cb=cb}end,pause=function(t)t.paused=true end,resume=function(t)t.paused=false end}
local buzz=0;package.loaded.vibrator={type={WATCH_FACE=1,TARGET_DONE=2,SYSTEM_EVENT=3,CLOCK_ALARM=4},start=function()buzz=buzz+1 end}
package.loaded.topic={subscribe=function(name,cb)return {unsubscribe=function()end}end}
cfg.shared_dir=dir;SCRIPT_PATH=dir;print=function()end
local function click(label)
 for _,o in ipairs(objects)do if o.props.text==label and o.parent and not o.parent.hidden and o.parent.events.CLICKED then o.parent.events.CLICKED();return end end
 error('button not found: '..label)
end
local function fire(ms)for _,h in ipairs(active)do if not h.deleted and h.left>0 and h.props.period==ms then h.left=h.left-1;h.props.cb() end end end
check('mock UI loads, executes downloaded Lua manually',function()
 assert(J.write(dir..'bd-lua-script.txt','BDSCRIPT1 mock-1\nlog("remote.marker",{a=1}); return 42\nEND BDSCRIPT1\n'))
 dofile('app/lua/main.lua');click('Load server script');click('Execute loaded script')
 local j=J.open(dir,cfg);assert(table.concat(j.lines):find('remote.marker'));assert(table.concat(j.lines):find('script.return'))
end)
check('mock vibration, sleep callback with screen off, cancellation',function()
 click('Next');click('Test selected');assert(buzz==1);click('Motor NO (last)');click('Next');click('Sleep 10/30/60/180s');ScreenStateChangedCB(nil,'OFF');now=now+30;fire(30000);assert(buzz==2)
 ScreenStateChangedCB(nil,'ON');click('Cancel test');now=now+3;fire(3000);now=now+12;fire(15000)
 local j=J.open(dir,cfg);local lines=table.concat(j.lines,'\n');assert(lines:find('"screen":false'));assert(lines:find('timer.cancel'));assert(not lines:find('"id":"must_not_fire"[^\n]*"message":"timer.callback"'))
end)
check('mock data capture and page lifecycle',function()
 click('Next');click('Health data');pageOnPause();pageOnResume();local j=J.open(dir,cfg);local s=table.concat(j.lines);assert(s:find('healthHeartRate'));assert(s:find('lifecycle.pause'));assert(s:find('lifecycle.resume'))
end)
check('Lua sensor API inventory stays exploratory and candidate dataman subscription logs evidence',function()
 click('Next');click('Next');click('Next');click('Inspect Lua sensor modules');click('Subscribe candidate (5)')
 local s=table.concat(J.open(dir,cfg).lines,'\n');assert(s:find('sensor.lua.module'));assert(s:find('"called":false'));assert(s:find('sensorAccelerometer') or s:find('"key":"accelerometer"'))
end)
-- Preserve a real Lua-produced fixture for cross-language parsing test if requested.
if os.getenv('BD_FIXTURE') then local j=J.open(dir,cfg);local text=assert(J.read(dir..'bd-lua-log-'..j.slot..'.txt',50000));assert(J.write(os.getenv('BD_FIXTURE'),text)) end
os.execute('rm -rf '..dir)
