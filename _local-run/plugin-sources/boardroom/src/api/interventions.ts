import {
  getRound,
  getTurn,
  getRoom,
  getActiveRound,
  getMessage,
  getMessageByIdempotencyKey,
  getRoundByTriggerMessage,
  insertMessage,
  listActiveParticipants,
  listTurns,
  getRunSnapshot,
  isRunTerminal,
  countCountedTurns,
  type Round,
} from "../db/index.js";
import { table } from "../db/sql.js";
import { startRound, withRoundLock } from "../engine/rounds.js";
import { stopRound } from "../engine/round-controls.js";
import { discussionOptions } from "../engine/discussion-options.js";
import { requireLevel } from "./access.js";
import { loadRoom } from "./rooms.js";
import { ApiError, badRequest, conflict, ok } from "./errors.js";
import { isUuid, readBody, requiredString } from "./validation.js";
import { toRoundViews } from "./round-view.js";
import { audit } from "./audit.js";
import { announceRoomChanged } from "./live.js";
import type { RouteHandler } from "./context.js";
import { roomLock } from "../engine/keyed-lock.js";
async function load(
  ctx: any,
  companyId: string,
  roomId: string,
  id: unknown,
): Promise<Round> {
  const r = isUuid(id) ? await getRound(ctx.db, companyId, id) : null;
  if (!r || r.roomId !== roomId)
    throw new ApiError(404, "round_not_found", "讨论轮次不存在。");
  return r;
}
const eligible = (t: any) =>
  t.status === "finished" &&
  ["failed", "silent", "skipped"].includes(t.outcome);
