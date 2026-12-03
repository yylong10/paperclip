import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {dependency,hostRoot} from './scripts/toolchain.mjs';
const {chromium}=dependency('playwright');
const root=path.dirname(fileURLToPath(import.meta.url)),base=process.env.PAPERCLIP_URL??'http://127.0.0.1:3100';
const cookie=JSON.parse(fs.readFileSync((process.env.PAPERCLIP_DATA_ROOT??path.resolve(hostRoot,'../paperclip-data'))+'/local-session.json')).cookie;
const deployed=process.argv.includes('--deployed');
const candidate=fs.readFileSync(root+'/dist/ui/index.js','utf8');
const browser=await chromium.launch({...(process.env.BOARDROOM_BROWSER?{executablePath:process.env.BOARDROOM_BROWSER}:{channel:'msedge'}),headless:true});
const errors=[];let replaced=0,payload=null,pageRef;const scripts=[];

const taskId='12222222-2222-4222-8222-222222222222',wid='13333333-3333-4333-8333-333333333333',childId='14444444-4444-4444-8444-444444444444';
const wrap={id:wid,roundId:'r',revision:1,draft:{summary:'候选草稿，未获批准',questions:['预算待确认'],tasks:[{id:taskId,title:'候选样本验证',description:'交付对照样本，不发布',suggestedAgentName:'技术美术师'}]}};
let actions=[],review=null,summary=null,quote=null,created=0,branched=0;
try{const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});await context.addCookies(cookie.split('; ').map(s=>{const i=s.indexOf('=');return{name:s.slice(0,i),value:s.slice(i+1),url:base,httpOnly:true,sameSite:'Lax'};}));const page=await context.newPage();pageRef=page;page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',async route=>{const req=route.request(),url=req.url();
 if(req.method()==='GET'&&(req.resourceType()==='script'||url.includes('/_plugins/'))){const res=await route.fetch(),body=await res.text();if(!deployed&&body.includes('TranscriptRegion')){await route.fulfill({response:res,body:candidate,contentType:'text/javascript'});return;}await route.fulfill({response:res});return;}
 if(url.includes('/api/rooms/')&&url.includes('/wrapups')){
  if(req.method()==='PATCH'){const data=req.postDataJSON();assert.equal(data.expectedRevision,wrap.revision);wrap.draft=data.draft;wrap.revision++;await route.fulfill({json:{updated:true}});return;}
  if(req.method()==='POST'){assert.equal(req.postDataJSON().confirmed,true);created++;actions=[{task_id:taskId,issue_id:childId,state:'created'}];await route.fulfill({json:{issueId:childId}});return;}
  await route.fulfill({json:{wrapups:[wrap],actions}});return;
 }
 if(url.includes('/rounds/')&&url.includes('/usage?')){await route.fulfill({json:{totals:{calls:2,costCents:0.5,inputTokens:100,cachedInputTokens:70,outputTokens:20,missingReceipts:1},models:[{agentId:'a',agentName:'秘书',provider:'openai',model:'model-A',calls:1,inputTokens:50,cachedInputTokens:30,outputTokens:10,costCents:0.125,subscriptionEvents:1,unpriced:0},{agentId:'a',agentName:'秘书',provider:'openai',model:'model-B',calls:1,inputTokens:50,cachedInputTokens:40,outputTokens:10,costCents:0.375,subscriptionEvents:0,unpriced:1}]}});return;}
 if(req.method()==='POST'&&url.includes('/api/rooms/')){
  const data=req.postDataJSON();if(url.endsWith('/messages')){if(data.workflowPhase==='review'){review=data;await route.fulfill({json:{round:{}}});return;}if(data.workflowPhase==='wrapup'){summary=data;await route.fulfill({json:{round:{}}});return;}quote=data;await route.fulfill({status:503,json:{error:'blocked',message:'测试发送已拦截'}});return;}
  if(url.endsWith('/branches')){branched++;assert(data.messageId);assert.equal(data.title,'新议题验收');await route.fulfill({json:{room:{id:childId}}});return;}
  await route.fulfill({status:409,json:{error:'blocked'}});return;
 }
 if(url.includes('/api/rooms/')&&req.method()==='GET'&&!url.includes('/messages')&&!url.includes('/rounds')&&!url.includes('/costs')){const res=await route.fetch();let data;try{data=await res.json();}catch{await route.fulfill({response:res});return;}if(data.room){data.room.status='open';data.permissions.canPost=true;data.permissions.canControl=true;}await route.fulfill({response:res,json:data});return;}
 await route.continue();});
await page.goto(base+'/CMP/boardroom/f135f95c-540b-436d-a5ff-e32bc4e24dce');const panel=page.locator('.br-workflow-panel');await panel.locator('summary').click();await panel.getByText('model-A',{exact:false}).waitFor();await panel.getByText('model-B',{exact:false}).waitFor();
const boxes=panel.locator('fieldset input[type=checkbox]');await boxes.nth(0).check();await boxes.nth(1).check();await panel.getByRole('button',{name:'发起交叉评议',exact:true}).click();assert.equal(review.mentions.length,2);assert(review.sourceRoundId);await panel.getByRole('button',{name:'生成收尾与任务草稿',exact:true}).click();assert.equal(summary.mentions.length,1);
await panel.getByRole('button',{name:'编辑草稿',exact:true}).click();await panel.getByLabel('收尾总结',{exact:true}).fill('人工编辑的候选草稿');await panel.getByRole('button',{name:'保存草稿',exact:true}).click();await panel.getByText('人工编辑的候选草稿',{exact:true}).waitFor();
const create=panel.getByRole('button',{name:'确认创建待办',exact:true});assert(await create.isDisabled());await panel.getByRole('checkbox',{name:'确认创建此待办；不代表方案或预算获批',exact:true}).check();await create.click();await panel.getByRole('link',{name:'查看已创建任务',exact:true}).waitFor();assert.equal(created,1);
await page.screenshot({path:root+'/workflow-desktop.png'});assert((await panel.boundingBox()).height<100);await page.setViewportSize({width:430,height:932});await page.screenshot({path:root+'/workflow-mobile.png'});await page.setViewportSize({width:1440,height:1000});await panel.locator('summary').click();
await page.getByRole('button',{name:'引用回复',exact:true}).first().click();await page.locator('.br-quote-banner').waitFor();const messageId=await page.locator('.br-message').first().getAttribute('data-message-id');await page.locator('.br-composer-input').fill('引用验收未发送');await page.reload();await page.locator('.br-quote-banner').waitFor();await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByText('测试发送已拦截',{exact:false}).first().waitFor();assert.equal(quote.replyToMessageId,messageId);
await page.getByRole('button',{name:'另开议题',exact:true}).first().click();await page.getByLabel('分支议题名称',{exact:true}).fill('新议题验收');await page.getByRole('button',{name:'新建议题',exact:true}).click();await page.waitForURL('**/boardroom/'+childId);assert.equal(branched,1);assert.deepEqual(errors,[]);
fs.writeFileSync(root+'/workflow-browser-results.json',JSON.stringify({passed:true,reviewSelection:true,wrapupSelection:true,editableDraft:true,explicitTaskConfirmation:true,quotePersistsReload:true,branchCreation:true,multiModelUsage:true,mobile:true,noModelCalls:true,pageErrors:errors},null,2));console.log('WORKFLOW_UI_PASSED');
}catch(e){await pageRef?.screenshot({path:root+'/workflow-failure.png'});console.log(JSON.stringify({errors,body:await pageRef?.locator('body').innerText()}));throw e;}finally{await browser.close();}
