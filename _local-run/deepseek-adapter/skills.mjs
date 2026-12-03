import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readPaperclipRuntimeSkillEntries,resolvePaperclipDesiredSkillNames,buildRuntimeMountedSkillSnapshot,materializePaperclipSkillCopy} from '../../packages/adapter-utils/src/server-utils.ts';
const moduleDir=path.dirname(fileURLToPath(import.meta.url));
export async function listDeepSeekSkills(ctx){
 const availableEntries=await readPaperclipRuntimeSkillEntries(ctx.config,moduleDir);
 const desiredSkills=resolvePaperclipDesiredSkillNames(ctx.config,availableEntries);
 return buildRuntimeMountedSkillSnapshot({adapterType:'deepseek_local',availableEntries,desiredSkills,configuredDetail:'下次运行时按 Paperclip 分配加载到 DSH 原生 Skill 工具；运行结束后清理临时副本。'});
}
export async function prepareDeepSeekSkills(config){
 const entries=await readPaperclipRuntimeSkillEntries(config,moduleDir);
 const desired=new Set(resolvePaperclipDesiredSkillNames(config,entries));
 const selected=entries.filter(e=>desired.has(e.key));
 if(selected.length!==desired.size)throw Error('分配的 Skill 不可用，请在 Paperclip 中重新同步。');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'paperclip-dsh-skills-'));
 const cleanup=()=>fs.rm(directory,{recursive:true,force:true});
 try{
  const names=new Set();
  for(const entry of selected){
   if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(entry.runtimeName)||names.has(entry.runtimeName))throw Error('Skill 运行名称无效或重复。');
   names.add(entry.runtimeName);
   if(!entry.source)throw Error('Skill 源文件缺失。');
   await fs.access(path.join(entry.source,'SKILL.md'));
   await materializePaperclipSkillCopy(entry.source,path.join(directory,entry.runtimeName));
  }
  return {directory,cleanup};
 }catch(error){await cleanup();throw error;}
}
