import {spawn} from 'node:child_process';
export async function probeAccount(cli,cwd){
 const proc=spawn(process.execPath,[cli,'acp'],{cwd,windowsHide:true,stdio:['pipe','pipe','pipe']});
 const waiting=new Map();let seq=0,buf='';proc.stderr.resume();
 const deadline=setTimeout(()=>{for(const p of waiting.values())p.reject(Error('DSH ACP 握手超时'));waiting.clear();proc.kill();},15000);
 proc.on('error',()=>{for(const p of waiting.values())p.reject(Error('DSH ACP 无法启动'));waiting.clear();});
 proc.on('exit',()=>{for(const p of waiting.values())p.reject(Error('DSH ACP 提前退出'));waiting.clear();});
 proc.stdout.on('data',chunk=>{buf+=chunk;let i;while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i);buf=buf.slice(i+1);let m;try{m=JSON.parse(line);}catch{continue;}if(m.method&&m.id!=null)proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{outcome:{outcome:'cancelled'}}})+'\n');else if(waiting.has(m.id)){const p=waiting.get(m.id);waiting.delete(m.id);m.error?p.reject(Error('DSH ACP 协议请求失败')):p.resolve(m.result);}}});
 const call=(method,params)=>new Promise((resolve,reject)=>{const id=++seq;waiting.set(id,{resolve,reject});proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');});
 try{
  const init=await call('initialize',{protocolVersion:1,clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false},clientInfo:{name:'paperclip-dsh-verification',version:'1.0'}});
  if(init.agentInfo?.name!=='deepseek-harness-acp')throw Error('ACP 服务不是预期的官方 DSH');
  const s=await call('session/new',{cwd,mcpServers:[]});
  const value=JSON.stringify(['deepseek-account','deepseek-flash']);
  const selected=await call('session/set_config_option',{sessionId:s.sessionId,configId:'model',value});
  if(!selected.configOptions?.some(o=>o.id==='model'&&o.currentValue===value))throw Error('未确认 DeepSeek 账号路由');
  await call('session/close',{sessionId:s.sessionId});
  return true;
 }finally{clearTimeout(deadline);proc.stdin.end();proc.kill();}
}
