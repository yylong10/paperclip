import type { PluginContext, PluginEvent } from "@paperclipai/plugin-sdk";
import { listWorkLinksForIssue } from "../db/index.js";
import { announceRoomChanged } from "../api/live.js";
import { isUuid } from "../api/validation.js";

/** Native events invalidate room views only. They never create a second task or dispatch a run. */
export async function refreshLinkedWork(ctx: PluginContext, event: PluginEvent): Promise<void> {
  if (!isUuid(event.companyId)) return;
  const payload = event.payload as { issueId?: unknown } | undefined;
  const issueId = isUuid(payload?.issueId) ? payload.issueId : event.entityType === "issue" && isUuid(event.entityId) ? event.entityId : null;
  if (!issueId) return;
  const roomIds = new Set<string>();
  const visited = new Set<string>();
  let current: string | null = issueId;
  while (current && !visited.has(current) && visited.size < 64) {
    visited.add(current);
    const links = await listWorkLinksForIssue(ctx.db, event.companyId, current);
    for (const link of links) roomIds.add(link.roomId);
    const issue = await ctx.issues.get(current, event.companyId);
    current = issue?.companyId === event.companyId ? issue.parentId ?? null : null;
  }
  for (const roomId of roomIds) announceRoomChanged(ctx, event.companyId, roomId);
}
export function registerWorkEvents(ctx: PluginContext): void {
  for (const event of ["issue.created", "issue.updated", "issue.comment.created", "issue.document.updated", "issue.document.created", "issue.relations.updated", "issue.checked_out", "issue.released"] as const) {
    ctx.events.on(event, async (value) => {
      try { await refreshLinkedWork(ctx, value); }
      catch (error) { ctx.logger.warn("关联任务视图刷新失败；重新打开时将读取原生状态", { error: error instanceof Error ? error.message : String(error) }); }
    });
  }
}
