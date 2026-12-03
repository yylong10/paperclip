import type { PluginContext } from "@paperclipai/plugin-sdk";
import { type RoomMessage, table, isoTimestamp } from "../db/index.js";
import { parseWrapup } from "./workflow.js";
import {
  parseReplyMemory,
  type MemoryEntry,
  memoryContext,
} from "./memory-format.js";
export async function rememberMessage(
  ctx: PluginContext,
  message: RoomMessage,
): Promise<void> {
  const parsed =
    message.authorKind === "agent"
      ? {
          ...parseReplyMemory(message.body),
          body: parseWrapup(message.body).body,
        }
      : {
          body: message.body,
          note: null,
        };
  const excerpt =
    parsed.body.length <= 800
      ? parsed.body
      : parsed.body.slice(0, 580) +
        "\n[…原文节选…]\n" +
        parsed.body.slice(-160);
  await ctx.db.execute(
    `INSERT INTO ${table(ctx.db, "discussion_memory")} (company_id,room_id,source_message_id,author_id,kind,summary,questions,disagreements)
    VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb) ON CONFLICT (company_id,room_id,source_message_id) DO NOTHING`,
    [
      message.companyId,
      message.roomId,
      message.id,
      message.authorId,
      parsed.note
        ? "model_summary"
        : message.authorKind === "user"
          ? "user_excerpt"
          : "agent_excerpt",
      parsed.note?.summary ?? excerpt,
      JSON.stringify(parsed.note?.questions ?? []),
      JSON.stringify(parsed.note?.disagreements ?? []),
    ],
  );
}

/** Backfill is incremental and restart-safe; dismissed rows are never recreated. */
export async function backfillMemory(
  ctx: PluginContext,
  companyId: string,
  roomId: string,
): Promise<number> {
  const rows = await ctx.db.query<Record<string, unknown>>(
    `SELECT m.* FROM ${table(ctx.db, "room_messages")} m
    WHERE m.company_id=$1 AND m.room_id=$2 AND NOT EXISTS (SELECT 1 FROM ${table(ctx.db, "discussion_memory")} d WHERE d.company_id=$1 AND d.room_id=$2 AND d.source_message_id=m.id)
    ORDER BY m.created_at,m.id LIMIT 50`,
    [companyId, roomId],
  );
  // Runtime mapping matches db/messages.ts without introducing a module cycle.
  for (const row of rows)
    await rememberMessage(ctx, {
      replyToMessageId: row.reply_to_message_id
        ? String(row.reply_to_message_id)
        : null,
      id: String(row.id),
      companyId,
      roomId,
      authorKind: row.author_kind as "agent" | "user",
      authorId: String(row.author_id),
      body: String(row.body),
      createdAt: isoTimestamp(row.created_at),
      roundId: row.round_id ? String(row.round_id) : null,
      turnId: row.turn_id ? String(row.turn_id) : null,
      runId: row.run_id ? String(row.run_id) : null,
      idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    });
  return rows.length;
}
export async function readMemory(
  ctx: PluginContext,
  companyId: string,
  roomId: string,
  includeDismissed = false,
): Promise<MemoryEntry[]> {
  const rows = await ctx.db.query<Record<string, unknown>>(
    `SELECT * FROM ${table(ctx.db, "discussion_memory")} WHERE company_id=$1 AND room_id=$2${includeDismissed ? "" : " AND NOT dismissed"} ORDER BY pinned DESC, (NOT resolved AND (jsonb_array_length(questions)>0 OR jsonb_array_length(disagreements)>0)) DESC, CASE WHEN NOT resolved AND (jsonb_array_length(questions)>0 OR jsonb_array_length(disagreements)>0) THEN created_at END ASC,created_at DESC,id DESC LIMIT 200`,
    [companyId, roomId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    sourceMessageId: String(r.source_message_id),
    authorId: String(r.author_id),
    kind: String(r.kind),
    summary: String(r.summary),
    questions:
      typeof r.questions === "string" ? JSON.parse(r.questions) : r.questions,
    disagreements:
      typeof r.disagreements === "string"
        ? JSON.parse(r.disagreements)
        : r.disagreements,
    pinned: r.pinned === true,
    resolved: r.resolved === true,
    dismissed: r.dismissed === true,
    createdAt: isoTimestamp(r.created_at),
  }));
}
export async function roomMemoryContext(
  ctx: PluginContext,
  companyId: string,
  roomId: string,
): Promise<string> {
  await backfillMemory(ctx, companyId, roomId);
  const entries = await readMemory(ctx, companyId, roomId);
  return memoryContext(
    [...entries].sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    ),
  );
}
