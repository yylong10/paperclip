import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { agents, type Db } from "@paperclipai/db";
import type { AgentInstructionRevision, AgentInstructionSnapshot, AgentInstructionSource } from "@paperclipai/shared";
import type { AuthorizationActor } from "./authorization.js";
import type { InstructionCommitInput, InstructionTarget } from "./agent-instruction-revisions.js";
import { accessService } from "./access.js";
import { authorizeInstructionCommit, authorizeInstructionRead } from "./agent-instruction-authorization.js";
import { deriveBundleState, agentInstructionsBundleMode } from "./agent-instructions.js";
import { instructionBytes, instructionPath, readInstructionBytes, materializeInstructionBytes, assertInstructionPathSafe } from "./agent-instruction-files.js";
import { agentFileToken } from "./agent-file-store.js";
import { resolvePaperclipInstanceRoot } from "../home-paths.js";
import { conflict, forbidden, notFound } from "../errors.js";
import { logActivity } from "./activity-log.js";

const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

/** Immutable snapshots; live local files remain authoritative. No managed-file adoption. */
export function externalInstructionArchive(storageRoot: string, target: InstructionTarget, root: string, entryFile: string) {
  const dir = path.join(storageRoot, hash(target.companyId), hash(target.agentId), hash(path.resolve(root) + "\0" + entryFile));
  async function records() {
    await assertInstructionPathSafe(dir, "probe.json");
    const files = await fs.readdir(dir).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return []; throw e; });
    const rows: AgentInstructionRevision[] = [];
    for (const file of files.filter(f => uuid.test(f.replace(/\.json$/, "")) && f.endsWith(".json"))) {
      const bytes = await readInstructionBytes(dir, file);
      if (!bytes) continue;
      const row = JSON.parse(bytes.toString("utf8")) as AgentInstructionRevision;
      if (row.companyId !== target.companyId || row.agentId !== target.agentId || row.entryFile !== entryFile || !/^[a-f0-9]{64}$/.test(row.contentHash)) throw Error("Invalid local instruction history");
      rows.push(row);
    }
    return rows.sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }
  async function read(row: AgentInstructionRevision): Promise<AgentInstructionSnapshot> {
    const bytes = await readInstructionBytes(dir, `blobs/${row.contentHash}.md`);
    if (!bytes || hash(bytes) !== row.contentHash) throw Error("Local instruction history content failed verification");
    return { revision: row, content: bytes.toString("utf8") };
  }
  async function save(bytes: Buffer, source: AgentInstructionSource, parent: AgentInstructionRevision | null, actor?: AuthorizationActor, restoredFrom?: string) {
    const contentHash = hash(bytes);
    const blob = `blobs/${contentHash}.md`;
    const existing = await readInstructionBytes(dir, blob);
    if (existing && hash(existing) !== contentHash) throw Error("Local instruction history hash collision");
    if (!existing) await materializeInstructionBytes(dir, blob, bytes);
    const row: AgentInstructionRevision = { companyId:target.companyId,agentId:target.agentId, id: randomUUID(), entryFile, contentHash, byteLength: bytes.length,
      parentRevisionId: parent?.id ?? null, baseRevisionId: parent?.id ?? null, restoredFromRevisionId: restoredFrom ?? null,
      actorAgentId: null, actorUserId: actor?.type === "board" ? actor.userId ?? null : null,
      responsibleUserId: actor?.type === "board" ? actor.userId ?? null : null, sourceRunId: null, source,
      createdAt: new Date(Math.max(Date.now(), parent ? Date.parse(parent.createdAt)+1 : 0)).toISOString() };
    await materializeInstructionBytes(dir, row.id+".json", Buffer.from(JSON.stringify(row)));
    return { revision: row, content: bytes.toString("utf8") };
  }
  async function observe(bytes: Buffer | null) {
    if (!bytes) return null;
    const rows=await records(),last=rows[0];
    return last?.contentHash===hash(bytes) ? read(last) : save(bytes,"seed",last??null);
  }
  async function revision(id: string) {
    if (!uuid.test(id)) throw notFound("Instruction revision not found");
    const row=(await records()).find(r=>r.id===id);
    if(!row)throw notFound("Instruction revision not found");
    return read(row);
  }
  return { records, read, save, observe, revision };
}

