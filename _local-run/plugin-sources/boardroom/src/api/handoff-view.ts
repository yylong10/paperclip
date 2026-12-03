import type { Round, Turn, HandoffDecision } from "../db/index.js";
import { handoffRequests } from "../engine/discussion-options.js";
import { parseReplyMemory } from "../engine/memory-format.js";
export const HANDOFF_REASONS: Record<string, string> = {
  requested: "成员明确申请补充",
  disabled: "本轮未开启自动交接",
  permission_revoked: "发起用户已无控制权限",
  not_member: "目标不在本讨论组",
  ambiguous_name: "成员重名，无法确定目标",
  self_handoff: "不能向自己交接",
  one_target_per_reply: "每次回复只接受一个交接目标",
  already_addressed: "目标本轮已被安排，避免重复唤起",
  handoff_limit: "已达到本轮追加次数上限",
  room_limit: "已达到讨论组总次数上限",
  waiting_initial: "等待首批回复全部保存",
  paused: "轮次已暂停，恢复后再处理",
  stopped: "轮次已停止，不再安排交接",
  historical: "历史请求未保存处理结果",
};
export interface HandoffView extends HandoffDecision {
  fromName: string;
  targetName: string;
  currentStatus: string;
  reasonText: string;
  targetMessageId: string | null;
}
export function handoffViews(
  round: Round,
  turns: Turn[],
  messages: Map<string, string>,
  names: Map<string, string | null>,
): HandoffView[] {
  const decisions = [...round.handoffDecisions];
  for (const turn of turns) {
    if (!turn.messageId || turn.outcome !== "posted") continue;
    for (const request of handoffRequests(
      parseReplyMemory(messages.get(turn.messageId) ?? "").body,
    )) {
      if (
        decisions.some(
          (d) => d.sourceTurnId === turn.id && d.requestedName === request.name,
        )
      )
        continue;
      const reserved = round.handoffs.find(
        (h) =>
          h.sourceTurnId === turn.id && names.get(h.agentId) === request.name,
      );
      decisions.push({
        sourceTurnId: turn.id,
        sourceMessageId: turn.messageId,
        fromAgentId: turn.agentId,
        requestedName: request.name,
        targetAgentId: reserved?.agentId ?? null,
        question: request.question,
        status: reserved ? "queued" : "skipped",
        reason: reserved
          ? "requested"
          : round.status === "stopped"
            ? "stopped"
            : round.status === "paused"
              ? "paused"
              : round.status === "running"
                ? "waiting_initial"
                : "historical",
      });
    }
  }
  return decisions.map((d) => {
    const target =
      d.status === "queued"
        ? turns.find((t) => t.agentId === d.targetAgentId)
        : undefined;
    const currentStatus =
      d.reason === "paused" || d.reason === "waiting_initial"
        ? "waiting"
        : d.status === "skipped"
          ? "skipped"
          : !target || target.status === "queued"
            ? "queued"
            : target.status === "running"
              ? "running"
              : target.outcome === "posted"
                ? "posted"
                : (target.outcome === "skipped" &&
                      target.skipReason === "stopped") ||
                    (round.status === "stopped" && target.outcome === "failed")
                  ? "stopped"
                  : "failed";
    return {
      ...d,
      fromName: names.get(d.fromAgentId) ?? "已移除的成员",
      targetName: d.requestedName,
      currentStatus,
      reasonText: HANDOFF_REASONS[d.reason] ?? "等待核实",
      targetMessageId: target?.messageId ?? null,
    };
  });
}
