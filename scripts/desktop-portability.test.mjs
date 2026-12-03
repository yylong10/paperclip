import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {resolvePaths} from '../_local-run/paths.mjs';import {auditSoftware,softwareFiles} from './audit-software.mjs';
test('relocated source with spaces and Unicode gets an independent sibling data root',()=>{
 const source=path.join(os.tmpdir(),'另一台电脑','Paperclip App');const p=resolvePaths({source,env:{APPDATA:path.join(os.tmpdir(),'App Data')},exists:()=>false});
 assert.equal(p.source,source);assert.equal(p.data,source+'-data');assert.equal(p.codexHome,path.join(p.data,'runtime/codex'));assert.equal(p.dshCli,path.join(os.tmpdir(),'App Data/npm/node_modules/@deepseek-ai/dsh/lib/bin.js'));
});
test('local settings and environment overrides preserve location priority and reject data inside source',()=>{
 const source=path.join(os.tmpdir(),'paperclip-location-test');const p=resolvePaths({source,env:{PAPERCLIP_DATA_ROOT:path.join(os.tmpdir(),'override-data')},exists:()=>true,read:()=>JSON.stringify({dataDir:'../other-data',port:3234})});
 assert.equal(p.data,path.join(os.tmpdir(),'override-data'));assert.equal(p.port,3234);
 assert.throws(()=>resolvePaths({source,env:{},exists:()=>true,read:()=>JSON.stringify({dataDir:'./state'})}),/软件目录之外/);
 assert.throws(()=>resolvePaths({source,env:{},exists:()=>true,read:()=>JSON.stringify({port:70000})}),/端口/);
});
test('candidate enumeration excludes machine files and scanner blocks a known local secret',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'paperclip-audit-test-')),data=root+'-data';
 try{
  fs.mkdirSync(data);fs.writeFileSync(path.join(data,'runtime-secrets.json'),JSON.stringify({auth:'test-only-secret-123456789012345'}));
  fs.writeFileSync(path.join(root,'.gitignore'),'paperclip.local.json\nnode_modules/\n');fs.writeFileSync(path.join(root,'paperclip.local.json'),'{}');fs.writeFileSync(path.join(root,'source.mjs'),'export const ok=true;');
  assert(!softwareFiles(root).includes('paperclip.local.json'));assert.equal(auditSoftware(root,{data}).blocked.length,0);
  fs.writeFileSync(path.join(root,'leak.mjs'),'test-only-secret-123456789012345');assert(auditSoftware(root,{data}).blocked.some(x=>x.file==='leak.mjs'));
  fs.writeFileSync(path.join(data,'source-audit.local.json'),JSON.stringify({personalMarkers:['private-user@example.invalid']}));
  fs.writeFileSync(path.join(root,'note.md'),'PRIVATE-USER@EXAMPLE.INVALID');
  assert(auditSoftware(root,{data}).blocked.some(x=>x.file==='note.md'&&x.reason==='含本机个人账号或用户路径'));
  fs.writeFileSync(path.join(data,'source-audit.local.json'),JSON.stringify({personalMarkers:[1]}));
  assert.throws(()=>auditSoftware(root,{data}),/本机审查标记/);

 }finally{fs.rmSync(root,{recursive:true});fs.rmSync(data,{recursive:true});}
});