export function externalInstructionRevisionService(db: Db) {
  async function locked<T>(target: InstructionTarget & {entryFile?: string}, actor: AuthorizationActor,
    write: boolean, work: (state: {root:string;entryFile:string;archive:ReturnType<typeof externalInstructionArchive>;current:AgentInstructionSnapshot|null;tx:Db})=>Promise<T>) {
    if(actor.type!=="board" || !(await accessService(db).isInstanceAdmin(actor.userId)))throw forbidden("Local instruction revisions require an instance administrator");
    return db.transaction(async tx=>{
      const [agent]=await tx.select().from(agents).where(and(eq(agents.id,target.agentId),eq(agents.companyId,target.companyId))).for("update");
      if(!agent)throw notFound("Agent not found");
      if(agentInstructionsBundleMode(agent)!=="external")throw conflict("Instruction storage changed; reload before saving");
      if(write)await authorizeInstructionCommit(tx,actor,agent);else await authorizeInstructionRead(tx,actor,{companyId:agent.companyId,id:agent.id});
      const state=deriveBundleState(agent),entryFile=instructionPath(state.entryFile);
      if(!state.rootPath)throw notFound("Instructions directory not configured");
      if(target.entryFile!==undefined&&instructionPath(target.entryFile)!==entryFile)throw conflict("Configured instruction entry changed; read the current entry and retry",{code:"INSTRUCTION_ENTRY_CHANGED",entryFile});
      const root=state.rootPath;
      const archive=externalInstructionArchive(path.join(resolvePaperclipInstanceRoot(),"external-instruction-history"),target,root,entryFile);
      const current=await archive.observe(await readInstructionBytes(root,entryFile));
      return work({root,entryFile,archive,current,tx:tx as unknown as Db});
    });
  }
  const readCurrent=(target:InstructionTarget,actor:AuthorizationActor)=>locked(target,actor,false,async s=>s.current);
  async function readRevision(target:InstructionTarget&{entryFile:string;revisionId:string},actor:AuthorizationActor){
    return locked(target,actor,false,async s=>s.current?.revision.id===target.revisionId ? s.current : s.archive.revision(target.revisionId));
  }
  async function history(target:InstructionTarget&{entryFile:string;cursor?:string;limit?:number},actor:AuthorizationActor){
    return locked(target,actor,false,async s=>{
      const rows=await s.archive.records(),start=target.cursor?rows.findIndex(r=>r.id===target.cursor)+1:0;
      if(target.cursor&&start===0)throw notFound("Instruction revision not found");
      const limit=Math.max(1,Math.min(100,target.limit??50)),page=rows.slice(start,start+limit);
      return {revisions:page,nextCursor:start+limit<rows.length?page.at(-1)!.id:null};
    });
  }
  async function commit(input:InstructionCommitInput | (InstructionTarget&{entryFile:string;baseRevisionId:string;revisionId:string}),actor:AuthorizationActor){
    return locked(input,actor,true,async s=>{
      const restored="revisionId" in input?await s.archive.revision(input.revisionId):null;
      const bytes=instructionBytes(restored?.content??("content" in input?input.content:""));
      if(s.current?.revision.contentHash===hash(bytes))return {...s.current,changed:false,materialization:"current" as const};
      const currentBytes=s.current?Buffer.from(s.current.content):null;
      if((s.current?.revision.id??null)!==input.baseRevisionId && !(currentBytes&&agentFileToken(currentBytes)===input.baseRevisionId))throw conflict("Instructions changed since the base revision. Read the current entry before saving.",{code:"INSTRUCTION_REVISION_CONFLICT",currentRevisionId:s.current?.revision.id??null});
      // Recheck after snapshot reads too: an editor outside Paperclip does not take our agent lock.
      const latest=await readInstructionBytes(s.root,s.entryFile);
      if((latest?hash(latest):null)!==(currentBytes?hash(currentBytes):null))throw conflict("Instructions changed since the base revision. Read the current entry before saving.",{code:"INSTRUCTION_REVISION_CONFLICT"});
      await materializeInstructionBytes(s.root,s.entryFile,bytes);
      const saved=await s.archive.save(bytes,restored?"restore":("source" in input?input.source:"board"),s.current?.revision??null,actor,restored?.revision.id);
      await logActivity(s.tx,{companyId:input.companyId,actorType:"user",actorId:actor.type==="board"?actor.userId!:"",action:"agent.files_updated",entityType:"agent",entityId:input.agentId,details:{path:s.entryFile,contentHash:saved.revision.contentHash,revisionId:saved.revision.id,source:restored?"restore":"board",storage:"external"}});
      return {...saved,changed:true,materialization:"current" as const};
    });
  }
  async function diff(target:InstructionTarget&{entryFile:string;fromRevisionId:string;toRevisionId:string},actor:AuthorizationActor){
    const from=await readRevision({...target,revisionId:target.fromRevisionId},actor),to=await readRevision({...target,revisionId:target.toRevisionId},actor);
    const a=Array.from(from.content),b=Array.from(to.content);let start=0,end=0;
    while(start<a.length&&start<b.length&&a[start]===b[start])start++;
    while(end<a.length-start&&end<b.length-start&&a[a.length-end-1]===b[b.length-end-1])end++;
    return {from,to,prefix:a.slice(0,start).join(""),removed:a.slice(start,a.length-end).join(""),added:b.slice(start,b.length-end).join(""),suffix:end?a.slice(-end).join(""):""};
  }
  return {readCurrent,readRevision,history,commit,restore:commit,diff};
}