async function response(
  ctx: any,
  companyId: string,
  roomId: string,
  round: Round,
) {
  return ok({
    round: (await toRoundViews(ctx, companyId, roomId, [round]))[0],
  });
}
export const steerRoundRoute: RouteHandler = async ({ ctx, input, actor }) => {
  const companyId = input.companyId,
    room = await loadRoom(ctx, companyId, input.params.roomId);
  requireLevel(actor, "control", room);
  const raw = readBody(input),
    body = requiredString(raw, "body", 4000),
    key = requiredString(raw, "idempotencyKey", 120);
  if (raw.mode !== "pending" && raw.mode !== "restart")
    throw badRequest("请选择追加到后续成员，或停止本轮后重新讨论。");
  return roomLock(companyId + ":" + room.id, async () => {
    const round = await load(ctx, companyId, room.id, input.params.roundId);
    if (raw.mode === "pending") {
      await withRoundLock(companyId, round.id, async () => {
        const fresh = (await getRound(ctx.db, companyId, round.id))!;
        const prior = fresh.corrections.find((c) => c.id === key);
        if (prior) {
          if (prior.userId !== actor.userId || prior.body !== body)
            throw conflict(
              "idempotency_key_in_use",
              "此纠偏请求编号已经使用。",
            );
          return;
        }
        if (!["running", "paused"].includes(fresh.status))
          throw conflict("round_not_running", "本轮已结束，请发起新一轮讨论。");
        const turns = await listTurns(ctx.db, companyId, round.id);
        if (
          !turns.some((t) => t.status === "queued") &&
          !(fresh.autoHandoff && fresh.handoffs.length < fresh.maxHandoffs)
        )
          throw conflict(
            "no_pending_members",
            "没有尚未开始的成员，请选择停止后重新讨论。",
          );
        if (fresh.corrections.length >= 12)
          throw conflict(
            "correction_limit",
            "本轮追加要求过多，请整理后重新讨论。",
          );
        const corrections = [
          ...fresh.corrections,
          {
            id: key,
            body,
            userId: actor.userId,
            createdAt: new Date().toISOString(),
          },
        ];
        await ctx.db.execute(
          `UPDATE ${table(ctx.db, "rounds")} SET corrections=$3::jsonb,updated_at=now() WHERE company_id=$1 AND id=$2 AND status IN ('running','paused')`,
          [companyId, round.id, JSON.stringify(corrections)],
        );
        await audit(ctx, {
          companyId,
          actingUserId: actor.userId,
          roomId: room.id,
          message: "讨论追加纠偏要求",
          metadata: {
            roundId: round.id,
            correctionId: key,
          },
        });
      });
      announceRoomChanged(ctx, companyId, room.id);
      return response(
        ctx,
        companyId,
        room.id,
        (await getRound(ctx.db, companyId, round.id))!,
      );
    }
    if (room.status === "closed")
      throw conflict("room_closed", "讨论组已关闭。");
    const original = await getMessage(
      ctx.db,
      companyId,
      round.triggerMessageId,
    );
    const replacementBody = (
      "重新讨论原请求：\n" +
      (original?.body ?? "") +
      "\n已追加要求：\n" +
      round.corrections.map((c) => c.body).join("\n") +
      "\n本次纠偏（优先）：\n" +
      body
    ).slice(-20000);
    const messageKey = "steer:" + round.id + ":" + key;
    let message = await getMessageByIdempotencyKey(
      ctx.db,
      companyId,
      room.id,
      messageKey,
    );
    if (message) {
      if (message.authorId !== actor.userId || message.body !== replacementBody)
        throw conflict("idempotency_key_in_use", "此请求编号已经使用。");
      const existing = await getRoundByTriggerMessage(
        ctx.db,
        companyId,
        room.id,
        message.id,
      );
      if (existing) return response(ctx, companyId, room.id, existing);
    }
    const active = await getActiveRound(ctx.db, companyId, room.id);
    if (active && active.id !== round.id)
      throw conflict("round_active", "已有另一轮讨论，请等待结束。");
    if (!message && !["running", "paused"].includes(round.status))
      throw conflict("round_not_running", "本轮已结束，请发起新一轮讨论。");
    const members = await listActiveParticipants(ctx.db, companyId, room.id),
      ids = round.addressedAgentIds
        .slice(0, round.initialAgentCount)
        .filter((id) => members.some((p) => p.agentId === id));
    if (!ids.length) throw conflict("no_members", "原轮次已无可参与成员。");
    if (
      (await countCountedTurns(ctx.db, companyId, room.id)) + ids.length >
      room.maxTotalTurns
    )
      throw conflict("turn_cap_reached", "讨论次数已达上限，请先调整上限。");
    // Persist the replacement request before stopping, so a failed request can be
    // resumed with the same key; the partial unique round index prevents overlap.
    if (!message)
      message = await insertMessage(ctx.db, companyId, {
        roomId: room.id,
        authorKind: "user",
        authorId: actor.userId,
        idempotencyKey: messageKey,
        body: replacementBody,
      });
    if (!message)
      throw conflict("request_conflict", "纠偏请求保存冲突，请重试。");
    if (active) await stopRound(ctx, active, actor.userId);
    const turns = await listTurns(ctx.db, companyId, round.id);
    for (const t of turns)
      if (t.runId) {
        const run = await getRunSnapshot(ctx.db, companyId, t.runId);
        if (run && !isRunTerminal(run.status))
          throw conflict(
            "stop_pending",
            "后台正在停止原执行，请稍后用同一请求重试。",
          );
      }
    const next = await startRound(ctx, {
      room: (await getRoom(ctx.db, companyId, room.id))!,
      startedByUserId: actor.userId,
      triggerMessage: message,
      agentIds: ids,
      askAll: false,
      options: discussionOptions({
        mode: round.mode,
        maxConcurrency: round.maxConcurrency,
      }),
    });
    if (!next) throw conflict("round_active", "已有其他讨论正在执行。");
    return response(ctx, companyId, room.id, next);
  });
};
export const retryTurnRoute: RouteHandler = async ({ ctx, input, actor }) => {
  const companyId = input.companyId,
    room = await loadRoom(ctx, companyId, input.params.roomId);
  requireLevel(actor, "control", room);
  return roomLock(companyId + ":" + room.id, async () => {
    const round = await load(ctx, companyId, room.id, input.params.roundId),
      turn = isUuid(input.params.turnId)
        ? await getTurn(ctx.db, companyId, input.params.turnId)
        : null;
    if (!turn || turn.roundId !== round.id)
      throw new ApiError(404, "turn_not_found", "该成员发言记录不存在。");
    const prior = await ctx.db.query<{
      id: string;
    }>(
      `SELECT id FROM ${table(ctx.db, "rounds")} WHERE company_id=$1 AND room_id=$2 AND retry_of_turn_id=$3::uuid`,
      [companyId, room.id, turn.id],
    );
    if (prior[0])
      return response(
        ctx,
        companyId,
        room.id,
        (await getRound(ctx.db, companyId, prior[0].id))!,
      );
    if (room.status === "closed")
      throw conflict("room_closed", "讨论组已关闭。");
    if (!eligible(turn))
      throw conflict(
        "retry_not_allowed",
        "只能重试失败、未回复或未执行的成员。",
      );
    if (await getActiveRound(ctx.db, companyId, room.id))
      throw conflict("round_active", "请先结束当前轮次，再重试该成员。");
    // A stopped turn can still be cancelling; never overlap it with a retry.
    if (turn.runId) {
      const run = await getRunSnapshot(ctx.db, companyId, turn.runId);
      if (run && !isRunTerminal(run.status))
        throw conflict("stop_pending", "原执行仍在停止，请稍后重试。");
    }
    if (
      !(await listActiveParticipants(ctx.db, companyId, room.id)).some(
        (p) => p.agentId === turn.agentId,
      )
    )
      throw conflict("not_member", "该成员已离开讨论组。");
    const original = await getMessage(
        ctx.db,
        companyId,
        round.triggerMessageId,
      ),
      key = "retry:" + turn.id;
    let message = await getMessageByIdempotencyKey(
      ctx.db,
      companyId,
      room.id,
      key,
    );
    if (!message)
      message = await insertMessage(ctx.db, companyId, {
        roomId: room.id,
        authorKind: "user",
        authorId: actor.userId,
        idempotencyKey: key,
        body: (
          "仅重试第 " +
          round.seq +
          " 轮未完成的成员回复；保留其他成员结果。\n原请求：\n" +
          (original?.body ?? "") +
          "\n后续纠偏要求（优先）：\n" +
          round.corrections.map((c) => c.body).join("\n")
        ).slice(-20000),
      });
    if (!message)
      throw conflict("request_conflict", "重试请求保存冲突，请重试。");
    const next = await startRound(ctx, {
      room,
      startedByUserId: actor.userId,
      triggerMessage: message,
      agentIds: [turn.agentId],
      askAll: false,
      retryOfTurnId: turn.id,
    });
    if (!next) throw conflict("round_active", "已有其他讨论正在执行。");
    return response(ctx, companyId, room.id, next);
  });
};
