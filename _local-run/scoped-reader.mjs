import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {local} from './paths.mjs';
const requireSdk=createRequire(path.join(local.source,'server/package.json'));
const requireAdapter=createRequire(path.join(local.source,'packages/adapter-utils/package.json'));
const requireSafe=createRequire(requireAdapter.resolve('acpx/runtime'));
const {root}=await import(pathToFileURL(requireSafe.resolve('@openclaw/fs-safe/root')));
const config=JSON.parse(await fs.readFile(path.join(local.data,'secretary-read-scope.json'),'utf8'));
const inside=(base,target)=>{const r=path.relative(base,target);return r===''||(!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r));};
// Resolve only this authenticated agent's currently assigned Skill versions.
// Runtime copies may live outside the project; this grants read access to their
// selected package contents, never to the surrounding data or credential dirs.
async function assignedSkillFile(candidate){
 const id=process.env.PAPERCLIP_AGENT_ID, token=process.env.PAPERCLIP_API_KEY;
 if(!id||!token)return null;
 const headers={authorization:`Bearer ${token}`,'X-Paperclip-Run-Id':process.env.PAPERCLIP_RUN_ID??''};
 const base=local.url+'/api';
 const responses=await Promise.all([fetch(`${base}/agents/${encodeURIComponent(id)}/skills`,{headers,redirect:'error',signal:AbortSignal.timeout(5000)}),fetch(`${base}/agents/me`,{headers,redirect:'error',signal:AbortSignal.timeout(5000)})]);
 if(responses.some(r=>!r.ok))return null;
 const [snapshot,agent]=await Promise.all(responses.map(r=>r.json()));
 if(agent.id!==id)return null;
 const managedRoot=path.resolve(path.join(local.data,'instances/default/skills'),agent.companyId);
 for(const entry of snapshot.entries??[]){
  if(!entry.desired||!entry.sourcePath||!entry.runtimeName||!/^[a-z0-9][a-z0-9._-]*$/i.test(entry.runtimeName))continue;
  const source=path.resolve(entry.sourcePath);
  if(!inside(managedRoot,source))continue;
  const aliases=[source];
  if(agent.adapterType==='codex_local')aliases.push(path.resolve(process.env.CODEX_HOME??local.codexHome,'skills',entry.runtimeName));
  if(agent.adapterType==='gemini_local'&&agent.adapterConfig?.runtimeSkillsDir){
   const baseRoot=path.resolve(agent.adapterConfig.runtimeSkillsDir);
   const rel=path.relative(baseRoot,candidate).split(path.sep);
   if(rel.length>=3&&/^[a-f0-9]{64}$/.test(rel[0]))aliases.push(path.join(baseRoot,rel[0],entry.runtimeName));
  }
  for(const alias of aliases)if(inside(alias,candidate))return {base:source,target:path.resolve(source,path.relative(alias,candidate))};
 }
 return null;
}
export async function readAllowedFile(input){
  if(typeof input.path!=='string'||!path.isAbsolute(input.path))throw Error('必须提供绝对文件路径');
  const candidate=path.resolve(input.path);
  const assigned=await assignedSkillFile(candidate).catch(()=>null);
  // Check lexical scope before touching a caller-supplied filesystem path.
  let base=config.directories.find(p=>inside(path.resolve(p),candidate));
  const exact=config.files.find(p=>path.resolve(p).toLowerCase()===candidate.toLowerCase());
  if(!base&&!exact&&!assigned)throw Error('路径不在读取白名单内，且不属于当前 Agent 已分配的 Skill');
  base=assigned?.base??path.resolve(base??path.dirname(exact));
  // fs-safe refuses escapes through symlinks/junctions and reads only regular files.
  const safe=await root(base,{symlinks:'deny',hardlinks:'deny',maxBytes:1024*1024});
  const content=await safe.readText(assigned?.target??candidate);
  const start=Number.isInteger(input.startLine)&&input.startLine>0?input.startLine:1;
  const limit=Number.isInteger(input.lineCount)&&input.lineCount>0?Math.min(input.lineCount,1000):300;
  const lines=content.split(/\r?\n/);
  return {path:candidate,startLine:start,totalLines:lines.length,text:lines.slice(start-1,start-1+limit).join('\n')};
}
if(process.argv[2]!=='--test-import'){
  const {Server}=await import(pathToFileURL(requireSdk.resolve('@modelcontextprotocol/sdk/server/index.js')));
  const {StdioServerTransport}=await import(pathToFileURL(requireSdk.resolve('@modelcontextprotocol/sdk/server/stdio.js')));
  const {ListToolsRequestSchema,CallToolRequestSchema}=await import(pathToFileURL(requireSdk.resolve('@modelcontextprotocol/sdk/types.js')));
  const server=new Server({name:'secretary-read-scope',version:'1.0.0'},{capabilities:{tools:{}}});
  server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:[{name:'read_allowed_file',description:'只读读取管理员白名单中的文件；不支持写入、执行或范围外访问。',annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},inputSchema:{type:'object',properties:{path:{type:'string'},startLine:{type:'integer',minimum:1},lineCount:{type:'integer',minimum:1,maximum:1000}},required:['path'],additionalProperties:false}}]}));
  server.setRequestHandler(CallToolRequestSchema,async request=>{
    if(request.params.name!=='read_allowed_file')throw Error('未知工具');
    try{return {content:[{type:'text',text:JSON.stringify(await readAllowedFile(request.params.arguments??{}))}]};}
    catch(error){return {isError:true,content:[{type:'text',text:error.message}]};}
  });
  await server.connect(new StdioServerTransport());
}
