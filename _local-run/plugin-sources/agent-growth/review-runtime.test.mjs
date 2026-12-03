import {test} from 'node:test';import assert from 'node:assert/strict';import plugin from './testable.mjs';
test('reflection creates separately dispatched review and preserves concurrently arriving evidence',async()=>{
 const store=new Map(),issues=new Map(),events={},jobs={};let seq=0;const config={enabled:true,ownerUserId:'u',agents:{a:{persona:'认真'}}};
 await plugin.setup({config:{get:async()=>config},agents:{get:async()=>({companyId:'c',status:'idle'})},state:{get:async()=>structuredClone(store.get('s')),set:async(k,v)=>store.set('s',structuredClone(v))},events:{on:(k,f)=>events[k]=f},jobs:{register:(k,f)=>jobs[k]=f},activity:{log:async()=>{}},logger:{warn:()=>{}},db:{query:async(sql,args)=>[{id:args[2],status:'running',context_snapshot:{issueId:args[2].startsWith('task')?args[2]:null}}]},issues:{get:async id=>issues.get(id),create:async p=>{const i={...p,id:'task'+(++seq)};issues.set(i.id,i);return i;},requestWakeup:async id=>({queued:true,runId:id})}});
 await plugin.onConfigChanged(config,{companyId:'c'});
 const call=(body,runId='source')=>plugin.onApiRequest({companyId:'c',query:{},routeKey:'action',body,actor:{actorType:'agent',agentId:'a',runId}});
 await call({action:'observe',topic:'表达',kind:'correction',reason:'过长'});await events['agent.run.finished']({companyId:'c',entityId:'source'});
 let s=(await call({action:'read'})).body;assert.equal(s.active.kind,'reflection');
 assert.equal((await call({action:'reflect',version:1,evidenceIds:s.pending.map(x=>x.id),conclusion:'试验更简洁',changes:[{text:'先给结论',experiment:'检查依据是否完整'}]},'source')).status,400);
 await call({action:'reflect',version:1,evidenceIds:s.pending.map(x=>x.id),conclusion:'试验更简洁',changes:[{text:'先给结论',experiment:'检查依据是否完整'}]},'task1');
 await call({action:'observe',topic:'新兴趣',kind:'interest',reason:'下一轮处理'},'later');issues.get('task1').status='done';await events['agent.run.finished']({companyId:'c',entityId:'task1'});
 s=(await call({action:'read'})).body;assert.equal(s.error,null);assert.equal(s.active.kind,'review');assert.equal(seq,2);assert.equal(s.pending.length,1);
 const result=await call({action:'review',version:s.version,proposalId:s.proposals[0].id,verdict:'accept',reason:'有限试验且不扩大权限'},'task2');assert.equal(result.body.version,3);
 issues.get('task2').status='done';await events['agent.run.finished']({companyId:'c',entityId:'task2'});s=(await call({action:'read'})).body;assert.equal(s.traits[0].status,'trial');assert.equal(s.error,null);assert.equal(s.active,null);
 await jobs.settle();assert.equal(seq,2,'cooldown and future interest prevent extra calls');
});
