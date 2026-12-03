/** Native task facts are authoritative; this module only builds explicit board requests. */
export interface NativeTask {
  id: string;
  companyId: string;
  title: string;
  description: string | null;
  status: string;
  statusVersion: number;
  updatedAt: string;
  assigneeAgentId: string | null;
  executionPolicy: Record<string, unknown> | null;
  executionWorkspaceSettings?: Record<string, unknown> | null;
  executionState?: { currentStageType?: string | null; status?: string } | null;
  blockedBy?: { id: string; title: string; status: string }[];
}
export interface WorkApproval {
  assigneeAgentId: string;
  reviewerAgentId: string;
  scope: string;
  deliverable: string;
  acceptance: string;
  paths: string;
  readOnly?: boolean;
  blockedByIssueIds: string[];
}
export function executionPatch(task: NativeTask, approval: WorkApproval, userId: string, roomId: string, requestId: string) {
  if (task.status !== "backlog") throw Error("任务已离开待规划状态，请刷新后在任务页处理。");
  if (!Number.isInteger(task.statusVersion)) throw Error("缺少任务版本，请刷新后重试。");
  if (!userId || !approval.assigneeAgentId || !approval.scope.trim() || !approval.deliverable.trim() || !approval.acceptance.trim() || (!approval.readOnly && !approval.paths.trim()))
    throw Error("请填写执行人、工作范围、交付物、验收要求和允许修改范围。");
  if (approval.reviewerAgentId === approval.assigneeAgentId) throw Error("执行人与审查人不能是同一人。");
  if (approval.blockedByIssueIds.includes(task.id)) throw Error("任务不能依赖自身。");
  // Existing policies may include trust/quality gates. Never flatten or replace them here.
  if (task.executionPolicy) throw Error("此任务已有执行策略，请在任务页确认并启动，保留现有审查与授权规则。");
  const stages = [];
  if (approval.reviewerAgentId) stages.push({ type: "review", participants: [{ type: "agent", agentId: approval.reviewerAgentId }] });
  stages.push({ type: "approval", participants: [{ type: "user", userId }] });
  const contract = `## 已批准工作范围\n${approval.scope.trim()}\n\n## 交付物\n${approval.deliverable.trim()}\n\n## 验收要求\n${approval.acceptance.trim()}\n\n## 允许修改范围\n${approval.readOnly ? "只读，不修改文件" : approval.paths.trim()}\n\n遵循现有岗位、沙箱与工具权限；文件范围是本任务约束，不扩大系统权限。超出范围或需要缺岗人员时停止并提出请求。\n\n来源讨论组：${roomId}`;
  return {
    assigneeAgentId: approval.assigneeAgentId,
    assigneeUserId: null,
    description: [task.description, contract].filter(Boolean).join("\n\n"),
    blockedByIssueIds: [...new Set([...(task.blockedBy ?? []).map((entry) => entry.id), ...approval.blockedByIssueIds])],
    executionPolicy: { mode: "normal", commentRequired: true, stages },
    executionWorkspaceSettings: { ...task.executionWorkspaceSettings, sharedWorkspaceConcurrency: "serialize", fileAccess: { readOnly: (approval.readOnly === true || approval.paths.trim() === "只读"), writePaths: (approval.readOnly === true || approval.paths.trim() === "只读") ? [] : approval.paths.split(/\r?\n/).map(p => p.trim()).filter(Boolean) } },
    comment: "用户已确认本任务工作范围、交付与验收要求；按原生任务流程执行，最终交付须用户验收。",
    commentClientRequestId: requestId,
  };
}

/** Configure and start in one native transaction, guarded against stale drafts. */
export async function approveAndStart(
  task: NativeTask, approval: WorkApproval, userId: string, roomId: string, requestId: string,
  patch: (body: Record<string, unknown>) => Promise<NativeTask>,
) {
  if (!task.updatedAt || !Number.isFinite(Date.parse(task.updatedAt))) throw Error("缺少任务更新时间，请刷新后重试。");
  return patch({ ...executionPatch(task, approval, userId, roomId, requestId), status: "todo", expectedDraftUpdatedAt: task.updatedAt });
}