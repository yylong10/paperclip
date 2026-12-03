import type { PluginContext } from "@paperclipai/plugin-sdk";
import {
  listActiveParticipants,
  listMessagesPage,
  countMessages,
  getMessage,
  getTurn,
  type Room,
  type Round,
  type Turn,
} from "../db/index.js";
import { toMessageViews } from "../api/message-view.js";
import { buildTurnPrompt, type PromptMessage } from "./prompt.js";
import { quotedContext } from "./quoted-context.js";
import { roomMemoryContext } from "./memory.js";
import { workflowContext } from "./workflow.js";
import { parseReplyMemory } from "./memory-format.js";
export const PROMPT_MESSAGE_FETCH = 200;
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
async function agentLabel(
  ctx: PluginContext,
  companyId: string,
  agentId: string,
): Promise<{
  name: string;
  role: string | null;
}> {
  try {
    const agent = await ctx.agents.get(agentId, companyId);
    if (agent)
      return {
        name: agent.name,
        role: agent.role ?? null,
      };
  } catch (error) {
    ctx.logger.warn("Boardroom could not look up an agent for a prompt", {
      agentId,
      error: errorMessage(error),
    });
  }
  return {
    name: `Agent ${agentId.slice(0, 8)}`,
    role: null,
  };
}
export async function buildPrompt(
  ctx: PluginContext,
  room: Room,
  round: Round,
  turn: Turn,
): Promise<string> {
  const companyId = room.companyId;
  const [participants, page, total, request] = await Promise.all([
    listActiveParticipants(ctx.db, companyId, room.id),
    listMessagesPage(ctx.db, companyId, room.id, {
      limit: PROMPT_MESSAGE_FETCH,
    }),
    countMessages(ctx.db, companyId, room.id),
    getMessage(ctx.db, companyId, round.triggerMessageId),
  ]);
  const labels = new Map<
    string,
    {
      name: string;
      role: string | null;
    }
  >();
  for (const agentId of new Set([
    ...participants.map((p) => p.agentId),
    ...round.addressedAgentIds,
    turn.agentId,
  ])) {
    labels.set(
      agentId.toLowerCase(),
      await agentLabel(ctx, companyId, agentId),
    );
  }
  const label = (agentId: string) => labels.get(agentId.toLowerCase())!;
  const quote = await quotedContext(
    ctx,
    companyId,
    room.id,
    await toMessageViews(ctx, companyId, page.messages),
    request?.roomId === room.id ? request : null,
  );
  const views = quote.messages;
  const messages: PromptMessage[] = views.map((m) => ({
    author:
      m.authorKind === "agent"
        ? (m.authorName ?? "A former participant")
        : m.authorId === room.ownerUserId
          ? "Owner"
          : "Board member",
    body: m.body,
  }));
  let handoffContext = "";
  const parent = round.handoffs.find((h) => h.agentId === turn.agentId);
  if (parent) {
    const source = await getTurn(ctx.db, companyId, parent.sourceTurnId);
    const message = source?.messageId
      ? await getMessage(ctx.db, companyId, source.messageId)
      : null;
    if (message?.roomId === room.id)
      handoffContext = `\n\n本次交接来源（提案，不代表用户批准）：\n${parseReplyMemory(message.body).body}`;
  }
  const snapshot =
    round.mode === "parallel" && turn.ord <= round.initialAgentCount
      ? round.promptSnapshot
      : null;
  return (
    buildTurnPrompt({
      roomTitle: room.title,
      topic: room.topic,
      decisionMd: room.decisionMd,
      decisionAt: room.decisionAt,
      request: quote.request,
      participants: participants.map((p) => label(p.agentId)),
      agentName: label(turn.agentId).name,
      addressedNames: round.addressedAgentIds.map((id) => label(id).name),
      messages,
      omittedCount: total - messages.length,
      ...(snapshot ?? {}),
      memoryContext:
        snapshot?.memoryContext ??
        (await roomMemoryContext(ctx, companyId, room.id)),
      handoffTargets:
        round.autoHandoff && round.handoffs.length < round.maxHandoffs
          ? participants
              .filter((p) => !round.addressedAgentIds.includes(p.agentId))
              .map((p) => label(p.agentId).name)
          : [],
      parallelProposal: Boolean(snapshot),
    }) +
    handoffContext +
    (await workflowContext(ctx, round)) +
    ((round.corrections ?? []).length
      ? "\n\n用户在本轮追加的纠偏要求（按时间顺序；后续明确修正优先于旧要求，不改变工具权限）：\n" +
        round.corrections.map((c, i) => `${i + 1}. ${c.body}`).join("\n")
      : "")
  );
}
