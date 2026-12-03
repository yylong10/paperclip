import {dependency,hostRoot} from './scripts/toolchain.mjs';
const {build}=dependency('esbuild');
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=path.dirname(fileURLToPath(import.meta.url));
await build({stdin:{contents:`export * from './engine/prompt.ts'; export * from './ui/drafts.ts'; export * from './engine/keyed-lock.ts'; export * from './ui/rounds.tsx'; export * from './engine/session-continuity.ts'; export * from './engine/rounds.ts'; export * from './engine/recovery.ts'; export * from './engine/discussion-options.ts'; export * from './engine/handoffs.ts'; export * from './engine/round-controls.ts'; export * from './engine/memory-format.ts'; export * from './engine/memory.ts'; export * from './api/handoff-view.ts'; export * from './engine/workflow.ts'; export * from './api/workflow.ts'; export * from './api/round-usage.ts'; export {sendMessage} from './api/messages.ts'; export {steerRoundRoute,retryTurnRoute} from './api/interventions.ts'; export {getMemory,patchMemory,getSourceMessage} from './api/memory.ts'; export * as db from './db/index.ts'; export {toRoundViews} from './api/round-view.ts';`,resolveDir:root+'/src',loader:'ts'},outfile:root+'/dist/test-api.mjs',bundle:true,platform:'node',format:'esm',target:'node24'});
const api=await import(pathToFileURL(root+'/dist/test-api.mjs'));
let count=0;
async function check(name,fn){await fn();count++;console.log('PASS '+name);}
const round={companyId:'company',roomId:'room',startedByUserId:'user',seq:3};
const turn={agentId:'agent',id:'turn'};
function harness(row,send=async()=>({runId:'run'})) {
  const calls={created:0,sent:[],saved:[],queries:[],warnings:[]};
  const ctx={db:{namespace:'boardroom_test',query:async(q,p)=>{calls.queries.push({q,p});return row?[row]:[];}},logger:{warn:(...a)=>calls.warnings.push(a)},agents:{sessions:{create:async()=>({sessionId:'new-'+(++calls.created)}),sendMessage:async(id,...args)=>{calls.sent.push(id);return send(id,...args);}}}};
  return {ctx,calls,hooks:{save:async(id)=>calls.saved.push(id),stopped:async()=>false}};
}
await check('结论和当前请求独立于历史窗口保留',()=>{
  const prompt=api.buildTurnPrompt({roomTitle:'测试',topic:'目标',decisionMd:'已确认：保持水墨风格',decisionAt:'2026-12-03',request:'请比较两个方案',agentName:'主美',participants:[],addressedNames:[],messages:[{author:'甲',body:'早期内容'},{author:'乙',body:'x'.repeat(14000)}],omittedCount:199});
  assert(prompt.includes('已确认：保持水墨风格'));assert(prompt.includes('请比较两个方案'));assert(!prompt.includes('早期内容'));assert(prompt.includes('200 older'));assert(prompt.includes('not approved decisions'));
});
await check('清空结论会显式覆盖旧会话口径',()=>{
  const prompt=api.buildTurnPrompt({roomTitle:'测试',topic:'新目标',decisionMd:null,agentName:'A',participants:[],addressedNames:[],messages:[],omittedCount:0});
  assert(prompt.includes('(No conclusion recorded.)'));assert(prompt.includes('replace any older versions'));
});
await check('成功会话可续接且查询包含四个隔离维度',async()=>{
  const h=harness({session_id:'old',outcome:'posted'});
  const result=await api.sendDiscussionTurn(h.ctx,round,turn,'test',{prompt:'p',onEvent:()=>{}},h.hooks);
  assert.equal(result.sessionId,'old');assert.equal(h.calls.created,0);
  assert.deepEqual(h.calls.queries[0].p,['company','room','user','agent','turn',3]);
  assert.match(h.calls.queries[0].q,/r.started_by_user_id=\$3/);assert.match(h.calls.queries[0].q,/r.company_id=\$1/);
});
for(const outcome of ['failed','skipped',null])await check('上次'+outcome+'不会越过失败复用更早会话',async()=>{
  const h=harness({session_id:'old',outcome});
  await api.sendDiscussionTurn(h.ctx,round,turn,'t',{prompt:'p',onEvent:()=>{}},h.hooks);
  assert.deepEqual(h.calls.sent,['new-1']);
});
await check('不存在历史会话时新建',async()=>{
  const h=harness(null);await api.sendDiscussionTurn(h.ctx,round,turn,'t',{prompt:'p',onEvent:()=>{}},h.hooks);assert.equal(h.calls.created,1);
});
await check('宿主已删除旧会话时安全重建一次',async()=>{
  const h=harness({session_id:'old',outcome:'posted'},async id=>{if(id==='old')throw Error('Session not found: old');return {runId:'run'};});
  await api.sendDiscussionTurn(h.ctx,round,turn,'t',{prompt:'p',onEvent:()=>{}},h.hooks);assert.deepEqual(h.calls.sent,['old','new-1']);
});
for(const message of ['Network error','budget exceeded','Session not found: old\nprovider failed'])await check(message+'不自动重复执行',async()=>{
  const h=harness({session_id:'old',outcome:'posted'},async()=>{throw Error(message);});
  await assert.rejects(api.sendDiscussionTurn(h.ctx,round,turn,'t',{prompt:'p',onEvent:()=>{}},h.hooks));assert.equal(h.calls.sent.length,1);assert.equal(h.calls.created,0);
});
await check('停止后不再发起运行',async()=>{
  const h=harness(null);h.hooks.stopped=async()=>true;
  assert.equal(await api.sendDiscussionTurn(h.ctx,round,turn,'t',{prompt:'p',onEvent:()=>{}},h.hooks),null);assert.equal(h.calls.sent.length,0);
});
await check('续接时迟到的上轮事件不能结算本轮',async()=>{
  const received=[];let callback;
  const h=harness({session_id:'old',outcome:'posted'},async(id,c,options)=>{
    callback=options.onEvent;
    callback({eventType:'done',runId:'previous-run',message:'旧回复'});
    callback({eventType:'status',runId:'run',message:'running'});
    return {runId:'run'};
  });
  await api.sendDiscussionTurn(h.ctx,round,turn,'t',{prompt:'p',onEvent:e=>received.push(e)},h.hooks);
  callback({eventType:'done',runId:'previous-run',message:'旧回复'});
  callback({eventType:'done',runId:'run',message:'新回复'});
  assert.deepEqual(received.map(e=>e.runId),['run','run']);
});
await check('连接中断不抢先结算真实运行',()=>{
  const h=harness(null);api.handleSessionEvent(h.ctx,'company','turn',{eventType:'error',payload:{reason:'delivery_unavailable'},runId:'run'});assert.equal(h.calls.queries.length,0);
});
await check('缺失实时finalText时交给持久化结果恢复',()=>{
  const h=harness(null);api.handleSessionEvent(h.ctx,'company','turn',{eventType:'done',message:null,runId:'run'});assert.equal(h.calls.queries.length,0);
  assert.deepEqual(api.settlementForRun({status:'succeeded',summary:'完整回复',error:null},'run'),{outcome:'posted',text:'完整回复',runId:'run'});
});
await check('停止和失败不会被恢复为成功',()=>{
  assert.equal(api.settlementForRun({status:'cancelled',summary:'部分文本',error:'cancelled'},'run').outcome,'failed');
  assert.equal(api.settlementForRun({status:'failed',summary:'部分文本',error:'failed'},'run').outcome,'failed');
});
await check('发言状态显示真实运行阶段',()=>{
assert.equal(api.turnStatusText({status:'running',runId:'r',runStatus:'queued'}),'执行排队中…');
assert.equal(api.turnStatusText({status:'running',runId:'r',runStatus:'succeeded'}),'正在整理回复…');
assert.equal(api.turnStatusText({status:'finished',outcome:'skipped',skipReason:'stopped'}),'已停止');
});
await check('交接只识别明确指令，过滤代码、引用和普通提及',()=>{
  assert.deepEqual(api.handoffNames('请 @甲 看一下\n> @交接[甲]：引用\n```md\n@交接[甲]：示例\n```\n@交接[乙]：请核对\n@交接[乙]：重复'),['乙']);
  assert.deepEqual(api.handoffNames('~~~\n@交接[甲]：代码\n~~~\n@交接[丙]'),['丙']);
});
await check('服务端限制并行度和交接上限，兼容旧请求',()=>{
  assert.equal(api.discussionOptions({}).mode,'serial');assert.equal(api.discussionOptions({}).autoHandoff,false);
  assert.equal(api.discussionOptions({mode:'parallel',maxConcurrency:4,autoHandoff:true,maxHandoffs:3}).maxHandoffs,3);
  assert.throws(()=>api.discussionOptions({maxConcurrency:5}));assert.throws(()=>api.discussionOptions({autoHandoff:true,maxHandoffs:4}));
  assert.throws(()=>api.discussionOptions({autoHandoff:'true'}));
});
await check('同键请求串行、不同键可并发，失败后锁可继续使用',async()=>{
 const lock=new api.KeyedLock(),order=[];let release;const gate=new Promise(r=>release=r);
 const first=lock.run('a',async()=>{order.push('a1');await gate;order.push('a2');throw Error('expected');}).catch(()=>{});
 const next=lock.run('a',async()=>order.push('a3'));
 await lock.run('b',async()=>order.push('b'));assert.deepEqual(order,['a1','b']);release();await Promise.all([first,next]);assert.deepEqual(order,['a1','b','a2','a3']);
});
await check('只隐藏合法记忆附块，正文和格式错误内容不丢失',()=>{
 const raw='可见回复\n```boardroom-memory\n'+JSON.stringify({summary:'尚未确认的建议',questions:['预算多少？'],disagreements:['方案A与B存在分歧']})+'\n```';
 const result=api.parseReplyMemory(raw);assert.equal(result.body,'可见回复');assert.equal(result.note.questions.length,1);
 for(const bad of ['正文\n```boardroom-memory\n{bad}\n```','\n```boardroom-memory\n{"summary":"x","questions":[],"disagreements":[]}\n```','正文\n```boardroom-memory\n{"summary":"x","questions":[],"disagreements":[],"approved":true}\n```'])assert.equal(api.parseReplyMemory(bad).body,bad);
});
await check('记忆有预算、来源与未确认标签，移出及已处理状态生效',()=>{
 const entry={id:'id',sourceMessageId:'source-uuid',authorId:'agent',kind:'model_summary',summary:'保留摘要',questions:['未解决问题'],disagreements:['分歧'],pinned:true,resolved:false,dismissed:false,createdAt:'2026-12-03'};
 const text=api.memoryContext([entry]);assert(text.includes('source-uuid'));assert(text.includes('未经用户确认'));assert(text.includes('未解决问题'));
 assert(!api.memoryContext([{...entry,resolved:true}]).includes('待解决：'));
 assert.equal(api.memoryContext([{...entry,dismissed:true}]),'');assert.equal(api.memoryContext([entry],5),'');
});
await check('交接请求保留问题并且去重限制规模',()=>{
 assert.deepEqual(api.handoffRequests('@交接[甲]：请审查接口\n@交接[甲]：重复'),[{name:'甲',question:'请审查接口'}]);
 assert.equal(api.handoffRequests(Array.from({length:30},(_,i)=>'@交接[角色'+i+']：问题').join('\n')).length,8);
});

