import {afterEach,expect,it} from 'vitest';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {matchesManifestMode,verifyFileManifest} from './file-manifest-cache.js';
const roots:string[]=[];
afterEach(async()=>{for(const root of roots.splice(0))await rm(root,{recursive:true,force:true});});
it('keeps POSIX execute checks on POSIX and handles Windows metadata',()=>{
 expect(matchesManifestMode(0o444n,{executable:true,mode:0o555},'win32')).toBe(true);
 expect(matchesManifestMode(0o444n,{executable:true,mode:0o555},'linux')).toBe(false);
 expect(matchesManifestMode(0o555n,{executable:true,mode:0o555},'linux')).toBe(true);
});
it('still rejects changed bytes and unexpected files after a successful cached read',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'paperclip-manifest-check-'));roots.push(root);
 const body='original';await writeFile(path.join(root,'SKILL.md'),body,{mode:0o444});
 const manifest=[{path:'SKILL.md',size:body.length,sha256:createHash('sha256').update(body).digest('hex'),executable:false}];
 expect(await verifyFileManifest(root,manifest)).toBe(true);
 const {chmod}=await import('node:fs/promises');await chmod(path.join(root,'SKILL.md'),0o644);
 await writeFile(path.join(root,'SKILL.md'),'modified');expect(await verifyFileManifest(root,manifest)).toBe(false);
 await writeFile(path.join(root,'SKILL.md'),body);await writeFile(path.join(root,'extra'),'x');expect(await verifyFileManifest(root,manifest)).toBe(false);
});
