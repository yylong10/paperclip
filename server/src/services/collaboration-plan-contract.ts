import { isDeepStrictEqual } from "node:util";
import { createChildIssueSchema } from "@paperclipai/shared";
import { unprocessable } from "../errors.js";

const marker = /```paperclip-work-packages\s*\n([\s\S]*?)\n```/g;
export function canonicalWorkPackage(input: unknown): unknown {
  const parsed = createChildIssueSchema.parse(input);
  const policy = parsed.executionPolicy;
  return {
    ...parsed,
    executionPolicy: policy ? {
      ...policy,
      stages: policy.stages.map(stage => ({
        type: stage.type,
        approvalsNeeded: stage.approvalsNeeded ?? 1,
        participants: stage.participants.map(p => ({type:p.type, agentId:p.type === "agent" ? p.agentId : null, userId:p.type === "user" ? p.userId : null})),
      })),
    } : null,
  };
}

/** The immutable accepted document, not a subsequent model response, owns the packages. */
export function assertAcceptedWorkPackages(body: string, children: unknown[], isAgent: boolean): void {
  const matches = [...body.matchAll(marker)];
  if (!matches.length) {
    if (isAgent && children.some(child => (child as {status?:string}).status !== "backlog"))
      throw unprocessable("此计划没有结构化工作包；只能创建待规划草稿，不能自动启动。");
    return;
  }
  if (matches.length !== 1) throw unprocessable("计划只能包含一份工作包清单。");
  let manifest: unknown;
  try { manifest = JSON.parse(matches[0][1]); } catch { throw unprocessable("计划工作包清单不是有效 JSON。"); }
  if (!Array.isArray(manifest) || manifest.length !== children.length) throw unprocessable("工作包数量与已批准计划不一致。");
  const runtimeKeys = new Set(["id","sourceTrust","createdByAgentId","createdByUserId","actorRunId","actorResponsibleUserId","trustExplicitResponsibleUserId","actorAgentId","actorUserId"]);
  const requested = children.map(child => Object.fromEntries(Object.entries(child as Record<string,unknown>).filter(([key]) => !runtimeKeys.has(key))));
  if (!isDeepStrictEqual(manifest.map(canonicalWorkPackage), requested.map(canonicalWorkPackage)))
    throw unprocessable("工作包与已批准计划不一致，请重新提交计划，不能改变执行人、范围、依赖、审查或启动权限。");
}
