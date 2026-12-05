import test from 'node:test';import assert from 'node:assert/strict';
import {invoke,compileScript,validateScript,safe} from '../src/common/core.js';
import {Journal} from '../src/common/journal.js';
const mem=()=>{const slots=['',''];return {slots,read:async i=>slots[i],write:async(i,v)=>{slots[i]=v}}};
test('native callback and return captured',async()=>{const events=[];assert.equal(await invoke({f(o){o.success(9);return 2}},'f',{},50,(e)=>events.push(e)),9);assert.deepEqual(events,['SUCCESS','RETURN'])});
test('native failure and timeout',async()=>{await assert.rejects(invoke({f(o){o.fail('bad',202)}},'f'),e=>e.code===202);await assert.rejects(invoke({f(){}},'f',{},10),/TIMEOUT/)});
test('script compiler, validate and circular log',()=>{assert.equal(compileScript('return 2+2')(),4);assert.throws(()=>validateScript({script_id:'a',code:''}));const c={};c.c=c;assert.equal(safe(c).c,'[repeated]')});
test('journal recovery and ACK retention',async()=>{const store=mem();const j=new Journal(store);await j.init();j.add('INFO','test',{x:1});await j.save();const next=new Journal(store);await next.init();assert.ok(next.records.some(x=>x.message==='test'));await assert.rejects(next.upload(async()=>({ok:false})),/ACK/);assert.ok(next.records.some(x=>x.message==='test'));await next.upload(async()=>({ok:true}));assert.equal(next.records.length,0);const n=new Journal(store);await n.init();assert.ok(!n.records.some(x=>x.message==='test'))});
test('journal fallback from corrupted slot',async()=>{const store=mem();const j=new Journal(store);await j.init();j.add('INFO','saved',1);await j.save();await j.save();store.slots[j.slot]='invalid';const n=new Journal(store);await n.init();assert.ok(n.records.some(x=>x.message==='saved'))});
