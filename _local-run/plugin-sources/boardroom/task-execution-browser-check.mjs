import fs from 'node:fs';
import assert from 'node:assert/strict';
import {dependency,root,hostRoot} from './scripts/toolchain.mjs';
const {chromium}=dependency('playwright');
const base='http://127.0.0.1:3100',company='dec9468e-43c0-4475-baab-156e1288a6c7',room='f135f95c-540b-436d-a5ff-e32bc4e24dce',issueId='11111111-1111-4111-8111-111111111111';
const cookie=JSON.parse(fs.readFileSync(hostRoot+'/../paperclip-data/local-session.json')).cookie;
const candidate=fs.readFileSync(root+'/dist/ui/index.js','utf8');
const browser=await chromium.launch({channel:'msedge',headless:true});
let submitted,paused=false;let fixturePolicy=null,fixtureAssignee=null;const writes=[];const errors=[];
try {
const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
await context.addCookies(cookie.split(';').map(x=>{const i=x.indexOf('=');return{name:x.slice(0,i).trim(),value:x.slice(i+1).trim(),url:base};}));
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET' && (/\/_?plugins\//.test(url.pathname)||url.pathname.includes('/_plugin')) && !url.pathname.includes('/api/')){const res=await route.fetch(),body=await res.text();if(body.includes('function ComposerForm(')){await route.fulfill({response:res,body:candidate,contentType:'text/javascript'});return;}await route.fulfill({response:res});return;}
 if(url.pathname===`/api/issues/${issueId}`){if(req.method()==='PATCH'){submitted=req.postDataJSON();writes.push(submitted);fixturePolicy=submitted.executionPolicy??fixturePolicy;fixtureAssignee=submitted.assigneeAgentId??fixtureAssignee;await route.fulfill({json:{id:issueId,status:submitted.status??'backlog',statusVersion:0,updatedAt:"2026-12-03T00:00:00.000Z",assigneeAgentId:fixtureAssignee}});return;}await route.fulfill({json:{id:issueId,companyId:company,title:'协作夹具',status:writes.some(w=>w.status==='todo')?'todo':'backlog',statusVersion:0,updatedAt:"2026-12-03T00:00:00.000Z",description:'原始请求',executionPolicy:fixturePolicy}});return;}
 if(url.pathname===`/api/issues/${issueId}/diagnostics/subtree`){await route.fulfill({json:{nodes:[],truncated:false}});return;}
 if(url.pathname===`/api/issues/${issueId}/comments`){await route.fulfill({json:[{id:'c',body:'执行证据夹具',createdAt:new Date().toISOString()}]});return;}
 if(url.pathname===`/api/issues/${issueId}/tree-control/state`){await route.fulfill({json:{activePauseHold:paused?{holdId:'hold',rootIssueId:issueId,reason:'测试暂停'}:null}});return;}
 if(url.pathname===`/api/issues/${issueId}/tree-control/preview`){await route.fulfill({json:{totals:{affectedIssues:2,activeRuns:1,queuedRuns:0},warnings:[]}});return;}
 if(url.pathname===`/api/issues/${issueId}/tree-holds`){assert.equal(req.postDataJSON().mode,'pause');paused=true;await route.fulfill({json:{}});return;}
 if(url.pathname===`/api/issues/${issueId}/tree-holds/hold/release`){assert.equal(req.postDataJSON().metadata.wakeAgents,true);paused=false;await route.fulfill({json:{}});return;}
 if(url.pathname.endsWith('/rooms/'+room)&&req.method()==='GET'){const res=await route.fetch(),data=await res.json();data.permissions.canControl=true;data.workLinks=[{id:'link',companyId:company,roomId:room,issueId,relation:'created',createdAt:new Date().toISOString(),byUserId:'test',issue:{id:issueId,title:'协作夹具',status:writes.some(w=>w.status==='todo')?'todo':'backlog',identifier:'TEST-1'}}];await route.fulfill({response:res,json:data});return;}
 if(req.method()!=='GET'&&url.pathname.startsWith('/api/')){await route.fulfill({status:409,json:{error:'测试拦截未声明写操作'}});return;}
 await route.continue();
});
await page.goto(base+'/CMP/boardroom/'+room);
await page.getByText('任务与讨论详情',{exact:true}).click();
await page.getByRole('button',{name:'任务协作与回执',exact:true}).click();
await page.getByRole('button',{name:'配置并确认执行',exact:true}).click();
await page.locator('.br-task-execution form select').first().selectOption({index:1});
for(const label of ['工作范围','交付物','验收要求','允许修改的文件或目录（每行一项）'])await page.getByLabel(label,{exact:true}).fill('只读验收夹具');
await page.getByRole('button',{name:'批准范围并交给执行人',exact:true}).click();
await page.getByRole('button',{name:'暂停关联工作…',exact:true}).click();
await page.getByRole('button',{name:'确认暂停任务树',exact:true}).click();
await page.getByRole('button',{name:'恢复关联工作…',exact:true}).click();
await page.getByRole('button',{name:'确认恢复任务树',exact:true}).click();
await page.getByText('最近任务回执（1）',{exact:true}).click();await page.getByText('执行证据夹具',{exact:true}).waitFor();
assert.equal(submitted.status,'todo');assert.equal(fixturePolicy.stages.at(-1).type,'approval');assert.equal(submitted.expectedDraftUpdatedAt,"2026-12-03T00:00:00.000Z");assert.equal(writes.length,1);
await page.setViewportSize({width:430,height:900});assert(await page.getByRole('button',{name:'暂停关联工作…',exact:true}).isVisible());
assert.deepEqual(errors,[]);fs.writeFileSync(root+'/task-execution-browser-results.json',JSON.stringify({passed:true,nativeTaskRequest:true,pausePreviewAndResume:true,receipts:true,mobile:true,noModelCalls:true},null,2));
console.log('TASK_EXECUTION_UI_PASSED');
}finally{await browser.close();}
