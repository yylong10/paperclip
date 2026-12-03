import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createAcpxEngineExecutor,sessionCodec} from '../../packages/adapter-utils/src/acpx-engine/index.ts';
import {probeAccount} from './probe.mjs';
import {listDeepSeekSkills,prepareDeepSeekSkills} from './skills.mjs';

const dir=path.dirname(fileURLToPath(import.meta.url));
import {local} from '../paths.mjs';
const cli=local.dshCli;
const models=[{id:'deepseek-flash',label:'DeepSeek-V4.1-Flash'},{id:'deepseek-v4-pro',label:'DeepSeek-V4-Pro'}];
const run=createAcpxEngineExecutor({adapterType:'deepseek_local',moduleDir:dir,packageRootDir:path.resolve(dir,'../..'),resolveBillingIdentity:()=>({provider:'deepseek',biller:'deepseek',billingType:'unknown',preferRequestedModel:true})});

export function buildDeepSeekConfig(config){
  const model=config.model||'deepseek-flash';
  if(!models.some(x=>x.id===model))throw Error('请选择已验证的 DeepSeek 账号模型。');
  // DSH advertises reasoning_effort, not Gemini's thought_level. Keep its high default.
  return {...config,agent:'deepseek',engine:'acp',agentCommand:`"${process.execPath}" "${cli}" --profile acp --patch "${path.join(dir,'paperclip.patch.yml')}"`,model:JSON.stringify(['deepseek-account',model]),sessionModel:JSON.stringify(['deepseek-account',model]),sessionThoughtLevel:undefined,modelReasoningEffort:undefined,reasoningEffort:undefined,thinkingEffort:undefined,effort:undefined,permissionMode:'approve-reads',nonInteractivePermissions:'deny',dangerouslySkipPermissions:false,mode:'oneshot',warmHandleIdleMs:0};
}

export function createServerAdapter(){return {
 type:'deepseek_local',runtimeToolDelivery:'environment',supportsLocalAgentJwt:true,
 supportsInstructionsBundle:true,instructionsPathKey:'instructionsFilePath',requiresMaterializedRuntimeSkills:true,
 acp:{agentId:'deepseek',skillsMode:'ephemeral',prerequisites:{nodeRange:'>=24.11.0'}},
 sessionCodec,supportsToolRefreshOnResume:false,models,
 listSkills:listDeepSeekSkills,syncSkills:listDeepSeekSkills,
 execute:async ctx=>{if(ctx.executionTarget&&ctx.executionTarget.kind!=='local')throw Error('此 DeepSeek 适配器仅配置于本机，不支持远程执行环境。');const prepared=await prepareDeepSeekSkills(ctx.config);try{return await run({...ctx,runtimeMcp:undefined,config:buildDeepSeekConfig({...ctx.config,paperclipSkillSync:false,paperclipRuntimeSkills:[],env:{...ctx.config.env,PAPERCLIP_ROOT:local.source,PAPERCLIP_DATA_ROOT:local.data,PAPERCLIP_DSH_SKILLS_DIR:prepared.directory}})});}finally{await prepared.cleanup();}},
 testEnvironment:async ctx=>{const checks=[];try{await fs.access(cli);buildDeepSeekConfig(ctx.config);await probeAccount(cli,ctx.config.cwd||process.cwd());checks.push({code:'dsh_acp_account_route_ready',level:'info',message:'官方 DSH ACP 握手通过，DeepSeek 账号模型选择已确认。实际模型调用、权限与记忆续接由任务验收验证。'});}catch{checks.push({code:'dsh_setup_failed',level:'error',message:'DSH ACP 握手或账号模型选择失败，请检查本机配置。'});}return {adapterType:'deepseek_local',status:checks.some(c=>c.level==='error')?'fail':'pass',testedAt:new Date().toISOString(),checks};},
 getConfigSchema:()=>({fields:[{key:'model',label:'DeepSeek 账号模型',type:'select',default:'deepseek-flash',options:models.map(m=>({value:m.id,label:m.label}))},{key:'cwd',label:'工作目录',type:'text',required:true},{key:'instructionsFilePath',label:'岗位指令文件',type:'text'},{key:'timeoutSec',label:'执行超时（秒）',type:'number',default:180}]}),
 agentConfigurationDoc:'# DeepSeek Harness 本地适配器\n通过官方 dsh acp 接入已有 DeepSeek 账号。模型选择限制为账号入口，不回退到 API Key。采用共享 ACP 执行引擎，未配置远程运行、浏览插件或定时浏览。账号费用和额度不等同于 API 定价。'
};}
