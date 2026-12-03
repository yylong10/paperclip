import {dependency} from './scripts/toolchain.mjs';
const postgres=dependency('postgres');
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import * as api from './dist/test-api.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const sql=postgres({host:'127.0.0.1',port:54339,database:'paperclip',username:'paperclip',password:'paperclip',max:1});
let passed=[];const statements=[];
try{
await sql.begin(async tx=>{
 const namespace='boardroom_routing_'+randomUUID().replaceAll('-','');
 await tx.unsafe(`CREATE SCHEMA ${namespace}`);
 for(const f of ['001_boardroom.sql','002_turn_host_pending.sql'])await tx.unsafe(fs.readFileSync(root+'/migrations/'+f,'utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace));
 await tx.unsafe(fs.readFileSync(root+'/migrations/003_discussion_routing.sql','utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace));
 await tx.unsafe(fs.readFileSync(root+'/migrations/004_discussion_memory.sql','utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace));
 await tx.unsafe(fs.readFileSync(root+'/migrations/005_round_interventions.sql','utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace));
 await tx.unsafe(fs.readFileSync(root+'/migrations/006_workflow_finish.sql','utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace));
 const company=(await tx`SELECT id FROM public.companies LIMIT 1`)[0].id;
 const ids=Array.from({length:6},()=>randomUUID()),names=new Map(ids.map((id,i)=>[id,'角色'+(i+1)]));
 const params=(q,p)=>p.map((v,i)=>new RegExp('\\$'+(i+1)+'::jsonb').test(q)?tx.typed(v,25):v);
 const db={namespace,query:(q,p=[])=>{statements.push({kind:'query',q,namespace});return tx.unsafe(q,params(q,p));},execute:async(q,p=[])=>{statements.push({kind:'execute',q,namespace});return{rowCount:(await tx.unsafe(q,params(q,p))).count};}};
 let role='owner';const sent=[],cancelled=[];
 const ctx={db,logger:{warn(){},error(...e){console.log('TEST_LOG',...e);},info(){}},streams:{open(){},emit(){}},activity:{log:async()=>{}},access:{members:{list:async()=>[{companyId:company,principalType:'user',principalId:'user',status:'active',membershipRole:role}]}},agents:{get:async id=>({id,companyId:company,name:names.get(id),role:'engineer'}),list:async()=>[],sessions:{create:async id=>({sessionId:randomUUID()}),close:async()=>{},cancelRun:async id=>{cancelled.push(id);},sendMessage:async(id,c,o)=>{const runId=randomUUID();sent.push({sessionId:id,runId,prompt:o.prompt});return{runId};}}}};
 const mark=name=>{passed.push(name);console.log('PASS '+name);};
 async function room(cap=40){const r=await api.db.insertRoom(db,company,{title:'并行验收',topic:'固定目标',ownerUserId:'user',maxTotalTurns:cap});await api.db.insertInitialParticipants(db,company,{roomId:r.id,agentIds:ids,addedByUserId:'user'});return r;}
 async function start(r,targets,options){const message=await api.db.insertMessage(db,company,{roomId:r.id,authorKind:'user',authorId:'user',body:'请提出方案'});return api.startRound(ctx,{room:await api.db.getRoom(db,company,r.id),startedByUserId:'user',triggerMessage:message,agentIds:targets,askAll:false,options});}
 async function turns(r){return api.db.listTurns(db,company,r.id);}
 async function finish(t,text='已完成'){await api.settleTurn(ctx,company,t.id,{outcome:'posted',text,runId:t.runId});}
 const opts={mode:'parallel',maxConcurrency:2,autoHandoff:true,maxHandoffs:2};
 const r=await room();const round=await start(r,ids.slice(0,3),opts);
 let ts=await turns(round);assert.equal(ts.filter(t=>t.status==='running').length,2);assert.equal(ts.filter(t=>t.status==='queued').length,1);mark('并行度为2，其余成员排队');
 const firstPrompts=sent.slice(-2).map(s=>s.prompt.split('Transcript')[1]);assert.equal(firstPrompts[0],firstPrompts[1]);
 await finish(ts[0],'独有提案_A\n@交接[角色4]：请复核');
 ts=await turns(round);assert.equal(ts.filter(t=>t.status==='running').length,2);assert(!sent.at(-1).prompt.includes('独有提案_A'));mark('补位保持并行上限和同一输入快照');
 assert.equal((await api.db.getRound(db,company,round.id)).handoffs.length,0);mark('首批提案结束前不启动自动交接');
 await api.pauseRound(ctx,await api.db.getRound(db,company,round.id),'user');
 await Promise.all(ts.filter(t=>t.status==='running').map(t=>finish(t,'独有提案_'+t.ord)));
 assert.equal((await api.db.getRound(db,company,round.id)).status,'paused');assert.equal((await turns(round)).length,3);mark('暂停阻止后续交接');
 await api.resumeRound(ctx,await api.db.getRound(db,company,round.id),'user');
 ts=await turns(round);assert.equal(ts.length,4);assert.equal(ts[3].agentId,ids[3]);assert.equal(ts[3].status,'running');assert(sent.at(-1).prompt.includes('独有提案_A'));assert(sent.at(-1).prompt.includes('独有提案_'));mark('恢复后向指定成员交接，并带齐提案及来源');
 await Promise.all(Array.from({length:4},()=>api.advanceRound(ctx,company,round.id)));assert.equal((await turns(round)).length,4);mark('并发调度和重放不重复启动交接');
 await finish(ts[3],'@交接[角色5]：继续核查');ts=await turns(round);assert.equal(ts.length,5);await finish(ts[4],'@交接[角色6]：再继续');
 assert.equal((await turns(round)).length,5);assert.equal((await api.db.getRound(db,company,round.id)).status,'completed');mark('交接次数达到2后停止，不会无限续聊');
 const view=(await api.toRoundViews(ctx,company,r.id,[await api.db.getRound(db,company,round.id)]))[0];assert.equal(view.promptSnapshot,undefined);mark('API不重复传输内部历史快照');
 const loopRoom=await room();const loop=await start(loopRoom,[ids[0]],{...opts,mode:'serial',maxConcurrency:1,maxHandoffs:3});await finish((await turns(loop))[0],'@交接[角色2]：核对');await finish((await turns(loop))[1],'@交接[角色1]：返回');assert.equal((await turns(loop)).length,2);assert.equal((await api.db.getRound(db,company,loop.id)).status,'completed');mark('禁止回到已发言成员形成循环');
 const budgetRoom=await room(2);const budget=await start(budgetRoom,[ids[0]],{...opts,maxHandoffs:3});assert.equal(budget.maxHandoffs,1);await finish((await turns(budget))[0],'@交接[角色2]：核对');await finish((await turns(budget))[1],'@交接[角色3]：继续');assert.equal((await turns(budget)).length,2);mark('自动交接受房间总次数限制');
 const revokeRoom=await room();const revoke=await start(revokeRoom,[ids[0]],opts);role='viewer';await finish((await turns(revoke))[0],'@交接[角色2]：核对');role='owner';assert.equal((await turns(revoke)).length,1);mark('用户权限被撤销后不再自动交接');
 const stopRoom=await room();const stopped=await start(stopRoom,ids.slice(0,4),opts);const before=await turns(stopped);const result=await api.stopRound(ctx,await api.db.getRound(db,company,stopped.id),'user');assert.equal(result.cancel,'host');assert.equal(cancelled.length,2);assert.equal((await turns(stopped)).filter(t=>t.outcome==='skipped').length,2);
 await Promise.all(before.filter(t=>t.status==='running').map(t=>finish(t,'@交接[角色5]：不应执行')));await api.advanceRound(ctx,company,stopped.id);assert.equal((await turns(stopped)).length,4);assert.equal((await api.db.getRound(db,company,stopped.id)).status,'stopped');mark('停止取消全部并行运行并跳过排队成员，不再交接');
 delete ctx.agents.sessions.cancelRun;
 const fbRoom=await room();const fb=await start(fbRoom,ids.slice(0,2),opts);const fallback=await api.stopRound(ctx,await api.db.getRound(db,company,fb.id),'user');assert.equal(fallback.fallbackRunIds.length,2);mark('旧宿主返回全部运行ID供页面取消');
 const partialRoom=await room();const message=await api.db.insertMessage(db,company,{roomId:partialRoom.id,authorKind:'user',authorId:'user',body:'中断初始化'});const partial=await api.db.insertRound(db,company,{roomId:partialRoom.id,seq:1,startedByUserId:'user',triggerMessageId:message.id,askAll:false,addressedAgentIds:ids.slice(0,3),options:opts});await api.advanceRound(ctx,company,partial.id);assert.equal((await turns(partial)).length,3);assert.equal((await turns(partial)).filter(t=>t.status==='running').length,2);mark('中断初始化可从持久化轮次恢复');
 // Simulate a crash after handoff reservation but before its turn was inserted.
 await tx.unsafe(`UPDATE ${namespace}.rounds SET addressed_agent_ids=array_append(addressed_agent_ids,$1::uuid),handoffs_json=$2::jsonb WHERE id=$3`,[ids[4],tx.typed(JSON.stringify([{sourceTurnId:randomUUID(),agentId:ids[4],ord:4}]),25),partial.id]);
 await api.reconcileRoundTurns(ctx,await api.db.getRound(db,company,partial.id));assert.equal((await turns(partial)).length,4);mark('交接已预留但未建发言时可幂等恢复');

 const sendOriginal=ctx.agents.sessions.sendMessage;let calls=0;
 ctx.agents.sessions.sendMessage=async(...args)=>{if(++calls===2)throw Error('Agent is paused');return sendOriginal(...args);};
 const refill=await start(await room(),ids.slice(0,3),{...opts,autoHandoff:false});
 const refilled=await turns(refill);assert.equal(refilled[2].status,'running');assert.equal(refilled[1].status,'finished');mark('混合启动失败立即补满并行槽位');
 ctx.agents.sessions.sendMessage=sendOriginal;
 const pendingRound=await start(await room(),[ids[0]],{...opts,autoHandoff:false});
 const pendingTurn=(await turns(pendingRound))[0];const durableRunId=pendingTurn.runId;

 const [hostAgent]=await tx`SELECT id FROM public.agents WHERE company_id=${company} LIMIT 1`;
 const session=randomUUID(),correct=randomUUID();const scope={...pendingTurn,agentId:hostAgent.id,sessionId:session};
 for(const [id,key,sid,time] of [[randomUUID(),'other-plugin',session,new Date()],[randomUUID(),'mdaamirg.boardroom',randomUUID(),new Date()],[randomUUID(),'mdaamirg.boardroom',session,new Date(Date.parse(pendingTurn.startedAt)-10000)],[correct,'mdaamirg.boardroom',session,new Date()]]){
  await tx`INSERT INTO public.heartbeat_runs(id,company_id,agent_id,status,context_snapshot,created_at) VALUES(${id},${company},${hostAgent.id},'running',${tx.json({paperclipAgentMessage:{pluginKey:key,sessionId:sid}})},${time})`;
 }
 assert.equal((await api.db.findRunForTurn(db,company,scope)).id,correct);mark('真实宿主SQL只匹配本插件、当前会话与本轮之后的运行');
 const duplicate=randomUUID();await tx`INSERT INTO public.heartbeat_runs(id,company_id,agent_id,status,context_snapshot) VALUES(${duplicate},${company},${hostAgent.id},'running',${tx.json({paperclipAgentMessage:{pluginKey:'mdaamirg.boardroom',sessionId:session}})})`;
 await assert.rejects(api.db.findRunForTurn(db,company,scope),/来源不唯一/);mark('有多个候选时拒绝猜测运行归属');
 const originalQuery=db.query;let visible=false;
 db.query=async(q,args=[])=>q.includes('FROM public.heartbeat_runs')?(visible?[{id:durableRunId,status:'succeeded',summary:'持久化完整回复',error:null}]:[]):originalQuery(q,args);
 await api.handleRunEvent(ctx,{companyId:company,eventType:'agent.run.finished',entityId:durableRunId},{settlementWaitMs:0,replyLinkWaitMs:0});
 assert.equal((await api.db.getTurn(db,company,pendingTurn.id)).status,'running');mark('结果尚不可见的完成事件不会伪造静默成功');
 visible=true;
 await api.handleRunEvent(ctx,{companyId:company,eventType:'agent.run.finished',entityId:durableRunId},{settlementWaitMs:0,replyLinkWaitMs:0});
 assert.equal((await api.db.getTurn(db,company,pendingTurn.id)).outcome,'posted');mark('结果稍后可见可正常恢复完整回复');
 const lost=await start(await room(),[ids[0]],{...opts,autoHandoff:false}),lostTurn=(await turns(lost))[0];
 await tx.unsafe(`UPDATE ${namespace}.turns SET run_id=NULL,started_at=now()-interval '301 seconds' WHERE id=$1`,[lostTurn.id]);
 db.query=async(q,args=[])=>q.includes('FROM public.heartbeat_runs')?[{id:lostTurn.runId,status:'running',summary:null,error:null}]:originalQuery(q,args);
 await api.runRoundSweep(ctx);
 assert.equal((await api.db.getTurn(db,company,lostTurn.id)).status,'running');assert.equal((await api.db.getTurn(db,company,lostTurn.id)).runId,lostTurn.runId);mark('丢失运行确认超过5分钟仍按宿主真实运行恢复');
 db.query=async(q,args=[])=>q.includes('FROM public.heartbeat_runs')?[{id:lostTurn.runId,status:'succeeded',summary:'恢复结果',error:null}]:originalQuery(q,args);
 await api.handleRunEvent(ctx,{companyId:company,eventType:'agent.run.finished',entityId:lostTurn.runId},{settlementWaitMs:0,replyLinkWaitMs:0});
 assert.equal((await api.db.getTurn(db,company,lostTurn.id)).outcome,'posted');mark('恢复后的运行可以正常结束');
 db.query=originalQuery;
 throw Object.assign(new Error('rollback-fixtures'),{expectedRollback:true});
});
}catch(e){if(!e.expectedRollback)throw e;}finally{await sql.end();}
fs.writeFileSync(root+'/routing-database-results.json',JSON.stringify({passed:passed.length,checks:passed,transactionRolledBack:true,noModelCalls:true},null,2));
fs.writeFileSync(root+'/sql-statements.json',JSON.stringify(statements,null,2));
console.log('TOTAL '+passed.length+' integration checks');
