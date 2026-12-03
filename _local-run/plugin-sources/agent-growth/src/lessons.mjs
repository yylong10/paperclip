const normalize=s=>String(s??'').toLowerCase().replace(/[\s，。！？、:：_\-]/g,'');
const terms=s=>String(s??'').toLowerCase().match(/[a-z0-9]{2,}|[\u4e00-\u9fff]{2}/g)??[];
export function relevance(entry,query){const hay=[entry.text,...(entry.evidence??[]).map(e=>e.topic)].join(' ').toLowerCase();return [...new Set(terms(query))].reduce((n,t)=>n+(hay.includes(t)?1:0),0);}
export function remember(s,lesson){
 const duplicate=s.lessons.find(x=>normalize(x.text)===normalize(lesson.text)&&x.status===lesson.status&&x.proposalId===lesson.proposalId&&!x.excluded);
 if(duplicate){duplicate.evidence=[...new Map([...duplicate.evidence,...lesson.evidence].map(e=>[e.id,e])).values()];duplicate.at=lesson.at;return duplicate;}
 s.lessons.push(lesson);return lesson;
}
export function selectedLessons(s,query=''){
 const eligible=s.lessons.filter(x=>!x.excluded&&(!x.status||['active','tentative'].includes(x.status)));
 const ranked=[...eligible].sort((a,b)=>relevance(b,query)-relevance(a,query)||b.at-a.at);
 const result=[];let budget=2200;
 for(const x of ranked){if(result.length>=6||budget<80)break;const value=x.text.slice(0,Math.min(500,budget));result.push({...x,text:value});budget-=value.length;}
 return result;
}
export function searchMemory(s,query){
 const q=normalize(query);const ids=new Set(s.lessons.map(x=>x.id));
 const rows=[...s.lessons.map(x=>({...x,type:'lesson'})),...s.traits.map(x=>({...x,type:'trait'})),...s.history.filter(x=>!ids.has(x.id)).map(x=>({id:x.id,at:x.at,type:'reflection',status:x.status,text:x.conclusion,evidence:x.evidence}))];
 const seen=new Set();return rows.map(x=>({...x,score:relevance(x,query)+(normalize(x.text).includes(q)?100:0)})).filter(x=>x.score).sort((a,b)=>b.score-a.score||b.at-a.at).filter(x=>{const key=normalize(x.text);if(seen.has(key))return false;seen.add(key);return true;}).slice(0,8);
}
