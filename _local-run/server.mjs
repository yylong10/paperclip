import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import {local} from './paths.mjs';
const {source,data,port}=local;
const priorRunPath=path.join(data,'run.json');
if(fs.existsSync(priorRunPath)) {
 try {
  const prior=JSON.parse(fs.readFileSync(priorRunPath,'utf8'));
  if(prior.supervisorPid!==process.pid) {
   try {process.kill(prior.supervisorPid,0);console.log('Paperclip is already running: http://127.0.0.1:3100');process.exit(0);} catch(error) {if(error.code!=='ESRCH')throw error;}
  }
 } catch(error) {if(error.code!=='ENOENT')console.error('Previous runtime check:',error.message);}
}
const configPath=path.join(data,'instances/default/config.json');
fs.mkdirSync(path.dirname(configPath),{recursive:true});
fs.mkdirSync(path.join(data,'logs'),{recursive:true});
const secretsPath=path.join(data,'runtime-secrets.json');
if(!fs.existsSync(secretsPath)) fs.writeFileSync(secretsPath,JSON.stringify({auth:randomBytes(32).toString('hex'),agent:randomBytes(32).toString('hex')},null,2),{flag:'wx'});
const secrets=JSON.parse(fs.readFileSync(secretsPath,'utf8'));
if(!fs.existsSync(configPath)) fs.writeFileSync(configPath,JSON.stringify({
 $meta:{version:1,updatedAt:new Date().toISOString(),source:'onboard'},
 database:{mode:'embedded-postgres',embeddedPostgresDataDir:path.join(data,'instances/default/db'),embeddedPostgresPort:local.dbPort,backup:{enabled:true,intervalMinutes:60,retentionDays:7,dir:path.join(data,'backups')}},
 logging:{mode:'file',logDir:path.join(data,'logs')},
 server:{deploymentMode:'authenticated',exposure:'private',bind:'loopback',host:'127.0.0.1',port,allowedHostnames:['localhost','127.0.0.1'],serveUi:true},
 auth:{baseUrlMode:'explicit',publicBaseUrl:`http://127.0.0.1:${port}`,disableSignUp:false},
 telemetry:{enabled:false},updates:{checkEnabled:false},
 storage:{provider:'local_disk',localDisk:{baseDir:path.join(data,'storage')}},
 secrets:{provider:'local_encrypted',strictMode:true,localEncrypted:{keyFilePath:path.join(data,'secrets/master.key')}}
},null,2),{flag:'wx'});
const env={};
for(const key of ['SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT','PATH','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','USERNAME','USERDOMAIN','HOMEDRIVE','HOMEPATH','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','http_proxy','https_proxy','all_proxy','no_proxy']) if(process.env[key]) env[key]=process.env[key];
Object.assign(env,{
 PAPERCLIP_HOME:data,PAPERCLIP_CONFIG:configPath,
 PAPERCLIP_LOCAL_QUOTA_CONFIG:path.join(data,'local-quota.json'),
 PAPERCLIP_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1',HEARTBEAT_SCHEDULER_ENABLED:'false',
 PAPERCLIP_MIGRATION_AUTO_APPLY:'true',PAPERCLIP_MIGRATION_PROMPT:'never',
 BETTER_AUTH_SECRET:secrets.auth,PAPERCLIP_AGENT_JWT_SECRET:secrets.agent,
 PAPERCLIP_PUBLIC_URL:`http://127.0.0.1:${port}`,
 CODEX_HOME:local.codexHome,
 PAPERCLIP_ROOT:source,PAPERCLIP_DATA_ROOT:data,PAPERCLIP_CODEX_HOME:local.codexHome,
});
const stopPath=path.join(data,'stop.request');
if(fs.existsSync(stopPath))fs.unlinkSync(stopPath);
const log=fs.openSync(path.join(data,'logs/server.log'),'a');
let child,stopping=false,restartTimer=null;
const failures=[];
function startChild(){
 if(stopping||fs.existsSync(stopPath))return;
 child=spawn(process.execPath,[path.join(source,'server/node_modules/tsx/dist/cli.mjs'),path.join(source,'_local-run/server-entry.mjs')],{cwd:source,env,stdio:['ignore',log,log],windowsHide:true});
 fs.writeFileSync(path.join(data,'run.json'),JSON.stringify({supervisorPid:process.pid,serverPid:child.pid,source,data,port,startedAt:new Date().toISOString()},null,2));
 child.on('error',error=>fs.appendFileSync(path.join(data,'logs/supervisor-error.log'),new Date().toISOString()+' '+error.name+'\n'));
 child.once('close',code=>{
  if(stopping)return;
  if(fs.existsSync(stopPath)){void stop();return;}
  const now=Date.now();while(failures.length&&failures[0]<now-600000)failures.shift();failures.push(now);
  if(failures.length>3){fs.appendFileSync(path.join(data,'logs/supervisor-error.log'),new Date().toISOString()+' 服务连续失败，停止自动恢复，请从托盘重新启动。\n');clearInterval(timer);fs.closeSync(log);process.exitCode=code||1;return;}
  const delay=5000*2**(failures.length-1);
  fs.appendFileSync(path.join(data,'logs/supervisor-error.log'),new Date().toISOString()+' 服务意外退出，'+delay+'ms后恢复。\n');
  restartTimer=setTimeout(()=>{restartTimer=null;startChild();},delay);
 });
}
async function stop(){
 if(stopping)return;stopping=true;
 if(restartTimer){clearTimeout(restartTimer);restartTimer=null;}
 fs.writeFileSync(path.join(data,'server-stop.request'),'stop');
 for(let attempt=0;attempt<60 && child.exitCode===null;attempt++)await new Promise(resolve=>setTimeout(resolve,500));
 const packageDir=fs.readdirSync(path.join(source,'node_modules/.pnpm')).find(n=>n.startsWith('@embedded-postgres+windows-x64@'));
 const pgCtl=packageDir?path.join(source,'node_modules/.pnpm',packageDir,'node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'):null;
 const db=path.join(data,'instances/default/db');
 if(pgCtl&&fs.existsSync(path.join(db,'PG_VERSION')))spawnSync(pgCtl,['stop','-D',db,'-m','fast','-t','10'],{windowsHide:true,stdio:'ignore',timeout:12000});
 if(child.exitCode===null && child.pid)spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
 spawnSync('powershell.exe',['-NoProfile','-File',path.join(source,'_local-run/cleanup-orphan-workers.ps1')],{windowsHide:true,stdio:'ignore',timeout:10000});
 clearInterval(timer);fs.closeSync(log);process.exit(0);
}
const timer=setInterval(()=>{if(fs.existsSync(stopPath))stop();},1000);
process.on('SIGINT',stop);process.on('SIGTERM',stop);
startChild();