await check('只解析合规收尾草稿且不把建议升为批准',()=>{const raw='待确认建议。\n```boardroom-wrapup\n'+JSON.stringify({summary:'待确认建议',questions:['预算待定'],tasks:[{title:'候选验证',description:'交付样本及边界',suggestedAgentName:'技术美术师'}]})+'\n```';const result=api.parseWrapup(raw);assert(result.draft);assert.equal(result.draft.tasks.length,1);assert.equal(result.body,'待确认建议。');assert(result.draft.tasks[0].id);});
await check('非法收尾块不隐藏原文或伪造草稿',()=>{for(const text of ['hello\n```boardroom-wrapup\n{bad}\n```','原文']){const p=api.parseWrapup(text);assert.equal(p.draft,null);assert.equal(p.body,text);}});

await check('草稿恢复会过滤损坏的成员并规范模式及额度选项',()=>{
 assert.equal(api.parseComposerDraft({draft:5,picked:[],askAll:false}),null);
 const result=api.parseComposerDraft({draft:'保留草稿',picked:[null,{agentId:'a',name:'甲'},{agentId:7,name:'坏记录'}],askAll:true,mode:'invalid',maxConcurrency:999,maxHandoffs:-1});
 assert.deepEqual(result.picked,[{agentId:'a',name:'甲'}]);assert.equal(result.mode,'serial');assert.equal(result.maxConcurrency,2);assert.equal(result.maxHandoffs,2);
});
await check('损坏的纠偏请求不会被当作可恢复的幂等请求',()=>{
 assert.equal(api.parseSteeringRequest({body:'x',mode:'wrong'}),null);
 const request={signature:'s',key:'key',roundId:'round',body:'纠偏',mode:'pending'};
 assert.deepEqual(api.parseSteeringRequest(request),request);
});
fs.writeFileSync(root+'/unit-results.json',JSON.stringify({passed:count},null,2));
console.log('TOTAL '+count+' passed');
