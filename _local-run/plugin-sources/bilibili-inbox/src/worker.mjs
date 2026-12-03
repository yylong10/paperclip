import {definePlugin,runWorker} from '@paperclipai/plugin-sdk';
import {createProvider} from './provider.mjs';
import {bindingKey,initialState,tick,validateConfig} from './engine.mjs';
import {flushReplies} from './outbound.mjs';
let ctx;let queue=Promise.resolve();
const key=c=>({scopeKind:'project',scopeId:c.projectId,namespace:'bilibili-inbox',stateKey:bindingKey(c)});
async function binding(companyId){const raw=await ctx.config.get(companyId);if(!raw.enabled)return null;const c=validateConfig(raw);if(c.companyId!==companyId)throw Error('收件组织绑定不一致');
 const [project,agent,issue,members]=await Promise.all([ctx.projects.get(c.projectId,companyId),ctx.agents.get(c.agentId,companyId),ctx.issues.get(c.issueId,companyId),ctx.access.members.list({companyId})]);
 if(project?.companyId!==companyId||agent?.companyId!==companyId||issue?.companyId!==companyId||issue.conversationAgentId!==c.agentId||issue.conversationUserId!==c.userId)throw Error('收件项目、岗位或对话绑定失效');
 if(!members.some(m=>m.principalType==='user'&&m.principalId===c.userId&&m.status==='active'&&m.membershipRole!=='viewer'))throw Error('绑定用户已无操作权限');
 return c;
}
async function runCompany(companyId){
 const c=await binding(companyId);if(!c)return;
 let state=await ctx.state.get(key(c));if(!state){state=initialState(Date.now());await ctx.state.set(key(c),state);}
 if(state.paused)return;
 if(c.replyEnabled&&state.replyPlans?.some(p=>p.items.some(i=>['waiting','ready','sending'].includes(i.status)))){
  let provider;await flushReplies({state,save:s=>ctx.state.set(key(c),s),comments:plan=>ctx.issues.listComments(plan.replyIssueId??c.issueId,c.companyId),agentId:c.agentId,allowed:async()=>{const live=await binding(companyId);return !!live?.replyEnabled&&bindingKey(live)===bindingKey(c)&&!(await ctx.state.get(key(c)))?.paused;},send:async(target,text)=>{provider??=await createProvider(c);return provider.send(target,text);}});
 }
 await tick({config:c,state,save:s=>ctx.state.set(key(c),s),provider:()=>createProvider(c),deliver:async pending=>{
  const current=await binding(companyId);if(!current||bindingKey(current)!==bindingKey(c))throw Error('收件配置已停用或变更');
  const live=await ctx.state.get(key(c));if(live?.paused)throw Error('收件已暂停');
  if(pending.visibility==='public'){
   const issue=await ctx.issues.create({companyId,projectId:c.projectId,assigneeAgentId:c.agentId,status:'todo',priority:'low',idempotencyKey:'bili-public:'+pending.requestId,originId:pending.requestId,billingCode:'bilibili-public',surfaceVisibility:'plugin_operation',title:'B站公开来信回复',description:pending.body+'\n这是独立公开回复任务：仅基于本任务公开资料作答，不读取私聊、长期偏好或私人交接内容。将最终JSON通过own_task评论回填本任务后结束，不自行发送。'});
   const wake=await ctx.issues.requestWakeup(issue.id,companyId,{reason:'bilibili_public',contextSource:'bilibili-inbox',idempotencyKey:'bili-public:'+pending.requestId});if(!wake.queued)throw Error('公开回复任务等待宿主接纳，将保留批次重试');
   return {id:issue.id,issueId:issue.id};
  }
  return ctx.issues.createComment(c.issueId,pending.body,companyId,{actorUserId:c.userId,clientRequestId:pending.requestId});
 }});
}
function serialized(fn){const next=queue.then(fn);queue=next.catch(()=>{});return next;}
const plugin=definePlugin({
 async setup(context){ctx=context;ctx.jobs.register('receive',()=>serialized(async()=>{
  for(let offset=0;;offset+=100){const companies=await ctx.companies.list({limit:100,offset});for(const c of companies){try{await runCompany(c.id);}catch{ctx.logger.warn('B站收件配置不可用，请在插件设置中核查绑定',{companyId:c.id});}}if(companies.length<100)break;}
 }));},
 async onConfigChanged(){},
 async onApiRequest(input){
  const userId=input.actor.userId??input.actor.actorId;const raw=await ctx.config.get(input.companyId);
  if(!raw.enabled)return {status:200,body:{enabled:false}};
  if(input.actor.actorType!=='user'||userId!==raw.userId)return {status:403,body:{error:'只有绑定用户可以查看或控制此收件箱'}};
  const c=validateConfig(raw);if(c.companyId!==input.companyId)return {status:403,body:{error:'组织不匹配'}};
  if(input.routeKey==='status'){
   const s=await ctx.state.get(key(c));const items=s?.replyPlans?.flatMap(p=>p.items)??[];return {status:200,body:{enabled:true,replyEnabled:!!c.replyEnabled,sent:s?.sent??0,replyWaiting:items.filter(i=>['waiting','ready','sending'].includes(i.status)).length,replyErrors:[...new Set([...items.filter(i=>i.error).map(i=>i.error),...(s?.replyPlans??[]).filter(p=>p.error).map(p=>p.error)])],ownerUid:c.ownerUid,receiverUid:c.receiverUid,agentId:c.agentId,issueId:c.issueId,projectId:c.projectId,dmMinutes:c.dmMinutes,feedMinutes:c.feedMinutes,paused:s?.paused??false,initialized:!!s,lastCheckedAt:s?.lastCheckedAt??null,next:s?.next??null,lastDeliveredAt:s?.lastDeliveredAt??null,delivered:s?.delivered??0,pending:(s?.pending?.count??0)+(s?.pendingQueue??[]).reduce((n,p)=>n+p.count,0),oversized:s?.oversized??[],expiredPlans:(s?.replyPlans??[]).filter(p=>p.items.some(i=>i.status==='expired')).map(p=>({id:p.id,issueId:p.replyIssueId??c.issueId})),lastError:s?.lastError??null}};
  }
  return serialized(async()=>{
   let s=await ctx.state.get(key(c))??initialState(Date.now());
   if(input.routeKey==='pause'){s.paused=true;await ctx.state.set(key(c),s);await ctx.activity.log({companyId:c.companyId,message:'已暂停B站收件',entityType:'project',entityId:c.projectId});}
   else if(input.routeKey==='resume'){s.paused=false;await ctx.state.set(key(c),s);await ctx.activity.log({companyId:c.companyId,message:'已恢复B站收件',entityType:'project',entityId:c.projectId});}
   else if(input.routeKey==='retry-reply'){
    const plan=s.replyPlans?.find(p=>p.id===input.body.planId);if(!plan||!plan.items.some(i=>i.status==='expired'))return {status:400,body:{error:'没有可恢复检查的过期答复'}};
    for(const item of plan.items)if(item.status==='expired')item.status='waiting';plan.createdAt=Date.now();plan.deliveredAt=plan.createdAt;delete plan.error;delete plan.expiredAt;await ctx.state.set(key(c),s);
   }
   else return {status:404,body:{error:'收件操作不存在'}};
   return {status:200,body:{paused:s.paused}};
  });
 }
});
export default plugin;runWorker(plugin,import.meta.url);
