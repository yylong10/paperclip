import {local} from './paths.mjs';
export async function authenticateRun(env=process.env,fetcher=fetch){
 const base=new URL(env.PAPERCLIP_API_URL??'http://invalid');
 if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||base.port!==String(local.port)||base.username||base.password)throw Error('仅允许本机Paperclip端点');
 if(!env.PAPERCLIP_API_KEY||!env.PAPERCLIP_RUN_ID||!env.PAPERCLIP_AGENT_ID||!env.PAPERCLIP_COMPANY_ID)throw Error('缺少运行身份');
 const response=await fetcher(new URL('/api/agents/me',base),{headers:{authorization:`Bearer ${env.PAPERCLIP_API_KEY}`,'X-Paperclip-Run-Id':env.PAPERCLIP_RUN_ID},redirect:'error',signal:AbortSignal.timeout(5000)});
 if(!response.ok)throw Error('运行身份校验失败');const me=await response.json();
 if(me?.id!==env.PAPERCLIP_AGENT_ID||me.companyId!==env.PAPERCLIP_COMPANY_ID)throw Error('运行身份不匹配');return me;
}
export function upstreamEnvironment(env,configured={}){
 const system=new Set(['path','systemroot','windir','comspec','pathext','temp','tmp','userprofile','localappdata','appdata','programfiles','programfiles(x86)','programdata','homedrive','homepath']);
 const result=Object.fromEntries(Object.entries(env).filter(([k,v])=>system.has(k.toLowerCase())&&typeof v==='string'));
 for(const[k,v]of Object.entries(configured))if(!/^paperclip_/i.test(k)&&!/(?:token|password|secret|api.?key|cookie|authorization)/i.test(k)&&typeof v==='string')result[k]=v;
 return result;
}
