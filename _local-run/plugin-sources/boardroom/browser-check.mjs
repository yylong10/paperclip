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
const memoryFixture=[{id:'11111111-1111-4111-8111-111111111111',sourceMessageId:'22222222-2222-4222-8222-222222222222',authorId:'agent',kind:'model_summary',summary:'候选方案尚未确认，MEMORY-913 应保留。',questions:['动画预算待用户确认'],disagreements:['方案A与B侧重点不同'],pinned:false,resolved:false,dismissed:false,createdAt:'2026-12-03T04:00:00Z'}];
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
 await context.addCookies(cookie.split('; ').map(s=>{const i=s.indexOf('=');return {name:s.slice(0,i),value:s.slice(i+1),url:base,httpOnly:true,sameSite:'Lax'};}));
 const page=await context.newPage();pageRef=page;page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const request=route.request();
  scripts.push(request.url());
  if(request.url().includes('/api/rooms/')&&/\/memory(?:\?|\/)/.test(request.url())){
    if(request.method()==='PATCH')Object.assign(memoryFixture[0],request.postDataJSON());
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(request.method()==='PATCH'?{updated:true}:{entries:memoryFixture,backfillMayRemain:false})});return;
  }
  if(request.url().includes('/messages/22222222-2222-4222-8222-222222222222')){
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({message:{authorName:'秘书',body:'原始提案：MEMORY-913，动画预算尚未确认。'}})});return;
  }
  if(request.method()==='POST'&&request.url().includes('/messages')){
    payload=request.postDataJSON();await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'acceptance_intercepted',message:'验收请求已拦截，未发送给模型'})});return;
  }
  if(request.url().includes('/bridge/stream/')){await route.continue();return;}
  if(request.method()==='GET'&&(/\/_?plugins\//.test(request.url())||request.url().includes('/_plugin'))){
    const response=await route.fetch();const body=await response.text();
    if(body.includes('function ComposerForm(')){replaced++;await route.fulfill({response,body:deployed?body:candidate});return;}
    if(request.url().includes('/rounds?')){
      const data=JSON.parse(body);
      if(data.rounds?.[0])data.rounds[0].handoffViews=[{sourceTurnId:'one',sourceMessageId:memoryFixture[0].sourceMessageId,requestedName:'大肥鱼',fromName:'秘书',targetName:'大肥鱼',question:'核对来源',currentStatus:'posted',reasonText:'成员明确申请补充'},{sourceTurnId:'two',sourceMessageId:memoryFixture[0].sourceMessageId,requestedName:'首架',fromName:'大肥鱼',targetName:'首架',question:'继续检查',currentStatus:'skipped',reasonText:'已达到本轮追加次数上限'}];
      await route.fulfill({response,json:data});return;
    }
    if(request.url().includes('/api/rooms/')&&!request.url().includes('/messages')&&!request.url().includes('/rounds')&&!request.url().includes('/costs')){
      try{const detail=JSON.parse(body);if(detail.room&&detail.permissions){detail.room.status='open';detail.permissions.canPost=true;detail.permissions.canControl=true;await route.fulfill({response,json:detail});return;}}catch{}
    }
    await route.fulfill({response});return;
  }
  await route.continue();
 });
 await page.goto(base+'/CMP/boardroom/f135f95c-540b-436d-a5ff-e32bc4e24dce');
 const mode=page.getByLabel('讨论方式',{exact:true});
 await mode.waitFor({timeout:25000});assert(replaced>0);
  const panel=page.locator('.br-context-panel:not(.br-controls-panel):not(.br-workflow-panel)');
  await panel.locator('summary').click();
  await panel.getByText('模型归纳 · 未确认',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'置顶',exact:true}).click();await panel.getByRole('button',{name:'取消置顶',exact:true}).waitFor();
  await panel.getByRole('button',{name:'标为已处理',exact:true}).click();await panel.getByRole('button',{name:'恢复待处理',exact:true}).waitFor();
  await panel.getByRole('button',{name:'查看来源',exact:true}).click();await panel.getByRole('region',{name:'来源消息'}).getByText('原始提案：MEMORY-913，动画预算尚未确认。',{exact:false}).waitFor();
  await panel.getByRole('button',{name:'关闭原文',exact:true}).click();
  await panel.getByRole('button',{name:'移出工作记忆',exact:true}).click();await panel.getByText('尚无工作记忆，消息发送后自动整理。',{exact:true}).waitFor();
  await panel.getByRole('checkbox',{name:'显示已移出条目',exact:true}).check();await panel.getByRole('button',{name:'恢复记忆',exact:true}).click();await panel.getByRole('button',{name:'移出工作记忆',exact:true}).waitFor();
  await panel.getByText('秘书 → 大肥鱼',{exact:true}).waitFor();await panel.getByText('已达到本轮追加次数上限',{exact:true}).waitFor();
  assert((await panel.boundingBox()).height<100,'Opened memory panel must not push the composer out of its fixed layout');
  await page.screenshot({path:root+'/memory-panel-desktop.png',fullPage:false});
  await panel.locator('summary').click();
 await mode.selectOption('parallel');await page.getByLabel('同时回复人数',{exact:true}).selectOption('3');
 await page.getByRole('checkbox',{name:'自动交接',exact:true}).check();await page.getByLabel('自动交接上限',{exact:true}).selectOption('2');
 const textarea=page.locator('textarea').first();await textarea.fill('并行控件验收草稿（未发送）');
 await page.reload();await mode.waitFor({timeout:20000});
 assert.equal(await mode.inputValue(),'parallel');assert.equal(await page.getByLabel('同时回复人数',{exact:true}).inputValue(),'3');assert.equal(await textarea.inputValue(),'并行控件验收草稿（未发送）');
 assert(await page.getByRole('checkbox',{name:'自动交接',exact:true}).isChecked());
 await page.screenshot({path:root+'/routing-desktop.png',fullPage:false});
 const all=page.getByRole('checkbox',{name:'请所有成员回复',exact:false});
 await all.check();await page.getByRole('button',{name:'发送',exact:true}).click();
 await page.getByText('验收请求已拦截，未发送给模型',{exact:false}).first().waitFor({timeout:10000});
 assert(payload&&payload.mode==='parallel'&&payload.maxConcurrency===3&&payload.autoHandoff===true&&payload.maxHandoffs===2);
 await page.setViewportSize({width:430,height:932});
  await mode.scrollIntoViewIfNeeded();
 await page.screenshot({path:root+'/routing-mobile.png',fullPage:false});
 assert(await mode.isVisible());
 assert.deepEqual(errors,[]);
 const report={passed:true,deployedBundleVerified:deployed,candidateIntercepted:!deployed&&replaced>0,memoryPanel:true,memoryActionsAndSource:true,handoffStatusAndReasons:true,desktopControls:true,mobileControlsVisible:true,draftAndOptionsSurviveReload:true,requestOptionsVerified:true,noMessageSent:true,noModelCalls:true,pageErrors:errors};
 fs.writeFileSync(root+(deployed?'/browser-deployed-results.json':'/browser-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(error){console.log(JSON.stringify({url:pageRef?.url(),body:(await pageRef?.locator('body').innerText())?.slice(0,2200),scripts,errors,replaced}));await pageRef?.screenshot({path:root+'/browser-failure.png'});throw error;}finally{await browser.close();}
