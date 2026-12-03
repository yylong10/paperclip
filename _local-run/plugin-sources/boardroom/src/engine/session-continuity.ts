import type { AgentSessionEvent, PluginContext } from "@paperclipai/plugin-sdk";
import { table, type Round, type Turn } from "../db/index.js";

// The canonical mapping already lives on turns. Reuse only the latest attempted
// session for this user, agent and room; never jump over a failure to older memory.
export async function previousSession(
  ctx: PluginContext,
  round: Round,
  turn: Turn,
): Promise<string | null> {
  const rows = await ctx.db.query<Record<string, unknown>>(
    `SELECT t.session_id, t.outcome, t.finished_at
       FROM ${table(ctx.db, "turns")} t
       JOIN ${table(ctx.db, "rounds")} r ON r.company_id=t.company_id AND r.id=t.round_id
      WHERE t.company_id=$1 AND r.company_id=$1 AND r.room_id=$2
        AND r.started_by_user_id=$3 AND t.agent_id=$4 AND t.id<>$5
        AND t.session_id IS NOT NULL AND r.seq<$6
      ORDER BY r.seq DESC, t.ord DESC LIMIT 1`,
    [
      round.companyId,
      round.roomId,
      round.startedByUserId,
      turn.agentId,
      turn.id,
      round.seq,
    ],
  );
  const row = rows[0];
  return row &&
    (row.outcome === "posted" || row.outcome === "silent") &&
    typeof row.session_id === "string"
    ? row.session_id
    : null;
}
export function sessionMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  // This host rejection occurs before wakeup. Never retry provider/network
  // failures: a run may already have been admitted and could be billed twice.
  return /^Session not found: [\w-]+$/.test(message);
}
export async function sendDiscussionTurn(
  ctx: PluginContext,
  round: Round,
  turn: Turn,
  reason: string,
  options: {
    prompt: string;
    onEvent: (event: AgentSessionEvent) => void;
  },
  hooks: {
    save: (id: string) => Promise<unknown>;
    stopped: () => Promise<boolean>;
  },
): Promise<{
  sessionId: string;
  runId: string;
} | null> {
  let sessionId = await previousSession(ctx, round, turn);
  let reused = Boolean(sessionId);
  if (!sessionId)
    sessionId = (
      await ctx.agents.sessions.create(turn.agentId, round.companyId, {
        reason,
      })
    ).sessionId;
  for (;;) {
    await hooks.save(sessionId);
    if (await hooks.stopped()) return null;
    try {
      let expectedRunId: string | null = null;
      const pending: AgentSessionEvent[] = [];
      const onEvent = (event: AgentSessionEvent) => {
        if (event.eventType === "chunk") return; // Raw logs are not safe chat text.
        if (expectedRunId) {
          if (event.runId === expectedRunId) options.onEvent(event);
        } else {
          // A resumed session can still deliver a late event for its old run.
          // Bind notifications to the admitted run before allowing settlement.
          if (pending.length < 16) pending.push(event);
        }
      };
      const result = await ctx.agents.sessions.sendMessage(
        sessionId,
        round.companyId,
        {
          ...options,
          onEvent,
          reason,
        },
      );
      expectedRunId = result.runId;
      for (const event of pending)
        if (event.runId === expectedRunId) options.onEvent(event);
      return {
        sessionId,
        runId: result.runId,
      };
    } catch (error) {
      if (!reused || !sessionMissing(error)) throw error;
      reused = false;
      sessionId = (
        await ctx.agents.sessions.create(turn.agentId, round.companyId, {
          reason,
        })
      ).sessionId;
    }
  }
}
