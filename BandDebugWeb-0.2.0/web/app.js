'use strict';
const $=id=>document.getElementById(id);let runtime='js',current=null,templates=[],history=[],next=0,page=0,busy=false,revision=0,toastTimer,scriptRevision=0,publishing=false;const drafts={js:{name:'',code:''},lua:{name:'',code:''}};
async function api(path,opts={}){const r=await fetch('/api/debug/'+path,{...opts,headers:{'Content-Type':'application/json','X-BandDebug-Admin':'1',...(opts.headers||{})},cache:'no-store'});if(!r.ok){let msg='HTTP '+r.status;try{msg=(await r.json()).error||msg}catch{}throw Error(msg)}return r.json()}
function toast(msg,error=false){const el=$('toast');el.textContent=msg;el.className=error?'error':'';el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,5000)}
function date(t){return Number.isFinite(t)&&t>0?new Date(t).toLocaleString('zh-CN',{hour12:false}):'—'}
function length(){const n=runtime==='js'?$('code').value.length:new TextEncoder().encode($('code').value).length;$('length').textContent=n+' / '+(runtime==='js'?'16000 字符':'24000 字节')}
function saveDraft(){drafts[runtime]={name:$('scriptName').value,code:$('code').value}}
function loadDraft(d){$('scriptName').value=d.name||'';$('code').value=d.code||'';length()}
function options(){const select=$('template');select.replaceChildren(new Option('选择模板或历史版本',''));for(const [label,items,prefix] of [['内置模板',templates.filter(x=>x.runtime===runtime),'t'],['最近发布',history,'h']]){const group=document.createElement('optgroup');group.label=label;items.forEach((v,i)=>group.append(new Option(v.name+(prefix==='h'?' · '+date(v.published_at):''),prefix+i)));select.append(group)}}
async function readScript(){const version=++scriptRevision,rt=runtime;const [v,h]=await Promise.all([api('script?runtime='+rt),api('admin/scripts?runtime='+rt)]);if(version!==scriptRevision||rt!==runtime)return;current=v.script_id?v:null;history=h;$('current').textContent=current?current.script_id+' · '+current.name:'无已发布脚本';options()}
async function switchRuntime(rt){if(rt===runtime)return;saveDraft();runtime=rt;current=null;$('current').textContent='读取中';$('jsTab').classList.toggle('selected',rt==='js');$('luaTab').classList.toggle('selected',rt==='lua');loadDraft(drafts[rt]);$('category').value='';renderLibrary(true);try{await readScript()}catch(e){toast(e.message,true)}}
function params(){const q=new URLSearchParams();for(const [key,id] of [['source','source'],['level','level'],['q','search'],['script_id','scriptFilter'],['run_id','runFilter']]){const v=$(id).value.trim();if(v)q.set(key,v)}return q}
function element(tag,text,cls){const el=document.createElement(tag);if(cls)el.className=cls;el.textContent=text;return el}
function renderLogs(rows){const el=$('logList');const opened=new Set([...el.querySelectorAll('details[open]')].map(d=>d.dataset.key));el.replaceChildren();if(!rows.length){el.append(element('div','没有符合条件的日志。请在手环上执行测试后上传。','empty'));return}for(const l of rows){const e=element('article','','entry'),meta=element('div','','meta');meta.append(element('span',date(l.timestamp)),element('span',l.source,'source '+l.source),element('span',l.level,'level '+l.level),element('span','#'+l.seq));e.append(meta,element('div',l.message,'message'));const details=element('details','');details.dataset.key=l.source+'/'+l.run_id+'/'+l.seq;details.open=opened.has(details.dataset.key);details.append(element('summary','详细数据 · '+l.script_id),element('pre',JSON.stringify(l,null,2)));e.append(details);el.append(e)}}
async function refresh(reset=false){if(reset){page=0;revision++}if(busy&&!reset)return;const v=++revision;busy=true;const q=params();$('export').href='/api/debug/export?'+q.toString();q.set('limit','100');if(page)q.set('before',page);try{const [result,stats]=await Promise.all([api('logs?'+q),api('stats')]);if(v!==revision)return;next=result.next_before;renderLogs(result.logs);$('older').disabled=!next;$('logCount').textContent='本页 '+result.logs.length+' 条'+(page?' · 历史':' · 最新');$('total').textContent=stats.total;$('luaCount').textContent=stats.sources.lua||0;$('jsCount').textContent=stats.sources.quickapp||0;$('pluginCount').textContent=stats.sources.plugin||0;$('storage').textContent=(stats.bytes/1048576).toFixed(1)+' / '+(stats.max_bytes/1048576)+' MB';$('connection').textContent=stats.write_failed?'存储写入异常':'服务端已连接';$('connection').classList.toggle('error',stats.write_failed)}catch(e){if(v===revision){$('connection').textContent='连接异常：'+e.message;$('connection').classList.add('error')}}finally{if(v===revision)busy=false}}
const deviceStates={connecting:'连接中',connected:'已连接',waiting:'等待任务',downloading:'下载中',executing:'执行中',queued:'排队等待',uploading:'上传日志中',completed:'任务完成',error:'运行异常','upload-error':'日志上传失败','pairing-required':'需要配对','storage-error':'本地存储异常','journal-error':'日志初始化失败'};
function logValue(log){let data=log&&log.data;if(typeof data==='string'){try{data=JSON.parse(data)}catch{return {}}}return data&&data.value&&data.visibility!==undefined?data.value:data||{}}
function renderDeviceStatus(rows){
 const events=rows.filter(log=>log.message==='device.status'),latest=events[0],panel=$('watchPanel');
 if(!latest){$('watchState').textContent='等待手环上报';$('watchTask').textContent='—';$('watchDetail').textContent='安装并打开 BandDebug';$('watchTime').textContent='—';$('watchScreen').textContent='未知';panel.dataset.state='unknown';$('watchSteps').replaceChildren();return}
 const data=logValue(latest),state=data.state||'unknown';
 $('watchState').textContent=deviceStates[state]||state;$('watchTask').textContent=data.task_id||latest.script_id||'无待执行任务';$('watchDetail').textContent=data.detail||'—';$('watchTime').textContent=date(latest.timestamp);panel.dataset.state=state;
 const lifecycle=rows.find(log=>log.message==='lifecycle.hide'||log.message==='lifecycle.show');
 $('watchScreen').textContent=lifecycle?(lifecycle.message==='lifecycle.hide'?'息屏 / 后台调度':'亮屏'):'未知';
 const steps=$('watchSteps');steps.replaceChildren();events.slice(0,6).reverse().forEach(log=>{const value=logValue(log),item=element('li',(deviceStates[value.state]||value.state||'运行')+' · '+date(log.timestamp));item.title=value.detail||'';steps.append(item)})
}
let deviceStateBusy=false,automationData=null;
async function refreshDeviceStatus(){if(deviceStateBusy)return;deviceStateBusy=true;try{automationData=await api('admin/automation?limit=50');renderDeviceStatus(automationData.device_logs||[]);$('automationData').textContent=JSON.stringify(automationData,null,2)}catch(e){$('watchState').textContent='状态读取失败';$('watchDetail').textContent=e.message;$('watchPanel').dataset.state='error';$('automationData').textContent=e.stack||e.message}finally{deviceStateBusy=false}}
async function retryBackgroundTest(){const t=templates.find(x=>x.id==='js.background-download');if(!t){toast('找不到后台下载测试模板',true);return}if(!confirm('发布新的后台下载震动测试任务？手环会自动下载并执行。'))return;$('retryBackground').disabled=true;$('automationHint').textContent='正在创建新的任务 ID…';try{const result=await api('admin/scripts',{method:'POST',body:JSON.stringify({runtime:t.runtime,name:t.name+' · 重试 '+new Date().toLocaleTimeString('zh-CN',{hour12:false}),code:t.code})});$('automationHint').textContent='已发布任务 '+result.script_id+'；等待手环轮询、下载、执行并上传日志。';$('scriptFilter').value=result.script_id;refreshDeviceStatus()}catch(e){$('automationHint').textContent='发布失败：'+e.message;toast(e.message,true)}finally{$('retryBackground').disabled=false}}
async function retryMultiBackgroundTest(){const t=templates.find(x=>x.id==='js.background-download-multi');if(!t){toast('找不到多次息屏震动模板',true);return}const seconds=[1,2,3].map(i=>Number($('vibrationAt'+i).value));if(seconds.some(v=>!Number.isInteger(v)||v<5||v>180)||seconds[0]>=seconds[1]||seconds[1]>=seconds[2]){toast('请输入严格递增的 5–180 秒时间',true);return}if(!confirm('发布息屏测试：第 '+seconds.join('、')+' 秒各震动一次？下载和定时均在 app.ux 中运行。'))return;let code=t.code;code=code.replace(/vibrationOffsets:\s*\[[^\]]*\]/,'vibrationOffsets: '+JSON.stringify(seconds));code=code.replace(/timerOffsets:\s*\[[^\]]*\]/,'timerOffsets: '+JSON.stringify(seconds.map(v=>v*1000)));code=code.replace(/seconds:\s*180,/,'seconds: '+seconds[2]+',');$('retryBackgroundMulti').disabled=true;$('automationHint').textContent='正在创建 '+seconds.join('/ ')+' 秒多震动测试任务…';try{const result=await api('admin/scripts',{method:'POST',body:JSON.stringify({runtime:t.runtime,name:'后台息屏多次震动 '+seconds.join('/')+' 秒 · '+new Date().toLocaleTimeString('zh-CN',{hour12:false}),code})});$('automationHint').textContent='已发布任务 '+result.script_id+'（'+seconds.join('/')+' 秒）；收到 ARMED 后再让手环自然息屏。';$('scriptFilter').value=result.script_id;refreshDeviceStatus()}catch(e){$('automationHint').textContent='发布失败：'+e.message;toast(e.message,true)}finally{$('retryBackgroundMulti').disabled=false}}
$('retryBackground').onclick=retryBackgroundTest;$('retryBackgroundMulti').onclick=retryMultiBackgroundTest;$('refreshAutomation').onclick=refreshDeviceStatus;
$('jsTab').onclick=()=>switchRuntime('js');$('luaTab').onclick=()=>switchRuntime('lua');$('code').oninput=length;$('code').onkeydown=e=>{if(e.key==='Tab'){e.preventDefault();const el=e.target;el.setRangeText('  ',el.selectionStart,el.selectionEnd,'end');length()}};
$('template').onchange=()=>{const v=$('template').value;if(!v)return;const list=v[0]==='t'?templates.filter(x=>x.runtime===runtime):history;const d=list[Number(v.slice(1))];if(d&&(!$('code').value||confirm('用选中的代码覆盖当前编辑内容？')))loadDraft(d);$('template').value=''};
$('loadCurrent').onclick=async()=>{try{await readScript();if(current&&(!$('code').value||confirm('载入当前发布的脚本？')))loadDraft(current);else if(!current)toast('暂无已发布脚本')}catch(e){toast(e.message,true)}};
async function publishCode(rt,name,code,template){
 if(publishing)return;if(!name.trim()||!code.trim()){toast('请填写名称和代码',true);return}
 if(!template&&!confirm('发布 '+rt.toUpperCase()+' 脚本？仅允许可信调试代码。'))return;
 if(template&&template.mode!=='safe'&&!confirm(template.name+'\n'+template.expected+'\n'+(template.note||'请手动确认测试结果。')+'\n确认发布？'))return;
 publishing=true;$('publish').disabled=true;$('safeSuite').disabled=true;renderLibrary(false);
 try{const v=await api('admin/scripts',{method:'POST',body:JSON.stringify({runtime:rt,name,code})});if(rt===runtime)await readScript();toast('已发布 '+name);$('scriptHint').textContent=rt==='js'?'已发布：'+v.script_id+'。已配对手环每 5 秒检查新任务，执行后自动上传日志。':'已发布：'+v.script_id+'。Lua 表盘继续按现有方式同步执行。';$('scriptFilter').value=v.script_id;$('runFilter').value='';$('source').value='';$('level').value='';$('search').value='';refresh(true);refreshDeviceStatus()}catch(e){toast(e.message,true)}finally{publishing=false;$('publish').disabled=false;$('safeSuite').disabled=false;renderLibrary(false)}
}
function renderLibrary(resetCategories){
 const list=templates.filter(t=>t.runtime===runtime),category=$('category');
 if(resetCategories){const old=category.value;category.replaceChildren(new Option('全部分类',''));[...new Set(list.map(t=>t.category))].forEach(c=>category.append(new Option(c,c)));category.value=[...category.options].some(o=>o.value===old)?old:'';}
 const q=$('templateSearch').value.trim().toLowerCase(),items=list.filter(t=>(!category.value||t.category===category.value)&&(!q||[t.name,t.id,t.category,t.expected,t.note,t.code].join(' ').toLowerCase().includes(q)));
 $('templateCount').textContent=items.length+' / '+list.length;const root=$('templateCards');root.replaceChildren();
 for(const t of items){const card=element('article','','template-card'),top=element('div','','template-top');top.append(element('small',t.category),element('small',t.mode==='safe'?'低风险':t.mode==='probe'?'候选接口':'需人工确认','mode '+t.mode));card.append(top,element('strong',t.name),element('p',t.expected));if(t.note)card.append(element('p',t.note,'template-note'));const actions=element('div','','template-actions'),edit=element('button','查看代码'),publish=element('button','一键发布','primary');edit.type=publish.type='button';edit.onclick=()=>{if(!$('code').value||confirm('用模板覆盖当前编辑内容？')){loadDraft(t);$('scriptHint').textContent=t.expected+' '+t.note;$('code').focus()}};publish.disabled=publishing;publish.onclick=()=>publishCode(t.runtime,t.name,t.code,t);actions.append(element('small',t.seconds?'约 '+t.seconds+' 秒':'即时'),edit,publish);card.append(actions);root.append(card)}
 if(!items.length)root.append(element('div','没有匹配的模板。','empty'));
}
$('category').onchange=()=>renderLibrary(false);$('templateSearch').oninput=()=>renderLibrary(false);$('safeSuite').onclick=()=>{const t=templates.find(t=>t.id===runtime+'.safe-suite');if(t)publishCode(t.runtime,t.name,t.code,t)};
$('publish').onclick=()=>publishCode(runtime,$('scriptName').value,$('code').value,null);
$('clearScript').onclick=async()=>{const rt=runtime;if(!confirm('撤销当前发布？已下载到手环的代码不会被删除。'))return;try{await api('admin/scripts?runtime='+rt,{method:'DELETE'});if(rt===runtime)await readScript();toast('已撤销发布')}catch(e){toast(e.message,true)}};
$('refresh').onclick=()=>refresh(false);$('latest').onclick=()=>refresh(true);$('older').onclick=()=>{if(next){page=next;revision++;busy=false;refresh()}};$('filterCurrent').onclick=()=>{if(!current){toast('无已发布脚本');return}$('scriptFilter').value=current.script_id;refresh(true)};$('reset').onclick=()=>{['source','level','search','scriptFilter','runFilter'].forEach(id=>$(id).value='');refresh(true)};for(const id of ['source','level','search','scriptFilter','runFilter'])$(id).addEventListener('change',()=>refresh(true));for(const id of ['search','scriptFilter','runFilter'])$(id).addEventListener('keydown',e=>{if(e.key==='Enter')refresh(true)});
(async()=>{try{templates=await api('templates');renderLibrary(true);await readScript()}catch(e){toast(e.message,true)}length();refresh(true);refreshDeviceStatus();setInterval(()=>{if($('auto').checked&&!page&&!$('logList').querySelector('details[open]'))refresh();if(!document.hidden)refreshDeviceStatus()},2500)})();

