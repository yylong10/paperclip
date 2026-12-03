import {authenticateRun,upstreamEnvironment} from './bridge-security.mjs';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {local} from './paths.mjs';
const require=createRequire(path.join(local.source,'server/package.json'));
const imp=p=>import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/'+p)));
const {Server}=await imp('server/index.js');const {StdioServerTransport}=await imp('server/stdio.js');
const {Client}=await imp('client/index.js');const {StdioClientTransport}=await imp('client/stdio.js');
const {ListToolsRequestSchema,CallToolRequestSchema}=await imp('types.js');
const id=process.env.PAPERCLIP_AGENT_ID;
const policyPath=path.join(local.data,'godot-role-policy.json');
const policy=fs.existsSync(policyPath)?JSON.parse(fs.readFileSync(policyPath,'utf8')):{roles:{},projectRoots:[]};
const role=['review','artist'].includes(policy.roles?.[id])?policy.roles[id]:null;
const read=new Set(['session_manage','editor_state','logs_read','editor_screenshot','api_manage','scene_get_tree','node_get_properties']);
const write=new Set(['material_manage','shader_manage','scene_save','scene_open','project_run','project_manage']);
const server=new Server({name:'godot_project',version:'1.0.0'},{capabilities:{tools:{}}});
let client;let connecting;async function upstream(){await authenticateRun();if(client)return client;if(connecting)return connecting;connecting=(async()=>{const c=new Client({name:'paperclip-godot-role',version:'1.0.0'});const cfg=JSON.parse(fs.readFileSync(path.join(local.data,'godot-upstream.json')));await c.connect(new StdioClientTransport({command:cfg.command,args:cfg.args,env:upstreamEnvironment(process.env,cfg.env)}));client=c;return c;})();try{return await connecting;}finally{connecting=null;}}
server.setRequestHandler(ListToolsRequestSchema,async()=>{if(!role)return {tools:[]};const c=await upstream();const t=await c.listTools();return {tools:t.tools.filter(t=>read.has(t.name)||(role==='artist'&&write.has(t.name)))};});
server.setRequestHandler(CallToolRequestSchema,async({params})=>{if(!role||!read.has(params.name)&&!(role==='artist'&&write.has(params.name)))throw Error('岗位未授权此工具');const c=await upstream();const args=params.arguments??{};
 if(params.name==='session_manage'){if(args.op!=='list')throw Error('仅允许列出Godot会话');const r=await c.callTool(params);return r;}
 const sessions=await c.callTool({name:'session_manage',arguments:{op:'list'}});let data=sessions.structuredContent;if(!data){data=JSON.parse(sessions.content.find(x=>x.type==='text').text);}
 const s=data.sessions?.find(s=>s.session_id===args.session_id);if(!s)throw Error('请先列出会话并明确session_id');
 const project=String(s.project_path??'').replaceAll('\\','/').toLowerCase().replace(/\/$/,'');
 if(!(policy.projectRoots??[]).some(p=>path.resolve(p).replaceAll('\\','/').toLowerCase().replace(/\/$/,'')===project))throw Error('工程不在原型授权范围');
 if(params.name==='project_manage'&&!['stop','settings_get'].includes(args.op))throw Error('禁止修改工程设置');
 return c.callTool(params);
});
await server.connect(new StdioServerTransport());
