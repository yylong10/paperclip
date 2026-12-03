import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {local} from './paths.mjs';
const require=createRequire(path.join(local.source,'server/package.json'));
const {Server}=await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/server/index.js')));
const {StdioServerTransport}=await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/server/stdio.js')));
const {ListToolsRequestSchema,CallToolRequestSchema}=await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/types.js')));
const base=new URL(process.env.PAPERCLIP_API_URL??'http://invalid');
if(base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.port!==String(local.port))throw Error('仅允许本机Paperclip端点');
base.pathname='/api/';base.search='';base.hash='';
const token=process.env.PAPERCLIP_API_KEY,agentId=process.env.PAPERCLIP_AGENT_ID,companyId=process.env.PAPERCLIP_COMPANY_ID,runId=process.env.PAPERCLIP_RUN_ID;
if(!token||!agentId||!companyId||!runId)throw Error('缺少运行身份，拒绝启动');
async function api(route,method='GET',body){
 const r=await fetch(new URL(route,base),{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{authorization:`Bearer ${token}`,'content-type':'application/json','X-Paperclip-Run-Id':runId},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Error(`Paperclip HTTP ${r.status}`);return r.json();
}
export async function taskAction(args){
 if(args.action==='identity'){const a=await api('agents/me');return {id:a.id,name:a.name,companyId:a.companyId};}
 if(!['read','comment','status','checkout'].includes(args.action))throw Error('不支持的操作');
 if(typeof args.issueId!=='string'||!/^[a-f0-9-]{36}$/i.test(args.issueId))throw Error('需要任务UUID');
 const route='issues/'+args.issueId;
 const issue=await api(route);
 if(issue.companyId!==companyId||issue.assigneeAgentId!==agentId)throw Error('只能处理本组织内分配给自己的任务');
 if(args.action==='read'){
  const [comments,documents,interactions]=await Promise.all([api(route+'/comments'),api(route+'/documents'),api(route+'/interactions')]);
  return {id:issue.id,identifier:issue.identifier,title:issue.title,description:issue.description,status:issue.status,statusVersion:issue.statusVersion,parentId:issue.parentId,blockedBy:issue.blockedBy,executionPolicy:issue.executionPolicy,executionState:issue.executionState,comments:[...comments].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,8),documents,interactions};
 }
 if(args.action==='checkout'){const r=await api(route+'/checkout','POST',{agentId,expectedStatuses:['todo','in_progress','in_review','blocked']});return {id:r.id,status:r.status};}
 if(args.action==='comment'){
  if(typeof args.body!=='string'||!args.body.trim()||args.body.length>16000)throw Error('需要1至16000字符的评论');
  const r=await api(route+'/comments','POST',{body:args.body});return {id:r.id,issueId:args.issueId};
 }
 if(!['in_progress','blocked','done'].includes(args.status))throw Error('仅支持进行中、受阻和完成状态');
 if(typeof args.body!=='string'||!args.body.trim()||args.body.length>16000)throw Error('更新状态须附1至16000字符的交付证据、审查结论或阻塞原因');
 const r=await api(route,'PATCH',{status:args.status,comment:args.body});return {id:r.id,status:r.status,assigneeAgentId:r.assigneeAgentId,executionState:r.executionState};
}
const server=new Server({name:'paperclip-local-tasks',version:'1.0.0'},{capabilities:{tools:{}}});
const policyPath=path.join(local.data,'team-task-policy.json');
let policy=fs.existsSync(policyPath)?JSON.parse(fs.readFileSync(policyPath,'utf8')):null;
const isManager=policy?.managerId===agentId&&policy?.companyId===companyId;
function workPackages(children,parent){
  return children.map(child=>{
   if(typeof child.title!=='string'||!child.title.trim()||child.title.length>200||typeof child.description!=='string'||!child.description.trim()||child.description.length>16000)throw Error('每个工作包须包含标题及范围、修改文件、交付物和验收说明');
   if(!policy.memberIds.includes(child.assigneeAgentId)||child.assigneeAgentId===agentId)throw Error('工作包须分配给已确认的执行岗位，项目经理不兼任');
   if(child.reviewerAgentId&&(!policy.memberIds.includes(child.reviewerAgentId)||child.reviewerAgentId===child.assigneeAgentId))throw Error('审查人须为另一名已确认成员');
   if(child.blockedByIssueIds!==undefined&&(!Array.isArray(child.blockedByIssueIds)||child.blockedByIssueIds.length>12||child.blockedByIssueIds.some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)||id===parent.id)))throw Error('前置任务须为已有任务UUID，不能依赖父任务');
   if(child.readOnly!==true&&(!Array.isArray(child.writePaths)||!child.writePaths.length||child.writePaths.some(p=>typeof p!=='string'||!p.trim())))throw Error('写入任务必须明确writePaths；只读任务设置readOnly=true');
   const owner=parent.responsibleUserId??parent.createdByUserId;
   if(!owner)throw Error('父任务缺少最终验收人，请由用户补充');
   const stages=[];
   if(child.reviewerAgentId)stages.push({type:'review',participants:[{type:'agent',agentId:child.reviewerAgentId}]});
   stages.push({type:'approval',participants:[{type:'user',userId:owner}]});
   return {title:child.title,description:child.description,assigneeAgentId:child.assigneeAgentId,status:child.start===true?'todo':'backlog',blockedByIssueIds:child.blockedByIssueIds??[],blockParentUntilDone:true,executionWorkspaceSettings:{mode:'shared_workspace',sharedWorkspaceConcurrency:'serialize',fileAccess:{readOnly:child.readOnly===true,writePaths:child.writePaths??[]}},executionPolicy:{mode:'normal',commentRequired:true,stages}};
  });
}
async function manageTasks(args){
 policy=JSON.parse(fs.readFileSync(policyPath,'utf8'));if(policy.managerId!==agentId||policy.companyId!==companyId)throw Error('调度授权已变更');
 if(!isManager)throw Error('仅指定项目经理可调度任务');
 if(args.action==='propose_plan'){
  if(typeof args.issueId!=='string'||!/^[a-f0-9-]{36}$/i.test(args.issueId))throw Error('需要父任务UUID');
  const parent=await api('issues/'+args.issueId);
  if(parent.companyId!==companyId||parent.assigneeAgentId!==agentId)throw Error('只能为分配给自己的任务提交计划');
  if(typeof args.description!=='string'||!args.description.trim()||args.description.length>16000)throw Error('计划须为1至16000字符，列明工作包、执行人、范围、交付及验收');
  if(!Array.isArray(args.children)||args.children.length<1||args.children.length>12)throw Error('提交计划必须附1至12个结构化工作包');
  const packages=workPackages(args.children,parent);
  const planBody=args.description+'\n\n## 待确认工作包（执行以此清单为准）\n```paperclip-work-packages\n'+JSON.stringify(packages,null,2)+'\n```';
  const owner=parent.responsibleUserId??parent.createdByUserId;if(!owner)throw Error('缺少用户确认人');
  const docs=await api('issues/'+args.issueId+'/documents');const current=docs.find(d=>d.key==='plan');
  if(current&&args.acceptedPlanRevisionId!==current.latestRevisionId)throw Error('修改计划须提供当前计划版本作为基线，先读取任务文档');
  const doc=await api('issues/'+args.issueId+'/documents/plan','PUT',{title:'协作执行计划',format:'markdown',body:planBody,baseRevisionId:current?.latestRevisionId??null,changeSummary:'项目经理提交待用户确认的协作计划'});
  if(!doc.latestRevisionId)throw Error('计划已保存但版本未知，请在任务页确认，不自动创建工作包');
  return api('issues/'+args.issueId+'/interactions','POST',{kind:'request_confirmation',idempotencyKey:'collaboration-plan:'+doc.latestRevisionId,resolverPolicy:'human_only',addresseeUserId:owner,continuationPolicy:'wake_assignee',payload:{version:1,prompt:'请确认此版本工作计划；确认后项目经理可按该计划创建工作包。',target:{type:'issue_document',key:'plan',issueId:parent.id,revisionId:doc.latestRevisionId},acceptLabel:'批准计划',rejectLabel:'退回修改'}});
 }
 if(args.action==='list'){const rows=await api('companies/'+companyId+'/issues');return rows.slice(0,100).map(i=>({id:i.id,identifier:i.identifier,title:i.title,status:i.status,assigneeAgentId:i.assigneeAgentId}));}
 if(args.action==='decompose'){
  if(typeof args.issueId!=='string'||!/^[a-f0-9-]{36}$/i.test(args.issueId)||typeof args.acceptedPlanRevisionId!=='string'||!/^[a-f0-9-]{36}$/i.test(args.acceptedPlanRevisionId))throw Error('需要父任务UUID及用户已接受的计划版本UUID');
  const parent=await api('issues/'+args.issueId);
  if(parent.companyId!==companyId||parent.assigneeAgentId!==agentId)throw Error('只能分解分配给自己的本组织任务');
  if(!Array.isArray(args.children)||args.children.length<1||args.children.length>12)throw Error('工作包数量须为1至12');
  const children=workPackages(args.children,parent);
  return api('issues/'+args.issueId+'/accepted-plan-decompositions','POST',{acceptedPlanRevisionId:args.acceptedPlanRevisionId,children});
 }
 if(!['create','assign'].includes(args.action))throw Error('不支持的调度操作');
 if(args.assigneeAgentId&&!policy.memberIds.includes(args.assigneeAgentId))throw Error('只能分配给已确认团队成员');
 if(args.action==='create'){
  if(typeof args.title!=='string'||!args.title.trim()||args.title.length>200)throw Error('需要1至200字符的标题');
  if(typeof args.description!=='string'||args.description.length>16000)throw Error('需要不超过16000字符的说明');
  const i=await api('companies/'+companyId+'/issues','POST',{title:args.title,description:args.description,status:'backlog',projectId:policy.projectId,idempotencyKey:'manager-draft:'+agentId+':'+createHash('sha256').update(JSON.stringify([args.title,args.description,args.assigneeAgentId??null,args.requestId??null])).digest('hex'),assigneeAgentId:args.assigneeAgentId??null});
  return {id:i.id,identifier:i.identifier,status:i.status,assigneeAgentId:i.assigneeAgentId};
 }
 if(typeof args.issueId!=='string'||!/^[a-f0-9-]{36}$/i.test(args.issueId)||!args.assigneeAgentId)throw Error('需要任务UUID及执行者');
 const i=await api('issues/'+args.issueId);if(i.companyId!==companyId||i.projectId!==policy.projectId||i.status!=='backlog')throw Error('只能分配本项目待规划任务');
 if(i.parentId){const p=await api('issues/'+i.parentId);if(p.companyId!==companyId||p.assigneeAgentId!==agentId)throw Error('只能调度自己负责的父任务下的工作包');}else if(i.createdByAgentId!==agentId&&i.assigneeAgentId!==agentId)throw Error('只能分配自己创建或负责的待规划任务');
 const updated=await api('issues/'+args.issueId,'PATCH',{assigneeAgentId:args.assigneeAgentId,expectedDraftUpdatedAt:i.updatedAt});return {id:updated.id,identifier:updated.identifier,assigneeAgentId:updated.assigneeAgentId};
}
const ownTool={name:'own_task',description:'连接本机Paperclip：查询身份，读取任务及审查阶段、评论和文档；签出或回填自己的任务。status必须在body附交付证据、审查结论或阻塞原因。done表示提交当前环节，宿主可能转入审查或人工批准；以返回的真实状态为准。使用运行临时令牌，不支持其他任务或外部URL。',inputSchema:{type:'object',properties:{action:{type:'string',enum:['identity','read','checkout','comment','status']},issueId:{type:'string'},body:{type:'string'},status:{type:'string',enum:['in_progress','blocked','done']}},required:['action'],additionalProperties:false}};
const managerTool={name:'manage_tasks',description:'仅项目经理可用：list/create/assign管理待规划任务；propose_plan必须提供description和children，保存完整工作包清单并请用户确认，修改时acceptedPlanRevisionId填写当前文档基线版本；decompose将已接受版本分解为子任务，默认待规划；仅计划明确批准且依赖已建立的独立工作包可设置start=true。新建任务之间的依赖须先待规划创建，在任务页配置后启动。宿主处理幂等、依赖、审查和唤醒。不得把讨论建议作为批准，不得改变已批准工作包范围。',inputSchema:{type:'object',properties:{action:{type:'string',enum:['list','create','assign','propose_plan','decompose']},requestId:{type:'string'},issueId:{type:'string'},title:{type:'string'},description:{type:'string'},assigneeAgentId:{type:'string'},acceptedPlanRevisionId:{type:'string'},children:{type:'array',minItems:1,maxItems:12,items:{type:'object',properties:{title:{type:'string'},description:{type:'string'},assigneeAgentId:{type:'string'},reviewerAgentId:{type:'string'},readOnly:{type:'boolean'},writePaths:{type:'array',maxItems:100,items:{type:'string'}},start:{type:'boolean'},blockedByIssueIds:{type:'array',maxItems:12,items:{type:'string'}}},required:['title','description','assigneeAgentId'],additionalProperties:false}}},required:['action'],additionalProperties:false}};
const growthRoles=["b399d7bd-fb88-4e1a-8e14-d4bf44d14f4d","a63b6126-b3b4-49f5-b960-20e875c86ae5"];
const growthTool={name:'persona_growth',description:'仅管理自己的人格与成长。read读取人格、待反思经历和版本；observe记录有意义的新经历；source回溯经历运行摘要；search按query检索历史认识；reflect提交认识与可选changes提案；review在独立复核任务按proposalId及verdict审查。observe可附本任务description原文quote。不得修改岗位、权限、用户偏好。',inputSchema:{type:'object',properties:{action:{type:'string',enum:['read','observe','source','reflect','search','review']},topic:{type:'string'},kind:{type:'string',enum:['correction','surprise','pattern','interest','question']},reason:{type:'string'},query:{type:'string'},quote:{type:'string'},proposalId:{type:'string'},verdict:{type:'string',enum:['accept','reject']},changes:{type:'array',maxItems:2,items:{type:'object',properties:{id:{type:'string'},text:{type:'string'},experiment:{type:'string'},status:{type:'string',enum:['trial','supported','retired']}},additionalProperties:false}},query:{type:'string'},quote:{type:'string'},proposalId:{type:'string'},verdict:{type:'string',enum:['accept','reject']},changes:{type:'array',maxItems:2,items:{type:'object',properties:{id:{type:'string'},text:{type:'string'},experiment:{type:'string'},status:{type:'string',enum:['trial','supported','retired']}},additionalProperties:false}},sourceRunId:{type:'string'},version:{type:'integer'},evidenceIds:{type:'array',items:{type:'string'}},conclusion:{type:'string'},supersedes:{type:'array',maxItems:3,items:{type:'string'}},persona:{type:'string'}},required:['action'],additionalProperties:false}};
async function growthAction(args){if(!growthRoles.includes(agentId))throw Error('此岗位未启用成长');return api('plugins/local.agent-growth/api/action','POST',{...args,companyId});}
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:[...(isManager?[ownTool,managerTool]:[ownTool]),...(growthRoles.includes(agentId)?[growthTool]:[])]}));
server.setRequestHandler(CallToolRequestSchema,async r=>{
 if(!['own_task','manage_tasks','persona_growth'].includes(r.params.name))throw Error('未知工具');
 try{return {content:[{type:'text',text:JSON.stringify(await (r.params.name==='persona_growth'?growthAction:r.params.name==='own_task'?taskAction:manageTasks)(r.params.arguments??{}))}]};}
 catch(e){return {isError:true,content:[{type:'text',text:e.message}]};}
});
await server.connect(new StdioServerTransport());
