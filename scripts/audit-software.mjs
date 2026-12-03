import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
export function softwareFiles(source){
 source=path.resolve(source);let prefix=[],temporary;
 if(!fs.existsSync(path.join(source,'.git'))){
  temporary=fs.mkdtempSync(path.join(os.tmpdir(),'paperclip-source-index-'));
  const r=spawnSync('git',['init','--bare',temporary],{encoding:'utf8',windowsHide:true});if(r.status!==0)throw Error('需要Git来读取忽略规则');
  prefix=['--git-dir='+temporary,'--work-tree='+source];
 }
 try{
  const r=spawnSync('git',[...prefix,'-c','core.quotepath=false','-c','core.excludesFile='+ (process.platform==='win32'?'NUL':'/dev/null'),'ls-files','--cached','--others','--exclude-standard','-z'],{cwd:source,encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true});
  if(r.status!==0)throw Error('无法枚举Git候选文件');
  const entries=r.stdout.split('\0').filter(Boolean),files=[];
  for(const name of entries){
   const full=path.join(source,name);if(!fs.existsSync(full))continue;
   if(fs.lstatSync(full).isDirectory()&&name.replace(/\/$/,'')==='_local-run/third-party/dsh-bili-whale'&&fs.existsSync(path.join(full,'.git'))){
    // Export vendored working files, never an embedded Git repository or its remote settings.
    const vendor=spawnSync('git',['-C',full,'ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
    if(vendor.status!==0)throw Error('第三方来源清单读取失败');
    files.push(...vendor.stdout.split('\0').filter(Boolean).filter(n=>fs.existsSync(path.join(full,n))).map(n=>path.posix.join(name,n)));
   }else files.push(name);
  }
  return [...new Set(files)].sort();
 }finally{if(temporary&&path.dirname(temporary)===os.tmpdir()&&path.basename(temporary).startsWith('paperclip-source-index-'))fs.rmSync(temporary,{recursive:true});}
}
function knownSecrets(data){
 const result=new Set();
 const visit=(v,k='')=>{if(typeof v==='string'&&v.length>=16&&/^(auth|agent|password|token|cookie|sessdata|bili_jct|access_token|refresh_token)$/i.test(k)){result.add(v);if(k==='cookie')for(const item of v.split(';')){const x=item.slice(item.indexOf('=')+1).trim();if(x.length>=16)result.add(x);}}else if(v&&typeof v==='object')for(const [key,value]of Object.entries(v))visit(value,key);};
 for(const name of ['runtime-secrets.json','local-session.json','bilibili-intelligence/account/credentials.json']){
  const file=path.join(data,name);if(fs.existsSync(file)){try{visit(JSON.parse(fs.readFileSync(file,'utf8')));}catch{throw Error('本机敏感文件无法解析，扫描停止');}}
 }
 return [...result];
}
export function auditSoftware(source,{data=path.join(path.dirname(source),path.basename(source)+'-data'),files=softwareFiles(source)}={}){
 const findings=[],review=[],secrets=knownSecrets(data);let bytes=0;
 const markerFile=path.join(data,'source-audit.local.json');
 const markerConfig=fs.existsSync(markerFile)?JSON.parse(fs.readFileSync(markerFile,'utf8')):{};
 const configuredMarkers=markerConfig.personalMarkers??[];
 if(!Array.isArray(configuredMarkers)||configuredMarkers.some(x=>typeof x!=='string'||x.trim().length<4))throw Error('本机审查标记必须是非空字符串数组');
 const personalMarkers=[process.env.USERPROFILE,...configuredMarkers].filter(Boolean).map(x=>x.toLowerCase().replaceAll('\\','/'));

 const reviewFile=path.join(source,'scripts/source-audit-review.json');
 const approved=fs.existsSync(reviewFile)?JSON.parse(fs.readFileSync(reviewFile,'utf8')):{};
 for(const name of files){
  const file=path.resolve(source,name),rel=path.relative(source,file);
  if(!rel||rel.startsWith('..'+path.sep)||path.isAbsolute(rel))throw Error('候选路径越界');
  const stat=fs.lstatSync(file);
  if(!stat.isFile()){findings.push({file:name,reason:'非普通文件或嵌套仓库，需要先处理'});continue;}
  bytes+=stat.size;
  if(/(^|\/)(node_modules|\.git|_local-review|Temp|paperclip-data)(\/|$)|(^|\/)(paperclip\.local\.json|owner-login\.json|local-session\.json|runtime-secrets\.json|credentials\.json)$|\.before(?:-|$)/i.test(name))findings.push({file:name,reason:'本机资料进入候选清单'});
  if(stat.size>95*1024*1024)findings.push({file:name,reason:'单文件过大，不适合普通GitHub源码仓库'});
  if(!/\.(?:[cm]?[jt]sx?|json|ya?ml|md|txt|toml|ini|ps1|cmd|sh|env|py|rs|lock|pem|key)$|(^|\/)(\.env.*|LICENSE|NOTICE|\.gitignore)$/i.test(name))continue;
  const text=fs.readFileSync(file,'utf8');
  if(secrets.some(secret=>text.includes(secret)))findings.push({file:name,reason:'含当前实例秘密，内容已隐藏'});
  if(personalMarkers.some(marker=>text.toLowerCase().replaceAll('\\','/').includes(marker)))findings.push({file:name,reason:'含本机个人账号或用户路径'});
  const suspicious=/sk-or-v1-[a-f0-9]{64}|gh[pousr]_[A-Za-z0-9]{35,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----(?:\r?\n|\\n)[A-Za-z0-9+/=]{32,}/i.test(text);
  if(suspicious){const entry={file:name,reason:'凭据格式需要审查，内容已隐藏'};
   const verified=approved[name]?.sha256===createHash('sha256').update(fs.readFileSync(file)).digest('hex');
   if(verified)review.push({...entry,reviewed:true,reason:approved[name].reason});
   else if(/(^|\/)(__tests__|tests?|fixtures)(\/|\.)|\.test\./i.test(name))review.push(entry);else findings.push(entry);
  }
 }
 return {files:files.length,bytes,blocked:findings,review,knownSecretFilesChecked:true};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const source=path.resolve(process.env.PAPERCLIP_ROOT||path.join(path.dirname(fileURLToPath(import.meta.url)),'..'));
 const {resolvePaths}=await import('../_local-run/paths.mjs');const local=resolvePaths({source});
 const result=auditSoftware(source,{data:local.data});console.log(JSON.stringify(result,null,2));if(result.blocked.length)process.exitCode=1;
}
