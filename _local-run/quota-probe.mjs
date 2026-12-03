import fs from 'node:fs';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import path from 'node:path';
import {local} from './paths.mjs';
const configPath=path.join(local.data,'quota-probe.local.json');
const cfg=fs.existsSync(configPath)?JSON.parse(fs.readFileSync(configPath,'utf8')):{};
const run=promisify(execFile);
const pct=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100?v:null;
const iso=v=>v!=null&&Number.isFinite(new Date(v).getTime())?new Date(v).toISOString():null;
function row(label,remainingPercent=null,resetsAt=null,value=null){return {label,remainingPercent,resetsAt,value};}
async function codex(){
 const child=spawn(cfg.codexCommand,['-s','read-only','-a','on-request','app-server'],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,CODEX_HOME:cfg.codexHome}});
 let buffer='',id=0;const pending=new Map();let failed=false;
 const fail=()=>{failed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CLI不可用'));}pending.clear();};
 child.on('error',fail);child.on('exit',fail);child.stdin.on('error',fail);child.stderr.resume();
 child.stdout.setEncoding('utf8');child.stdout.on('data',text=>{buffer+=text;if(buffer.length>262144){fail();child.kill();return;}let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);try{const msg=JSON.parse(line),p=pending.get(msg.id);if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(Error('额度读取失败')):p.resolve(msg.result);}}catch{}}});
 const request=(method,params={})=>new Promise((resolve,reject)=>{if(failed)return reject(Error('CLI不可用'));const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(Error('额度读取超时'));},12000);pending.set(key,{resolve,reject,timer});child.stdin.write(JSON.stringify({id:key,method,params})+'\n');});
 try{
 await request('initialize',{clientInfo:{name:'paperclip-quota',version:'1.0.0'},capabilities:{}});child.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n');
 const data=await request('account/rateLimits/read');const windows=[];const limits={...(data.rateLimits?{[data.rateLimits.limitId??'codex']:data.rateLimits}:{}),...data.rateLimitsByLimitId};
 for(const [key,l] of Object.entries(limits)){for(const [kind,w]of [['primary',l.primary],['secondary',l.secondary]]){if(!w)continue;const minutes=w.windowDurationMins;const label=minutes===300?'5 小时':minutes===10080?'每周':minutes?`${minutes} 分钟`:kind==='primary'?'主要窗口':'次要窗口';windows.push(row((key==='codex'?'':`${l.limitName??key} · `)+label,pct(w.usedPercent)===null?null:100-w.usedPercent,typeof w.resetsAt==='number'?iso(w.resetsAt*1000):null));}}
 return {source:'Codex 官方 CLI · account/rateLimits/read',windows,note:'同一账号的手动使用及多个 Agent 共用额度。'};
 }finally{child.stdin.end();child.kill();}
}
async function agy(){
 const {stdout}=await run(cfg.agyCommand,['--print','/usage','--output-format','json','--print-timeout','15s'],{windowsHide:true,timeout:20000,maxBuffer:262144,cwd:cfg.probeCwd});
 const data=JSON.parse(stdout);if(data.command?.name!=='usage'||!Array.isArray(data.command.data?.groups))throw Error('额度响应格式未识别');
 const windows=[];for(const group of data.command.data.groups){const name=group.name==='Gemini Models'?'Gemini':group.name==='Claude and GPT models'?'Claude / 第三方模型':group.name;for(const b of group.buckets??[]){windows.push(row(`${name} · ${b.window==='weekly'?'每周':b.window==='5h'?'5 小时':b.name}`,pct(typeof b.remaining_fraction==='number'?b.remaining_fraction*100:null),iso(b.reset_time)));}}
 return {source:'Antigravity 官方 CLI · /usage',windows,note:'各模型组分别共享窗口；剩余百分比不是 Token 余额。超额消费设置请在官方客户端查看。'};
}
async function deepseek(){
 const require=createRequire(cfg.dshPackage);const yaml=require('yaml');const store=yaml.parse(fs.readFileSync(cfg.dshCredentials,'utf8'));
 const grant=store.records?.['deepseek-account-platform/default'];const p=grant?.payload;if(grant?.kind!=='grant'||p?.issuer!=='https://platform.deepseek.com'||typeof p.token!=='string')throw Error('请先在 DSH 登录 DeepSeek 账号');
 const res=await fetch('https://platform.deepseek.com/api/v0/users/get_user_summary',{headers:{'x-dsh-auth-token':p.token},signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!res.ok){await res.body?.cancel();throw Error(res.status===401?'DSH 登录已过期，请重新登录':'DeepSeek 余额暂时不可用');}
 const reader=res.body.getReader();let size=0;const chunks=[];try{while(true){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>65536)throw Error('响应过大');chunks.push(x.value);}}finally{await reader.cancel();}
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(data.code!==0||data.data?.biz_code!==0)throw Error('DeepSeek 余额暂时不可用');
 const payload=data.data.biz_data;if(!Array.isArray(payload.normal_wallets)||!Array.isArray(payload.bonus_wallets))throw Error('余额响应格式未识别');
 const windows=[row('模型使用额度',null,null,'未知')];for(const [label,list]of [['充值余额',payload.normal_wallets],['赠送余额',payload.bonus_wallets]])for(const w of list){if(!['CNY','USD'].includes(w.currency)||!Number.isFinite(Number(w.balance)))throw Error('余额响应格式未识别');windows.push(row(label,null,null,`${w.currency} ${new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:4}).format(Number(w.balance))}`));}
 return {source:'DeepSeek 官方账号余额接口（与 DSH 相同）',windows,note:'钱包余额不是模型限额。当前未取得模型额度总量、剩余比例或重置时间，显示未知。'};
}
try{const probe={codex,agy,deepseek}[process.argv[2]];if(!probe)throw Error('未配置额度来源');const result=await probe();console.log(JSON.stringify({...result,status:result.windows.length?'ok':'unknown',checkedAt:new Date().toISOString()}));}
catch{console.log(JSON.stringify({status:'error',source:({codex:'Codex 官方 CLI',agy:'Antigravity 官方 CLI',deepseek:'DeepSeek 官方账号余额接口'})[process.argv[2]]??'未知',windows:[],checkedAt:new Date().toISOString(),note:'暂时无法读取，请确认官方客户端已登录且网络正常，再重试。此状态不表示额度为零。'}));}
