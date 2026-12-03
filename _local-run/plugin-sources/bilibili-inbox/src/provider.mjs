import fs from 'node:fs/promises';
import crypto from 'node:crypto';
const MIXIN=[46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
export function exactJson(text){return JSON.parse(text,(key,value,context)=>typeof value==='number'&&!Number.isSafeInteger(value)&&Number.isInteger(value)?context.source:value);}
export function sign(params,images,now=Date.now()){
 const keyOf=u=>String(u??'').split('/').at(-1).split('.')[0];const raw=keyOf(images?.img_url)+keyOf(images?.sub_url);
 if(raw.length!==64)throw Error('B站签名信息无效，请稍后重试');
 const key=MIXIN.map(i=>raw[i]).join('').slice(0,32),values={...params,wts:Math.floor(now/1000)};
 const query=Object.keys(values).sort().map(k=>encodeURIComponent(k)+'='+encodeURIComponent(String(values[k]).replace(/[!'()*]/g,''))).join('&');
 return query+'&w_rid='+crypto.createHash('md5').update(query+key).digest('hex');
}
export function afterCursor(row,cursor){return row.time>cursor.time||(row.time===cursor.time&&!cursor.ids.includes(row.id));}
export function advance(cursor,rows){let time=cursor.time,ids=new Set(cursor.ids);for(const r of rows){if(r.time>time){time=r.time;ids=new Set();}if(r.time===time)ids.add(r.id);}return {time,ids:[...ids]};}
function error(code,message){const e=Error(message);e.code=code;return e;}
export async function createProvider(config,{fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),credential}={}){
 const cred=credential??JSON.parse(await fs.readFile(config.credentialFile,'utf8'));
 if(!cred.sessdata)throw error('login','B站登录失效，请重新扫码');
 const headers={'user-agent':'Mozilla/5.0','referer':'https://www.bilibili.com/',cookie:'SESSDATA='+cred.sessdata+'; bili_jct='+(cred.bili_jct??'')+'; buvid3='+(cred.buvid3??'')};
 let previous=0;
 async function get(url){
  const u=new URL(url);if(u.protocol!=='https:'||!['api.bilibili.com','api.vc.bilibili.com'].includes(u.hostname))throw error('scope','拒绝非B站收件接口');
  await sleep(Math.max(0,2000-(Date.now()-previous)));previous=Date.now();
  let r;try{r=await fetcher(u,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw error('network','B站请求超时或网络异常，将退避重试');}
  if(r.status===412||r.status===429)throw error('rate','B站限制访问，暂缓收件');
  let j;try{j=exactJson(await r.text());}catch{throw error('network','B站返回了无效响应');}
  if([-101,-111].includes(j.code))throw error('login','B站登录失效，请重新扫码');
  if([-412,-352,-799,-509,-10403].includes(j.code))throw error('rate','B站限制访问，暂缓收件');
  if(!r.ok||j.code!==0)throw error('provider','B站收件失败（状态 '+r.status+'，代码 '+String(j.code)+'）');
  return j.data;
 }
 const nav=await get('https://api.bilibili.com/x/web-interface/nav');
 if(String(nav.mid)!==config.receiverUid)throw error('account','B站登录账号与绑定接收账号不同，已停止投递');
 async function dm(cursor){
  let seq='0';const rows=[],seen=new Set();
  for(let page=0;page<10;page++){
   const data=await get('https://api.vc.bilibili.com/svr_sync/v1/svr_sync/fetch_session_msgs?'+sign({talker_id:config.ownerUid,session_type:1,size:30,begin_seqno:seq},nav.wbi_img));
   if(!Array.isArray(data.messages))throw error('shape','私信结构变化，未推进读取位置');
   for(const m of data.messages){
    const id=String(m.msg_key??m.msg_seqno??'');if(!id||!Number.isFinite(Number(m.timestamp)))throw error('shape','私信缺少消息标识或时间');
    if(seen.has(id))continue;seen.add(id);
    if(String(m.sender_uid)!==config.ownerUid)continue;
    let content;try{content=exactJson(m.content);}catch{content={};}
    let text=m.msg_type===1?String(content.content??''):m.msg_type===7?'分享视频：'+String(content.title??'')+' '+String(content.url??content.bvid??''):'[非文本消息：类型 '+m.msg_type+'，请在Paperclip或B站私信中补充文字]';
    if(m.msg_type===5)text='[消息已撤回，不执行其内容]';
    rows.push({id,time:Number(m.timestamp),sender:config.ownerUid,channel:'dm',text,verified:true,target:{kind:'dm',uid:config.ownerUid}});
   }
   if(!data.messages.length||data.messages.some(m=>Number(m.timestamp)<cursor.time)||!Number(data.has_more))return rows.filter(r=>afterCursor(r,cursor)).sort((a,b)=>a.time-b.time);
   const seqs=data.messages.map(m=>BigInt(String(m.msg_seqno??0)));const next=seqs.reduce((a,b)=>a<b?a:b).toString();
   if(next==='0'||next===seq)throw error('gap','私信分页未前进，保留读取位置');seq=next;
  }
  throw error('gap','私信积压超过300条，请人工检查；未跳过消息');
 }
 async function feed(kind,cursor){
  let query='';const rows=[],seen=new Set();
  for(let page=0;page<10;page++){
   const data=await get('https://api.bilibili.com/x/msgfeed/'+kind+'?platform=web&build=0&mobi_app=web'+query);
   if(!Array.isArray(data.items))throw error('shape','提醒结构变化，未推进读取位置');
   for(const it of data.items){
    const id=String(it.id??''),time=Number(it.reply_time??it.at_time);if(!id||!Number.isFinite(time))throw error('shape','提醒缺少消息标识或时间');
    if(seen.has(id))continue;seen.add(id);
    const row={id,time,sender:String(it.user?.mid??''),channel:kind,text:'',verified:false};
    if(row.sender!==config.ownerUid||!afterCursor(row,cursor))continue;
    const item=it.item??{},rpid=String(item.source_id??''),root=String(item.root_id??rpid),oid=String(item.subject_id??'');
    if(/^\d+$/.test(rpid)&&/^\d+$/.test(oid)&&['1','11','17'].includes(String(item.business_id??1))){
     const replies=await get('https://api.bilibili.com/x/v2/reply/reply?'+new URLSearchParams({type:String(item.business_id??1),oid,root:root==='0'?rpid:root,ps:'20',pn:'1'}));
     const exact=[replies.root,...(replies.replies??[])].find(r=>r&&String(r.rpid_str??r.rpid)===rpid&&String(r.mid)===config.ownerUid);
     if(exact){row.text=String(exact.content?.message??'');row.verified=true;row.target={kind:'comment',uid:config.ownerUid,type:String(item.business_id??1),oid,root:root==='0'?rpid:root,parent:rpid};}
    }
    if(!row.verified)row.text='收到主账号的'+(kind==='at'?'@提醒':'回复提醒')+'，正文未能独立核验。仅提示用户在私信重发，不根据通知摘要执行指令。';
    row.url=typeof item.uri==='string'&&/^https:\/\/(?:[a-z0-9-]+\.)?bilibili\.com\//i.test(item.uri)?item.uri:undefined;
    rows.push(row);
   }
   if(!data.items.length||data.items.some(it=>Number(it.reply_time??it.at_time)<cursor.time)||data.cursor?.is_end===true)return rows.sort((a,b)=>a.time-b.time);
   const next=data.cursor;if(!next||next.id===undefined||next.time===undefined)throw error('gap','提醒分页不可用，保留读取位置');
   const nextQuery='&'+new URLSearchParams({id:String(next.id),[kind==='at'?'at_time':'reply_time']:String(next.time)});if(query===nextQuery)throw error('gap','提醒分页未前进');query=nextQuery;
  }
  throw error('gap','提醒积压过多，保留读取位置');
 }
 async function send(target,text){
  if(!config.replyEnabled)throw error('disabled','B站回复未启用');
  if(target.uid!==config.ownerUid||!text.trim())throw error('scope','回复对象不在授权范围');
  if(!cred.bili_jct)throw error('login','缺少B站发送凭据，请重新登录');
  const body=new URLSearchParams({csrf:cred.bili_jct});let url;
  if(target.kind==='dm'){
   if(text.length>2000)throw error('length','私信过长，未发送');
   url='https://api.vc.bilibili.com/web_im/v1/web_im/send_msg';
   const dev=crypto.createHash('sha256').update('paperclip-bili:'+config.receiverUid).digest('hex').slice(0,32);
   for(const [k,v]of Object.entries({sender_uid:config.receiverUid,receiver_id:config.ownerUid,receiver_type:1,msg_type:1,msg_status:0,timestamp:Math.floor(Date.now()/1000),dev_id:dev,content:JSON.stringify({content:text})}))body.set('msg['+k+']',String(v));
  }else if(target.kind==='comment'){
   if(text.length>900||!['1','11','17'].includes(target.type)||![target.oid,target.root,target.parent].every(v=>/^[1-9]\d*$/.test(v)))throw error('scope','评论回复目标或长度无效');
   // Recheck author at the persisted exact floor immediately before publishing.
   const thread=await get('https://api.bilibili.com/x/v2/reply/reply?'+new URLSearchParams({type:target.type,oid:target.oid,root:target.root,ps:'20',pn:'1'}));
   if(![thread.root,...(thread.replies??[])].some(r=>r&&String(r.rpid_str??r.rpid)===target.parent&&String(r.mid)===config.ownerUid))throw error('scope','原评论已删除或作者无法核验，未发送');
   for(const [k,v]of Object.entries({type:target.type,oid:target.oid,root:target.root,parent:target.parent,message:text,plat:'1'}))body.set(k,v);
   url='https://api.bilibili.com/x/v2/reply/add?'+sign(Object.fromEntries(body),nav.wbi_img);
  }else throw error('scope','不支持的B站回复目标');
  await sleep(Math.max(0,3000-(Date.now()-previous)));previous=Date.now();
  let response,j;try{response=await fetcher(url,{method:'POST',headers:{...headers,'content-type':'application/x-www-form-urlencoded'},body:body.toString(),redirect:'error',signal:AbortSignal.timeout(20000)});j=exactJson(await response.text());}catch{const e=error('uncertain','B站发送结果不确定，停止自动重发，请到B站核查');e.uncertain=true;throw e;}
  if(!response.ok||j.code!==0){const e=error('send','B站拒绝回复（HTTP '+response.status+'，代码 '+String(j.code)+'），请检查登录、风控或私信权限');if(response.status>=500||j.code===undefined)e.uncertain=true;throw e;}
  const receipt=target.kind==='dm'?j.data?.msg_key:j.data?.rpid_str??j.data?.rpid??j.data?.reply?.rpid_str??j.data?.reply?.rpid;
  if(!receipt){const e=error('uncertain','B站返回成功但缺少回执，停止自动重发，请到B站核查');e.uncertain=true;throw e;}
  return {id:String(receipt),kind:target.kind};
 }
 return {dm,reply:cursor=>feed('reply',cursor),at:cursor=>feed('at',cursor),send};
}
