import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);const parser=require('../../node_modules/.pnpm/@babel+parser@7.29.8/node_modules/@babel/parser');
export function localizeSource(code,filename,catalog){
 const ast=parser.parse(code,{sourceType:'module',plugins:['typescript',...(filename.endsWith('.tsx')?['jsx']:[])]});const edits=[];const seen=new Set();
 const attributes=new Set(['title','placeholder','aria-label','label','description','emptyMessage','emptyTitle','emptyDescription','loadingMessage','buttonLabel','confirmLabel','cancelLabel','tooltip','helperText','searchPlaceholder','action','emptyText','loadingText','submitLabel','buttonText']);
 const fields=new Set(['label','title','description','emptyTitle','emptyDescription','message','placeholder','actionLabel','confirmText','cancelText']);
 function replace(n,text,jsx=false,attribute=false){const key=text.replace(/\s+/g,' ').trim();if(!Object.hasOwn(catalog,key)||seen.has(n.start))return;seen.add(n.start);let value=`__uiText(${JSON.stringify(key)})`;if(jsx){const lines=text.replace(/\r/g,'').split('\n');const leading=lines[0]?.startsWith(' ')?'{" "}':'';const trailing=lines.at(-1)?.endsWith(' ')?'{" "}':'';value=leading+'{'+value+'}'+trailing;}if(attribute)value='{'+value+'}';edits.push({start:n.start,end:n.end,value,key});}
 function expression(n){if(!n)return;if(n.type==='StringLiteral')replace(n,n.value);else if(n.type==='ConditionalExpression'){expression(n.consequent);expression(n.alternate);}else if(n.type==='LogicalExpression')expression(n.right);}
 function visit(n,parent){if(!n||typeof n!=='object')return;
  if(n.type==='AssignmentPattern'&&n.left?.type==='Identifier'&&attributes.has(n.left.name)&&n.right?.type==='StringLiteral')replace(n.right,n.right.value);
  if(n.type==='JSXText')replace(n,n.value,true);
  if(n.type==='JSXAttribute'&&attributes.has(n.name.name)&&n.value?.type==='StringLiteral')replace(n.value,n.value.value,false,true);
  if(n.type==='JSXExpressionContainer'&&(parent?.type!=='JSXAttribute'||attributes.has(parent.name.name)))expression(n.expression);
  if(n.type==='ObjectProperty'&&!n.computed&&fields.has(n.key.name??n.key.value)&&n.value?.type==='StringLiteral')replace(n.value,n.value.value);
  for(const[k,v]of Object.entries(n)){if(['loc','comments','tokens','extra'].includes(k))continue;if(Array.isArray(v))v.forEach(x=>visit(x,n));else if(v&&typeof v==='object')visit(v,n);}
 }visit(ast,null);
 if(!edits.length)return{code,count:0,keys:[]};
 for(const e of edits.sort((a,b)=>b.start-a.start))code=code.slice(0,e.start)+e.value+code.slice(e.end);
 if(!code.includes('uiText as __uiText'))code='import { uiText as __uiText } from "@/i18n/ui-text";\n'+code;
 parser.parse(code,{sourceType:'module',plugins:['typescript',...(filename.endsWith('.tsx')?['jsx']:[])]});
 return{code,count:edits.length,keys:[...new Set(edits.map(x=>x.key))]};
}
if(process.argv.includes('--apply')){
 const root='D:/Project/paperclip/ui/src',backup='D:/Project/paperclip/_local-review/localization-originals';const catalog=JSON.parse(fs.readFileSync(root+'/i18n/catalogs/zh-CN-ui.json','utf8'));const report=[];
 function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory()){if(!['i18n','fixtures','__fixtures__','__tests__'].includes(e.name))walk(p);continue;}if(!/\.tsx?$/.test(e.name)||/\.(test|stories|spec)\./.test(e.name))continue;const old=fs.readFileSync(p,'utf8');const result=localizeSource(old,p,catalog);if(!result.count)continue;const rel=path.relative(root,p),dest=path.join(backup,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});if(!fs.existsSync(dest))fs.writeFileSync(dest,old);fs.writeFileSync(p,result.code);report.push({file:rel,count:result.count,keys:result.keys});}}
 walk(root);fs.writeFileSync('D:/Project/paperclip/_local-review/localization-changes.json',JSON.stringify(report,null,2));console.log(JSON.stringify({files:report.length,localizedOccurrences:report.reduce((s,x)=>s+x.count,0)}));
}
