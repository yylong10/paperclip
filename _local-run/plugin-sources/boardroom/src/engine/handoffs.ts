import type { PluginContext } from "@paperclipai/plugin-sdk";
import {
  getMessage,
  getRound,
  listTurns,
  listActiveParticipants,
  countCountedTurns,
  table,
  insertTurn,
  type Room,
  type Round,
  type HandoffDecision,
} from "../db/index.js";
import { handoffRequests } from "./discussion-options.js";
import { parseReplyMemory } from "./memory-format.js";
import { audit } from "../api/audit.js";
export async function mayAutoHandoff(
  ctx: PluginContext,
  room: Room,
  round: Round,
): Promise<boolean> {
  const members = await ctx.access.members.list({
    companyId: room.companyId,
  });
  const member = members.find(
    (m) =>
      m.companyId === room.companyId &&
      m.principalType === "user" &&
      m.principalId === round.startedByUserId &&
      m.status === "active",
  );
  const role = member?.membershipRole ?? "operator";
  return Boolean(
    member &&
    (role === "owner" ||
      role === "admin" ||
      (role === "operator" && room.ownerUserId === round.startedByUserId)),
  );
}
export async function reconcileRoundTurns(
  ctx: PluginContext,
  round: Round,
): Promise<void> {
  for (const [i, id] of round.addressedAgentIds.entries())
    await insertTurn(ctx.db, round.companyId, {
      roundId: round.id,
      agentId: id,
      ord: i + 1,
    });
}
export async function planHandoffs(
  ctx: PluginContext,
  room: Room,
  initial: Round,
): Promise<Round> {
  let round = initial;
  if (round.status !== "running") return round;
  const turns = await listTurns(ctx.db, room.companyId, round.id);
  if (
    turns.some(
      (t) =>
        t.ord <= round.initialAgentCount &&
        (t.status !== "finished" ||
          t.hostPending ||
          (t.outcome === "posted" && !t.messageId)),
    )
  )
    return round;
  const authorized =
    round.autoHandoff && (await mayAutoHandoff(ctx, room, round));
  const participants = await listActiveParticipants(
    ctx.db,
    room.companyId,
    room.id,
  );
  const named = await Promise.all(
    participants.map(async (p) => ({
      id: p.agentId,
      name: (await ctx.agents.get(p.agentId, room.companyId))?.name ?? null,
    })),
  );
  for (const turn of turns) {
    if (
      turn.status !== "finished" ||
      turn.outcome !== "posted" ||
      !turn.messageId ||
      turn.hostPending
    )
      continue;
    const message = await getMessage(ctx.db, room.companyId, turn.messageId);
    if (!message || message.roomId !== room.id) continue;
    for (const request of handoffRequests(
      parseReplyMemory(message.body).body,
    )) {
      if (
        round.handoffDecisions.some(
          (d) => d.sourceTurnId === turn.id && d.requestedName === request.name,
        )
      )
        continue;
      const matches = named.filter((p) => p.name === request.name),
        target = matches.length === 1 ? matches[0] : undefined;
      const reserved = round.handoffs.find(
        (h) => h.sourceTurnId === turn.id && h.agentId === target?.id,
      );
      const roomLimit =
        (await countCountedTurns(ctx.db, room.companyId, room.id)) +
          Math.max(0, round.addressedAgentIds.length - turns.length) >=
        room.maxTotalTurns;
      const reason = reserved
        ? "requested"
        : !round.autoHandoff
          ? "disabled"
          : !authorized
            ? "permission_revoked"
            : !matches.length
              ? "not_member"
              : matches.length > 1
                ? "ambiguous_name"
                : target?.id === turn.agentId
                  ? "self_handoff"
                  : round.handoffs.some((h) => h.sourceTurnId === turn.id)
                    ? "one_target_per_reply"
                    : round.addressedAgentIds.includes(target!.id)
                      ? "already_addressed"
                      : roomLimit
                        ? "room_limit"
                        : round.handoffs.length >= round.maxHandoffs
                          ? "handoff_limit"
                          : "";
      const decision: HandoffDecision = {
        sourceTurnId: turn.id,
        sourceMessageId: message.id,
        fromAgentId: turn.agentId,
        requestedName: request.name,
        targetAgentId: target?.id ?? null,
        question: request.question,
        status: !reason || reserved ? "queued" : "skipped",
        reason: reason || "requested",
      };
      let rowCount = 0;
      if (!reason && target) {
        ({ rowCount } = await ctx.db.execute(
          `UPDATE ${table(ctx.db, "rounds")}
          SET addressed_agent_ids=array_append(addressed_agent_ids,$3::uuid),
              handoffs_json=handoffs_json || jsonb_build_array(jsonb_build_object('sourceTurnId',$4::text,'agentId',$3::text,'ord',cardinality(addressed_agent_ids)+1)),
              handoff_decisions=handoff_decisions || jsonb_build_array($5::jsonb),updated_at=now()
          WHERE company_id=$1 AND id=$2 AND status='running' AND auto_handoff
            AND jsonb_array_length(handoffs_json)<max_handoffs AND NOT ($3::uuid=ANY(addressed_agent_ids))
            AND NOT handoffs_json @> jsonb_build_array(jsonb_build_object('sourceTurnId',$4::text))`,
          [
            room.companyId,
            round.id,
            target.id,
            turn.id,
            JSON.stringify(decision),
          ],
        ));
      } else {
        ({ rowCount } = await ctx.db.execute(
          `UPDATE ${table(ctx.db, "rounds")} SET handoff_decisions=handoff_decisions || jsonb_build_array($3::jsonb),updated_at=now()
          WHERE company_id=$1 AND id=$2 AND NOT handoff_decisions @> $4::jsonb`,
          [
            room.companyId,
            round.id,
            JSON.stringify(decision),
            JSON.stringify([
              {
                sourceTurnId: turn.id,
                requestedName: request.name,
              },
            ]),
          ],
        ));
      }
      round = (await getRound(ctx.db, room.companyId, round.id))!;
      if (rowCount)
        await audit(ctx, {
          companyId: room.companyId,
          actingUserId: round.startedByUserId,
          roomId: room.id,
          message:
            decision.status === "queued" ? "自动交接已排队" : "自动交接未执行",
          metadata: {
            roundId: round.id,
            ...decision,
          },
        });
    }
  }
  await reconcileRoundTurns(ctx, round);
  return round;
}
