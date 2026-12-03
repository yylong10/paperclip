import type { TurnView } from "../api/types.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { shortId } from "./format.js";
function turnAgentLabel(turn: Pick<TurnView, "agentName" | "agentId">): string {
  return turn.agentName ?? `已移除的 Agent（${shortId(turn.agentId)}）`;
}
function turnStatusText(
  turn: Pick<TurnView, "status" | "outcome"> &
    Partial<Pick<TurnView, "skipReason" | "runId" | "runStatus">>,
): string {
  if (turn.status === "queued") return "等待中";
  if (turn.status === "running") {
    if (!turn.runId) return "正在启动…";
    switch (turn.runStatus) {
      case "queued":
        return "执行排队中…";
      case "scheduled_retry":
        return "等待执行器重试…";
      case "running":
        return "正在生成回复…";
      case "succeeded":
        return "正在整理回复…";
      case "cancelled":
      case "interrupted":
        return "正在确认停止结果…";
      case "failed":
      case "timed_out":
        return "正在确认执行结果…";
      default:
        return "等待执行状态…";
    }
  }
  switch (turn.outcome) {
    case "posted":
      return "已回复";
    case "silent":
      return "未回复";
    case "failed":
      return "失败";
    case "skipped":
      return turn.skipReason === "stopped" ? "已停止" : "已跳过";
    default:
      return "已结束";
  }
}
function turnSkipText(turn: Pick<TurnView, "outcome" | "skipReason">): string {
  if (turn.outcome !== "skipped") return "";
  switch (turn.skipReason) {
    case "not_invokable":
      return "此 Agent 当前无法启动";
    case "stopped":
      return "轮次已停止";
    default:
      return "";
  }
}
export { turnAgentLabel, turnStatusText, turnSkipText };