async function showPairCode(rotate=false){
  const button=$('pairWatch'), output=$('pairCode')
  if(button.disabled)return
  button.disabled=true
  try {
    const result=await api('admin/pair',{method:rotate?'POST':'GET'})
    output.textContent=result.code || (result.state==='used'?'已配对':'已锁定')
  } catch(e){output.textContent='读取失败';toast(e.message,true)}
  finally{button.disabled=false}
}
$('pairWatch').onclick=()=>showPairCode(true)
showPairCode()
setInterval(()=>{if(!document.hidden)showPairCode()},15000)

let requestBefore=0, requestGeneration=0
async function loadRequests(older=false){
  const generation=++requestGeneration
  const q=new URLSearchParams({filter:$('requestFilter').value.trim(),errors:$('requestErrors').checked?'1':'0'})
  if(older&&requestBefore)q.set('before',String(requestBefore))
  try{
    const result=await api('admin/requests?'+q)
    if(generation!==requestGeneration)return
    const list=$('requestRows');list.replaceChildren()
    for(const row of result.rows){
      const entry=document.createElement('details')
      const inCut=row.request_truncated?' · 请求已截断':'' ,outCut=row.response_truncated?' · 响应已截断':''
      entry.append(element('summary',new Date(row.at).toLocaleString()+' · '+row.method+' '+row.path+' · HTTP '+row.status+' · '+row.ms+' ms · 请求 '+(row.request_bytes||0)+' B'+inCut+' · 响应 '+(row.response_bytes||0)+' B'+outCut+' · '+(row.reason||'')))
      entry.addEventListener('toggle',async()=>{
        if(!entry.open||entry.dataset.loaded)return
        entry.dataset.loaded='loading'
        try{
          const full=await api('admin/requests?id='+encodeURIComponent(row.id))
          const fields={'请求 ID':full.id,'查询参数':full.params,'请求 Header':full.request_headers,'请求 Body':full.request_body,'响应 Header':full.response_headers,'响应 Body':full.response_body,'HTTP 状态 / 耗时 / 服务端原因':{status:full.status,ms:full.ms,reason:full.reason},'正文大小 / 截断':{request_bytes:full.request_bytes,request_truncated:full.request_truncated,response_bytes:full.response_bytes,response_truncated:full.response_truncated}}
          for(const [label,value] of Object.entries(fields))entry.append(element('strong',label),element('pre',typeof value==='string'?(value||'（空）'):JSON.stringify(value,null,2)))
          entry.dataset.loaded='yes'
        }catch(e){entry.append(element('pre','详情读取失败：'+e.message));entry.dataset.loaded='error'}
      })
      list.append(entry)
    }
    requestBefore=result.next
    $('requestOlder').disabled=!requestBefore
    $('requestHint').textContent=(result.disk_error?'磁盘写入异常 · ':'')+(result.rows.length?'本页 '+result.rows.length+' 条':'没有匹配的请求')
  }catch(e){if(generation===requestGeneration)$('requestHint').textContent='读取请求记录失败 · '+e.message}
}
$('requestRefresh').onclick=()=>loadRequests()
$('requestOlder').onclick=()=>loadRequests(true)
$('requestErrors').onchange=()=>loadRequests()
$('requestFilter').onchange=()=>loadRequests()
loadRequests()
