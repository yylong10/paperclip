import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {softwareFiles,auditSoftware} from './audit-software.mjs';import {resolvePaths} from '../_local-run/paths.mjs';
const source=path.resolve(process.env.PAPERCLIP_ROOT||path.join(path.dirname(fileURLToPath(import.meta.url)),'..')),at=process.argv.indexOf('--out');
if(at<0||!process.argv[at+1])throw Error('用法：node scripts/export-software.mjs --out <软件目录之外的新目录>');
const out=path.resolve(process.argv[at+1]),rel=path.relative(source,out);
if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('导出目录必须在软件目录之外');
if(fs.existsSync(out))throw Error('导出目标已存在，拒绝覆盖');
const files=softwareFiles(source),report=auditSoftware(source,{data:resolvePaths({source}).data,files});
if(report.blocked.length)throw Error('源码扫描未通过，先运行 audit-software.mjs 查看文件名');
fs.mkdirSync(out,{recursive:true});const manifest=[];
for(const name of files){const file=path.join(source,name),dest=path.join(out,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(file,dest);manifest.push({file:name,sha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')});}
fs.writeFileSync(path.join(out,'SOURCE-EXPORT.json'),JSON.stringify({schema:1,createdAt:new Date().toISOString(),files:manifest,accountDataIncluded:false,review:report.review},null,2));
console.log(JSON.stringify({out,files:files.length,bytes:report.bytes,blocked:0,review:report.review.length,dataCopied:false},null,2));
