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

let active=true,steers=0,retries=0;const roundId='11111111-2222-4333-8444-555555555555';
let corrections=[];
try{const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});await context.addCookies(cookie.split('; ').map(s=>{const i=s.indexOf('=');return{name:s.slice(0,i),value:s.slice(i+1),url:base,httpOnly:true,sameSite:'Lax'};}));
const page=await context.newPage();pageRef=page;page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',async route=>{const req=route.request(),url=req.url();
 if(req.method()==='GET'&&(req.resourceType()==='script'||url.includes('/_plugins/')||url.includes('/_plugin/'))){const res=await route.fetch(),body=await res.text();if(!deployed&&body.includes('TranscriptRegion')){await route.fulfill({response:res,body:candidate,contentType:'text/javascript'});return;}await route.fulfill({response:res});return;}
 if(url.includes('/api/')&&req.method()!=='GET'){
  if(url.endsWith('/steer')){const data=req.postDataJSON();assert.equal(data.body,'用户纠偏草稿');assert.equal(data.mode,'pending');assert(data.idempotencyKey);corrections=[{id:data.idempotencyKey,body:data.body}];steers++;await route.fulfill({json:{round:{}}});return;}
  if(url.endsWith('/retry')){retries++;await route.fulfill({json:{round:{}}});return;}
  await route.fulfill({status:409,json:{error:'test_blocked',message:'禁止发送测试消息'}});return;
 }
 if(url.includes('/api/rooms/')&&req.method()==='GET'){
 const res=await route.fetch(),body=await res.text();let data;try{data=JSON.parse(body);}catch{await route.fulfill({response:res});return;}
 if(url.includes('/rounds')){data.rounds=[{id:roundId,seq:1,mode:'serial',maxConcurrency:1,autoHandoff:false,maxHandoffs:0,initialAgentCount:2,handoffs:[],handoffViews:[],addressedAgentIds:[],createdAt:new Date().toISOString(),startedAt:new Date().toISOString(),status:active?'running':'completed',corrections,turns:[{id:'turn-one',agentName:'秘书',status:active?'running':'finished',outcome:active?null:'failed',cost:{events:0,costCents:0,inputTokens:0,outputTokens:0,cachedInputTokens:0},correctionIds:[]},{id:'turn-two',agentName:'项目经理',status:active?'queued':'finished',outcome:active?null:'posted',cost:{events:0,costCents:0,inputTokens:0,outputTokens:0,cachedInputTokens:0},correctionIds:active?[]:corrections.map(c=>c.id)}]}];}
 else if(data.room){data.room.status='open';data.permissions.canControl=true;}
 await route.fulfill({response:res,json:data});return;
 }await route.continue();});
await page.goto(base+'/CMP/boardroom/f135f95c-540b-436d-a5ff-e32bc4e24dce');const panel=page.locator('.br-controls-panel');await panel.locator('summary').click();await panel.getByLabel('纠偏要求',{exact:true}).fill('用户纠偏草稿');await page.reload();await panel.locator('summary').click();assert.equal(await panel.getByLabel('纠偏要求',{exact:true}).inputValue(),'用户纠偏草稿');
await panel.getByRole('button',{name:'提交纠偏',exact:true}).click();await panel.getByText('用户纠偏草稿',{exact:true}).waitFor();await panel.getByText('秘书：本次请求未纳入',{exact:true}).waitFor();await panel.getByText('项目经理：等待开始时纳入',{exact:true}).waitFor();
await page.screenshot({path:root+'/controls-desktop.png'});assert((await panel.boundingBox()).height<100);await page.setViewportSize({width:430,height:932});await page.screenshot({path:root+'/controls-mobile.png'});
active=false;await page.reload();await panel.locator('summary').click();await panel.getByRole('button',{name:'仅重试此成员',exact:true}).click();assert.equal(steers,1);assert.equal(retries,1);assert.deepEqual(errors,[]);
fs.writeFileSync(root+'/controls-browser-results.json',JSON.stringify({passed:true,draftPersisted:true,deliveryVisible:true,retrySingleMember:true,fixedComposerPreserved:true,mobile:true,noModelCalls:true,pageErrors:errors},null,2));console.log('CONTROLS_UI_PASSED');
}catch(e){console.log(JSON.stringify({errors,body:await pageRef.locator('body').innerText()}));throw e;}finally{await browser.close();}
