import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fixture=vi.hoisted(()=>({root:"",admin:true}));
vi.mock("../home-paths.js",async(importOriginal)=>({...await importOriginal<typeof import("../home-paths.js")>(),resolvePaperclipInstanceRoot:()=>fixture.root}));
vi.mock("./access.js",()=>({accessService:()=>({isInstanceAdmin:async()=>fixture.admin})}));
vi.mock("./agent-instruction-authorization.js",()=>({authorizeInstructionCommit:vi.fn(),authorizeInstructionRead:vi.fn()}));
vi.mock("./activity-log.js",()=>({logActivity:vi.fn()}));
import { externalInstructionRevisionService } from "./external-instruction-history.js";
const target={companyId:"11111111-1111-4111-8111-111111111111",agentId:"22222222-2222-4222-8222-222222222222"};
const actor={type:"board",userId:"user-1"} as const;
let dir:string,filename:string,agent:Record<string,unknown>;
let service:ReturnType<typeof externalInstructionRevisionService>;
beforeEach(async()=>{
 fixture.root=await fs.mkdtemp(path.join(os.tmpdir(),"local-instruction-history-"));fixture.admin=true;
 dir=path.join(fixture.root,"project","secretary");await fs.mkdir(dir,{recursive:true});filename=path.join(dir,"instructions.md");await fs.writeFile(filename,"one\n");
 agent={...target,id:target.agentId,adapterConfig:{instructionsBundleMode:"external",instructionsRootPath:dir,instructionsEntryFile:"instructions.md",instructionsFilePath:filename}};
 const tx={select:()=>({from:()=>({where:()=>({for:async()=>[agent]})})})};
 service=externalInstructionRevisionService({transaction:async (fn:(value:typeof tx)=>Promise<unknown>)=>fn(tx)} as never);
});
afterEach(async()=>{if(fixture.root&&path.basename(fixture.root).startsWith("local-instruction-history-"))await fs.rm(fixture.root,{recursive:true,force:true});});
describe("local instruction revisions",()=>{
 it("keeps immutable versions, diffs and restores without moving the file",async()=>{
  const first=(await service.readCurrent(target,actor))!;
  const saved=await service.commit({...target,entryFile:"instructions.md",baseRevisionId:first.revision.id,content:"two\n",source:"board"},actor);
  expect(await fs.readFile(filename,"utf8")).toBe("two\n");
  const history=await service.history({...target,entryFile:"instructions.md"},actor);expect(history.revisions).toHaveLength(2);
  const diff=await service.diff({...target,entryFile:"instructions.md",fromRevisionId:first.revision.id,toRevisionId:saved.revision.id},actor);expect(diff.from.content).toBe("one\n");expect(diff.to.content).toBe("two\n");
  const restored=await service.restore({...target,entryFile:"instructions.md",baseRevisionId:saved.revision.id,revisionId:first.revision.id},actor);
  expect(restored.revision.restoredFromRevisionId).toBe(first.revision.id);expect(await fs.readFile(filename,"utf8")).toBe("one\n");
  expect(agent.adapterConfig).toMatchObject({instructionsBundleMode:"external",instructionsRootPath:dir});
 });
 it("rejects a stale webpage save after a local editor changes the file",async()=>{
  const old=(await service.readCurrent(target,actor))!;await fs.writeFile(filename,"external edit\n");
  await expect(service.commit({...target,entryFile:"instructions.md",baseRevisionId:old.revision.id,content:"stale webpage\n",source:"board"},actor)).rejects.toThrow(/changed since/);
  expect(await fs.readFile(filename,"utf8")).toBe("external edit\n");
  const rows=await service.history({...target,entryFile:"instructions.md"},actor);expect(rows.revisions).toHaveLength(2);
 });
 it("rejects traversal and revisions from a different configured root",async()=>{
  const old=(await service.readCurrent(target,actor))!;
  await expect(service.history({...target,entryFile:"../instructions.md"},actor)).rejects.toThrow(/relative instructions path/);
  const other=path.join(fixture.root,"other");await fs.mkdir(other);await fs.writeFile(path.join(other,"instructions.md"),"other");
  agent.adapterConfig={instructionsBundleMode:"external",instructionsRootPath:other,instructionsEntryFile:"instructions.md"};
  await expect(service.readRevision({...target,entryFile:"instructions.md",revisionId:old.revision.id},actor)).rejects.toThrow(/not found/);
 });
 it("requires an instance administrator, not an agent or ordinary user",async()=>{
  await expect(service.readCurrent(target,{type:"agent",agentId:target.agentId,companyId:target.companyId} as never)).rejects.toThrow(/administrator/);
  fixture.admin=false;await expect(service.readCurrent(target,actor)).rejects.toThrow(/administrator/);
 });
 it("rejects symbolic-link entries",async()=>{
  const actual=path.join(fixture.root,"outside.md");await fs.writeFile(actual,"protected");await fs.unlink(filename);
  try{await fs.symlink(actual,filename);}catch(e){if((e as NodeJS.ErrnoException).code==="EPERM")return;throw e;}
  await expect(service.readCurrent(target,actor)).rejects.toThrow(/symlink/);expect(await fs.readFile(actual,"utf8")).toBe("protected");
 });
});


