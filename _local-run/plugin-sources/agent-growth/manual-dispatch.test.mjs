import {test} from 'node:test';import assert from 'node:assert/strict';import plugin from './testable.mjs';
test('manual cooldown or daily cap returns an explicit failure without erasing retry evidence',async()=>{
 let state,creates=0,status='idle';const config={enabled:true,ownerUserId:'u',agents:{a:{persona:'认真'}}};
 await plugin.setup({config:{get:async()=>config},agents:{get:async()=>({companyId:'c',status})},state:{get:async()=>structuredClone(state),set:async(k,v)=>{state=structuredClone(v);}},events:{on(){}},jobs:{register(){}},activity:{log:async()=>{}},logger:{warn(){}},issues:{create:async()=>{creates++;throw Error('must not dispatch');}}});
 const call=action=>plugin.onApiRequest({companyId:'c',routeKey:'action',query:{},body:{action,agentId:'a'},actor:{actorType:'user',actorId:'u',userId:'u'}});
 await call('read');state.a.pending=[{id:'e',dueAt:0}];state.a.attempts=[Date.now()-300000];state.a.error='原始失败证据';
 await plugin.onConfigChanged(config,{companyId:'c'});let result=await call('retry');assert.equal(result.status,400);assert.match(result.body.error,/冷却/);assert.equal(state.a.error,'原始失败证据');
 state.a.error=null;await plugin.onConfigChanged(config,{companyId:'c'});result=await call('reflect-now');assert.equal(result.status,400);assert.match(result.body.error,/冷却/);
 state.a.attempts=[Date.now()-7200000,Date.now()-7100000,Date.now()-7000000];await plugin.onConfigChanged(config,{companyId:'c'});result=await call('reflect-now');assert.equal(result.status,400);assert.match(result.body.error,/3次/);assert.equal(creates,0);
 state.a.attempts=[];state.a.error='原始失败证据';status='paused';await plugin.onConfigChanged(config,{companyId:'c'});result=await call('retry');assert.equal(result.status,400);assert.match(result.body.error,/不可运行/);assert.equal(state.a.error,'原始失败证据');assert.equal(creates,0);
});

