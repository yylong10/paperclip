import {dependency} from './scripts/toolchain.mjs';
const postgres=dependency('postgres');
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import * as api from './dist/test-api.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const sql=postgres({host:'127.0.0.1',port:54339,database:'paperclip',username:'paperclip',password:'paperclip',max:1});
let report;
try {
  await sql.begin(async tx=>{
    const namespace='boardroom_check_'+randomUUID().replaceAll('-','');
    await tx.unsafe(`CREATE SCHEMA ${namespace}`);
    // Real plugin migrations and FKs, in a transaction that is always rolled back.
    for(const f of ['001_boardroom.sql','002_turn_host_pending.sql']) {
      const text=fs.readFileSync(root+'/migrations/'+f,'utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace);
      await tx.unsafe(text);
    }
    await tx.unsafe(fs.readFileSync(root+'/migrations/003_discussion_routing.sql','utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace));
    await tx.unsafe(fs.readFileSync(root+'/migrations/004_discussion_memory.sql','utf8').replaceAll('plugin_boardroom_79f8e138fc',namespace));
    const company=(await tx`SELECT id FROM public.companies LIMIT 1`)[0].id;
    const agents=(await tx`SELECT id FROM public.agents WHERE company_id=${company} LIMIT 2`).map(r=>r.id);
    assert(agents.length===2);
    // The host binds JSON-array parameters as text via Drizzle. Mirror that
    // boundary rather than postgres-js's direct JSONB string serializer.
    const params=(q,p)=>p.map((v,i)=>new RegExp('\\$'+(i+1)+'::jsonb').test(q)?tx.typed(v,25):v);
    const db={namespace,query:async(q,p=[])=>tx.unsafe(q,params(q,p)),execute:async(q,p=[])=>({rowCount:(await tx.unsafe(q,params(q,p))).count})};
    const prompts=[],sessions=[],closed=[];
    const ctx={db,logger:{warn(){},error(){},info(){}},streams:{open(){},emit(){}},activity:{log:async()=>{}},agents:{get:async(id)=>({id,companyId:company,name:'测试角色',role:'engineer'}),list:async()=>[],sessions:{create:async()=>({sessionId:randomUUID()}),close:async id=>closed.push(id),sendMessage:async(id,c,options)=>{sessions.push(id);prompts.push(options.prompt);return{runId:randomUUID()};}}}};
    const room=await api.db.insertRoom(db,company,{title:'事务验收',topic:'上下文衔接',ownerUserId:'test-user',projectId:null,maxTotalTurns:40});
    await api.db.insertParticipant(db,company,{roomId:room.id,agentId:agents[0],addedByUserId:'test-user'});
    await api.db.setRoomDecision(db,company,room.id,{markdown:'固定结论：不能丢失',byUserId:'test-user'});
    // Helpers mirror the plugin's public start/settle paths, without calling any model.
    const run=async(user,text)=>{
      const trigger=await api.db.insertMessage(db,company,{roomId:room.id,authorKind:'user',authorId:user,body:text});
      const fresh=await api.db.getRoom(db,company,room.id);
      const r=await api.startRound(ctx,{room:fresh,startedByUserId:user,triggerMessage:trigger,agentIds:[agents[0]],askAll:false});
      const t=(await api.db.listTurns(db,company,r.id))[0];
      const views=await api.toRoundViews(ctx,company,room.id,[r]);
      assert.equal(views[0].turns[0].status,'running');
      await api.settleTurn(ctx,company,t.id,{outcome:'posted',text:'完整验收回复',runId:t.runId});
      // Replay must not publish a duplicate or close the reusable session.
      await api.settleTurn(ctx,company,t.id,{outcome:'posted',text:'重复回调',runId:t.runId});
      return t;
    };
    const first=await run('test-user','当前问题'+'.'.repeat(13000));
    assert(prompts[0].includes('固定结论：不能丢失'));assert(prompts[0].includes('当前问题'));
    const second=await run('test-user','第二轮');
    assert.equal(first.sessionId,second.sessionId);
    const other=await run('another-user','隔离测试');assert.notEqual(other.sessionId,first.sessionId);
    assert.equal(closed.length,0);
    const messages=await api.db.listMessages(db,company,room.id);
    assert.equal(messages.filter(m=>m.authorKind==='agent').length,3);
    // Cross-room, cross-agent, and cross-company lookups return no mapping.
    const base={companyId:company,roomId:room.id,startedByUserId:'test-user',seq:99};
    assert.equal(await api.previousSession(ctx,{...base,roomId:randomUUID()},{id:randomUUID(),agentId:agents[0]}),null);
    assert.equal(await api.previousSession(ctx,base,{id:randomUUID(),agentId:agents[1]}),null);
    assert.equal(await api.previousSession(ctx,{...base,companyId:randomUUID()},{id:randomUUID(),agentId:agents[0]}),null);
    // A failed latest attempt must not reuse an older successful context.
    const trigger=await api.db.insertMessage(db,company,{roomId:room.id,authorKind:'user',authorId:'test-user',body:'失败场景'});
    const r=await api.startRound(ctx,{room:await api.db.getRoom(db,company,room.id),startedByUserId:'test-user',triggerMessage:trigger,agentIds:[agents[0]],askAll:false});
    const t=(await api.db.listTurns(db,company,r.id))[0];
    await api.settleTurn(ctx,company,t.id,{outcome:'failed',hostMessage:'模拟失败',runId:t.runId});
    assert.equal(closed.length,1);
    assert.equal(await api.previousSession(ctx,base,{id:randomUUID(),agentId:agents[0]}),null);
    report={passed:true,realPostgres:true,migrations:3,successfulRounds:3,failedRounds:1,sameUserResume:true,crossUserRoomAgentCompanyIsolation:true,idempotentSettlement:true,noModelCalls:true,transactionRolledBack:true};
    throw Object.assign(new Error('rollback-test-fixture'),{expectedRollback:true});
  });
} catch(error) {
  if(!error.expectedRollback)throw error;
} finally {await sql.end();}
fs.writeFileSync(root+'/database-results.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
