import type { MemoryResponse } from "./types.js";
import type { RouteHandler } from "./context.js";
import { requireLevel } from "./access.js";
import { loadRoom } from "./rooms.js";
import { badRequest, ok, ApiError } from "./errors.js";
import { readBody, isUuid } from "./validation.js";
import { table, getMessage } from "../db/index.js";
import { backfillMemory, readMemory } from "../engine/memory.js";
import { toMessageViews } from "./message-view.js";
import { audit } from "./audit.js";
import { announceRoomChanged } from "./live.js";
export const getMemory: RouteHandler = async ({ ctx, input, actor }) => {
  requireLevel(actor, "read");
  const room = await loadRoom(ctx, input.companyId, input.params.roomId);
  const backfilled = await backfillMemory(ctx, input.companyId, room.id);
  return ok({
    entries: await readMemory(ctx, input.companyId, room.id, true),
    backfillMayRemain: backfilled === 50,
  } satisfies MemoryResponse);
};
export const patchMemory: RouteHandler = async ({ ctx, input, actor }) => {
  const room = await loadRoom(ctx, input.companyId, input.params.roomId);
  requireLevel(actor, "control", room);
  const body = readBody(input),
    id = input.params.memoryId;
  if (!isUuid(id)) throw badRequest("记忆条目无效");
  const keys = Object.keys(body).filter((k) => k !== "companyId");
  if (
    !keys.length ||
    keys.some(
      (k) =>
        !["pinned", "resolved", "dismissed"].includes(k) ||
        typeof body[k] !== "boolean",
    )
  )
    throw badRequest("只能设置置顶、已处理或移出工作记忆");
  const set = keys.map((k, i) => `${k}=$${i + 4}`).join(",");
  const { rowCount } = await ctx.db.execute(
    `UPDATE ${table(ctx.db, "discussion_memory")} SET ${set},updated_at=now() WHERE company_id=$1 AND room_id=$2 AND id=$3`,
    [input.companyId, room.id, id, ...keys.map((k) => body[k])],
  );
  if (!rowCount) throw new ApiError(404, "memory_not_found", "未找到讨论记忆");
  await audit(ctx, {
    companyId: input.companyId,
    roomId: room.id,
    actingUserId: actor.userId,
    message: "讨论记忆已更新",
    metadata: {
      memoryId: id,
      ...Object.fromEntries(keys.map((k) => [k, body[k]])),
    },
  });
  announceRoomChanged(ctx, input.companyId, room.id);
  return ok({
    updated: true,
  });
};
export const getSourceMessage: RouteHandler = async ({ ctx, input, actor }) => {
  requireLevel(actor, "read");
  const room = await loadRoom(ctx, input.companyId, input.params.roomId);
  const id = input.params.messageId;
  const message = isUuid(id)
    ? await getMessage(ctx.db, input.companyId, id)
    : null;
  if (!message || message.roomId !== room.id)
    throw new ApiError(404, "message_not_found", "来源消息不存在");
  return ok({
    message: (await toMessageViews(ctx, input.companyId, [message]))[0],
  });
};
