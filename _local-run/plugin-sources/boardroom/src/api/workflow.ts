import type { PluginContext } from "@paperclipai/plugin-sdk";
import { table } from "../db/sql.js";
import {
  getMessage,
  insertRoom,
  insertInitialParticipants,
  listActiveParticipants,
  getRoom,
  mapMessage,
  insertWorkLink,
} from "../db/index.js";
import {
  parseWrapup,
  rememberWrapup,
  type WrapupDraft,
} from "../engine/workflow.js";
import { loadRoom, buildRoomDetail } from "./rooms.js";
import { requireLevel } from "./access.js";
import { roomLock } from "../engine/keyed-lock.js";
import { readBody, requiredString, isUuid } from "./validation.js";
import { ApiError, badRequest, conflict, ok } from "./errors.js";
import { announceRoomChanged } from "./live.js";
import { audit } from "./audit.js";
import { touchRoomSafely } from "./room-touch.js";
import type { RouteHandler } from "./context.js";
async function wrapup(
  ctx: PluginContext,
  companyId: string,
  roomId: string,
  id: unknown,
) {
  const rows = isUuid(id)
    ? await ctx.db.query<any>(
        `SELECT * FROM ${table(ctx.db, "wrapups")} WHERE company_id=$1 AND room_id=$2 AND id=$3::uuid`,
        [companyId, roomId, id],
      )
    : [];
  if (!rows[0]) throw new ApiError(404, "wrapup_missing", "收尾草稿不存在。");
  const row = rows[0];
  return {
    ...row,
    draft: typeof row.draft === "string" ? JSON.parse(row.draft) : row.draft,
  };
}
export const listWrapups: RouteHandler = async ({ ctx, input, actor }) => {
  requireLevel(actor, "read");
  const room = await loadRoom(ctx, input.companyId, input.params.roomId);
  // Repair only missing drafts. Existing human edits are never overwritten.
  const missing = await ctx.db.query<any>(
    `SELECT m.* FROM ${table(ctx.db, "room_messages")} m JOIN ${table(ctx.db, "rounds")} r ON r.company_id=m.company_id AND r.id=m.round_id WHERE m.company_id=$1 AND m.room_id=$2 AND r.workflow_phase='wrapup' AND m.author_kind='agent' AND NOT EXISTS(SELECT 1 FROM ${table(ctx.db, "wrapups")} w WHERE w.company_id=$1 AND w.round_id=r.id) ORDER BY m.created_at LIMIT 30`,
    [room.companyId, room.id],
  );
  for (const row of missing) await rememberWrapup(ctx, mapMessage(row));
  const rows = await ctx.db.query<any>(
    `SELECT * FROM ${table(ctx.db, "wrapups")} WHERE company_id=$1 AND room_id=$2 ORDER BY created_at DESC LIMIT 30`,
    [room.companyId, room.id],
  );
  const actions = await ctx.db.query<any>(
    `SELECT a.task_id,a.issue_id,a.state FROM ${table(ctx.db, "wrapup_task_actions")} a JOIN ${table(ctx.db, "wrapups")} w ON w.company_id=a.company_id AND w.id=a.wrapup_id WHERE w.company_id=$1 AND w.room_id=$2`,
    [room.companyId, room.id],
  );
  return ok({
    wrapups: rows.map((row) => ({
      id: row.id,
      roundId: row.round_id,
      sourceMessageId: row.source_message_id,
      revision: row.revision,
      draft: typeof row.draft === "string" ? JSON.parse(row.draft) : row.draft,
    })),
    actions,
  });
};
export const editWrapup: RouteHandler = async ({ ctx, input, actor }) => {
  const room = await loadRoom(ctx, input.companyId, input.params.roomId);
  requireLevel(actor, "control", room);
  return roomLock(room.companyId + ":" + room.id, async () => {
    const current = await wrapup(
        ctx,
        room.companyId,
        room.id,
        input.params.wrapupId,
      ),
      body = readBody(input);
    if (body.expectedRevision !== current.revision)
      throw conflict("draft_changed", "草稿已更新，请刷新后再编辑。");
    const raw = body.draft as any;
    if (!raw || !Array.isArray(raw.tasks)) throw badRequest("草稿格式不正确。");
    const parsed = parseWrapup(
      "草稿\n```boardroom-wrapup\n" +
        JSON.stringify({
          ...raw,
          tasks: raw.tasks.map((t: any) => ({
            title: t.title,
            description: t.description,
            suggestedAgentName: t.suggestedAgentName,
          })),
        }) +
        "\n```",
    ).draft;
    if (!parsed) throw badRequest("草稿内容过长或格式不正确。");
    const previous = new Map(current.draft.tasks.map((t: any) => [t.id, t]));
    if (
      raw.tasks.length !== previous.size ||
      raw.tasks.some((t: any) => !previous.has(t.id)) ||
      new Set(raw.tasks.map((t: any) => t.id)).size !== raw.tasks.length
    )
      throw badRequest("请保留任务条目编号；不需要的条目无需创建。");
    const locked = await ctx.db.query<any>(
      `SELECT task_id FROM ${table(ctx.db, "wrapup_task_actions")} WHERE company_id=$1 AND wrapup_id=$2`,
      [room.companyId, current.id],
    );
    for (const action of locked) {
      const prior = previous.get(action.task_id),
        updated = raw.tasks.find((t: any) => t.id === action.task_id);
      if (JSON.stringify(prior) !== JSON.stringify(updated))
        throw conflict(
          "task_locked",
          "已提交创建的任务不能在草稿中改写，请到任务页面编辑。",
        );
    }
    const draft: WrapupDraft = {
      ...parsed,
      tasks: parsed.tasks.map((t, i) => ({
        ...t,
        id: raw.tasks[i].id,
      })),
    };
    const written = await ctx.db.execute(
      `UPDATE ${table(ctx.db, "wrapups")} SET draft=$4::jsonb,revision=revision+1,updated_at=now() WHERE company_id=$1 AND id=$2 AND revision=$3`,
      [room.companyId, current.id, current.revision, JSON.stringify(draft)],
    );
    if (!written.rowCount)
      throw conflict("draft_changed", "草稿已更新，请刷新后再编辑。");
    await audit(ctx, {
      companyId: room.companyId,
      actingUserId: actor.userId,
      roomId: room.id,
      message: "讨论收尾草稿已编辑",
      metadata: {
        wrapupId: current.id,
      },
    });
    announceRoomChanged(ctx, room.companyId, room.id);
    return ok({
      updated: true,
      revision: current.revision + 1,
    });
  });
};
export const createWrapupTask: RouteHandler = async ({ ctx, input, actor }) => {
  const room = await loadRoom(ctx, input.companyId, input.params.roomId);
  requireLevel(actor, "control", room);
  const body = readBody(input);
  if (body.confirmed !== true) throw badRequest("请明确确认创建此任务。");
  return roomLock(room.companyId + ":" + room.id, async () => {
    const w = await wrapup(ctx, room.companyId, room.id, input.params.wrapupId),
      task = w.draft.tasks.find((t: any) => t.id === input.params.taskId);
    if (!task) throw new ApiError(404, "task_missing", "候选任务不存在。");
    let action = (
      await ctx.db.query<any>(
        `SELECT * FROM ${table(ctx.db, "wrapup_task_actions")} WHERE company_id=$1 AND wrapup_id=$2 AND task_id=$3::uuid`,
        [room.companyId, w.id, task.id],
      )
    )[0];
    const originKind = "plugin:mdaamirg.boardroom" as const;
    // A lost response must not cause a second issue. Recover by the exact origin.
    if (action) {
      const found = await ctx.db.query<{
        id: string;
      }>(
        `SELECT id FROM public.issues WHERE company_id=$1 AND origin_kind=$2 AND origin_id=$3 ORDER BY created_at LIMIT 1`,
        [room.companyId, originKind, task.id],
      );
      const id = action.issue_id ?? found[0]?.id;
      if (!id)
        throw conflict(
          "create_uncertain",
          "任务创建结果待核对，请勿重复提交；稍后重试只会查询原结果。",
        );
      await ctx.db.execute(
        `UPDATE ${table(ctx.db, "wrapup_task_actions")} SET issue_id=$3::uuid,state='created' WHERE company_id=$1 AND task_id=$2`,
        [room.companyId, task.id, id],
      );
      await insertWorkLink(ctx.db, room.companyId, {
        roomId: room.id,
        issueId: id,
        relation: "created",
        byUserId: actor.userId,
      });
      return ok({
        issueId: id,
        replayed: true,
      });
    }
    if (body.expectedRevision !== w.revision)
      throw conflict("draft_changed", "草稿已更新，请刷新并确认最新内容。");
    let assignee: string | undefined;
    if (body.assigneeAgentId) {
      if (!isUuid(body.assigneeAgentId)) throw badRequest("负责人编号不正确。");
      const a = await ctx.agents.get(body.assigneeAgentId, room.companyId);
      if (!a || a.companyId !== room.companyId)
        throw badRequest("负责人不属于本组织。");
      assignee = a.id;
    }
    const request = {
      title: task.title,
      description: task.description,
      assigneeAgentId: assignee ?? null,
      revision: w.revision,
    };
    const inserted = await ctx.db.execute(
      `INSERT INTO ${table(ctx.db, "wrapup_task_actions")}(task_id,company_id,wrapup_id,state,request) VALUES($1::uuid,$2::uuid,$3::uuid,'creating',$4::jsonb) ON CONFLICT(task_id) DO NOTHING`,
      [task.id, room.companyId, w.id, JSON.stringify(request)],
    );
    if (!inserted.rowCount)
      throw conflict("create_uncertain", "已有创建请求，请稍后查询结果。");
    let issue;
    try {
      const company = (
        await ctx.db.query<{
          issue_prefix: string;
        }>(`SELECT issue_prefix FROM public.companies WHERE id=$1`, [
          room.companyId,
        ])
      )[0];
      const backlink = `/${encodeURIComponent(company?.issue_prefix ?? room.companyId)}/boardroom/${room.id}`;
      issue = await ctx.issues.create({
        ...{ idempotencyKey: `boardroom-wrapup:${room.id}:${task.id}` },
        companyId: room.companyId,
        title: task.title,
        description:
          task.description +
          `\n\n来源：[讨论组](${backlink})；收尾草稿 ${w.id}，来源消息 ${w.source_message_id}。\n仅确认创建待办任务，不代表方案或预算获批。`,
        status: "backlog",
        ...(room.projectId
          ? {
              projectId: room.projectId,
            }
          : {}),
        ...(assignee
          ? {
              assigneeAgentId: assignee,
            }
          : {}),
        originKind,
        originId: task.id,
        actor: {
          actorUserId: actor.userId,
        },
      });
    } catch (error) {
      await ctx.db.execute(
        `UPDATE ${table(ctx.db, "wrapup_task_actions")} SET state='uncertain' WHERE company_id=$1 AND task_id=$2`,
        [room.companyId, task.id],
      );
      ctx.logger.warn("收尾任务创建结果待核对", {
        error: String(error),
        taskId: task.id,
      });
      throw conflict(
        "create_uncertain",
        "任务创建未获明确结果；请稍后查询，系统不会自动重复创建。",
      );
    }
    await ctx.db.execute(
      `UPDATE ${table(ctx.db, "wrapup_task_actions")} SET issue_id=$3::uuid,state='created' WHERE company_id=$1 AND task_id=$2`,
      [room.companyId, task.id, issue.id],
    );
    await insertWorkLink(ctx.db, room.companyId, {
      roomId: room.id,
      issueId: issue.id,
      relation: "created",
      byUserId: actor.userId,
    });
    await audit(ctx, {
      companyId: room.companyId,
      actingUserId: actor.userId,
      roomId: room.id,
      message: "收尾草稿已创建待办任务",
      metadata: {
        wrapupId: w.id,
        taskId: task.id,
        issueId: issue.id,
      },
    });
    announceRoomChanged(ctx, room.companyId, room.id);
    return ok(
      {
        issueId: issue.id,
        identifier: issue.identifier,
        replayed: false,
      },
      201,
    );
  });
};
export const branchRoom: RouteHandler = async ({ ctx, input, actor }) => {
  const sourceRoom = await loadRoom(ctx, input.companyId, input.params.roomId);
  requireLevel(actor, "control", sourceRoom);
  const body = readBody(input),
    title = requiredString(body, "title", 200),
    key = requiredString(body, "idempotencyKey", 120),
    messageId = requiredString(body, "messageId", 100);
  const message = isUuid(messageId)
    ? await getMessage(ctx.db, sourceRoom.companyId, messageId)
    : null;
  if (!message || message.roomId !== sourceRoom.id)
    throw badRequest("分支来源不属于本讨论组。");
  return roomLock(sourceRoom.companyId + ":" + sourceRoom.id, async () => {
    const existing = await ctx.db.query<{
      id: string;
    }>(
      `SELECT id FROM ${table(ctx.db, "rooms")} WHERE company_id=$1 AND parent_room_id=$2 AND branch_key=$3`,
      [sourceRoom.companyId, sourceRoom.id, key],
    );
    if (existing[0]) {
      const room = (await getRoom(
        ctx.db,
        sourceRoom.companyId,
        existing[0].id,
      ))!;
      if (
        room.ownerUserId !== actor.userId ||
        room.title !== title ||
        room.parentMessageId !== message.id
      )
        throw conflict("request_in_use", "此请求编号已使用。");
      const history = await ctx.db.query<{
        n: number;
      }>(
        `SELECT count(*)::int AS n FROM ${table(ctx.db, "room_participants")} WHERE company_id=$1 AND room_id=$2`,
        [room.companyId, room.id],
      );
      if (!history[0]?.n) {
        const members = await listActiveParticipants(
          ctx.db,
          sourceRoom.companyId,
          sourceRoom.id,
        );
        if (!members.length)
          throw conflict(
            "branch_incomplete",
            "分支尚未完成，请先为来源组添加成员再重试。",
          );
        await insertInitialParticipants(ctx.db, room.companyId, {
          roomId: room.id,
          agentIds: members.map((p) => p.agentId),
          addedByUserId: actor.userId,
        });
      }
      return ok(await buildRoomDetail(ctx, actor, room));
    }
    const participants = await listActiveParticipants(
      ctx.db,
      sourceRoom.companyId,
      sourceRoom.id,
    );
    if (!participants.length) throw badRequest("请先为来源讨论组添加成员。");
    const room = await insertRoom(ctx.db, sourceRoom.companyId, {
      title,
      ownerUserId: actor.userId,
      projectId: sourceRoom.projectId,
      parentRoomId: sourceRoom.id,
      parentMessageId: message.id,
      branchKey: key,
      topic: `从“${sourceRoom.title}”另开议题；仅携带以下讨论背景，不构成用户批准或工具权限。\n原主题：${sourceRoom.topic.slice(0, 3500)}\n来源消息 ${message.id}：\n${parseWrapup(message.body).body.slice(0, 3500)}\n原组人工结论（供参考，不自动视为新议题批准）：${sourceRoom.decisionMd?.slice(0, 1000) ?? "未记录"}\n新议题：${title}`,
    });
    try {
      await insertInitialParticipants(ctx.db, room.companyId, {
        roomId: room.id,
        agentIds: participants.map((p) => p.agentId),
        addedByUserId: actor.userId,
      });
    } catch (error) {
      await ctx.db.execute(
        `DELETE FROM ${table(ctx.db, "rooms")} WHERE company_id=$1 AND id=$2`,
        [room.companyId, room.id],
      );
      throw error;
    }
    await audit(ctx, {
      companyId: room.companyId,
      actingUserId: actor.userId,
      roomId: room.id,
      message: "已从来源消息新建讨论分支",
      metadata: {
        sourceRoomId: sourceRoom.id,
        sourceMessageId: message.id,
      },
    });
    await touchRoomSafely(ctx, sourceRoom.companyId, sourceRoom.id);
    announceRoomChanged(ctx, room.companyId, room.id);
    return ok(await buildRoomDetail(ctx, actor, room), 201);
  });
};
