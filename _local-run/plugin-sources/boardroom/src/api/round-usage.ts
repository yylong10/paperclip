import type { RoundUsageResponse } from "./types.js";
import { getRound } from "../db/index.js";
import { table } from "../db/sql.js";
import { loadRoom } from "./rooms.js";
import { requireLevel } from "./access.js";
import { ApiError, ok } from "./errors.js";
import { isUuid } from "./validation.js";
import type { RouteHandler } from "./context.js";
export const getRoundUsage: RouteHandler = async ({ ctx, input, actor }) => {
  requireLevel(actor, "read");
  const room = await loadRoom(ctx, input.companyId, input.params.roomId);
  const round = isUuid(input.params.roundId)
    ? await getRound(ctx.db, room.companyId, input.params.roundId)
    : null;
  if (!round || round.roomId !== room.id)
    throw new ApiError(404, "round_not_found", "轮次不存在。");
  const rows = await ctx.db.query<any>(
    `SELECT t.agent_id,COALESCE(c.provider,'尚无记录') AS provider,COALESCE(c.model,'尚无记录') AS model,COUNT(DISTINCT t.run_id)::int AS calls,COUNT(c.id)::int AS receipts,COALESCE(SUM(c.cost_cents),0) AS cost_cents,COALESCE(SUM(c.input_tokens),0)::bigint AS input_tokens,COALESCE(SUM(c.cached_input_tokens),0)::bigint AS cached_input_tokens,COALESCE(SUM(c.output_tokens),0)::bigint AS output_tokens,(COUNT(c.id) FILTER(WHERE c.billing_type LIKE 'subscription%'))::int AS subscription_events,(COUNT(c.id) FILTER(WHERE c.cost_status='unpriced' OR c.billing_type='unknown'))::int AS unpriced FROM ${table(ctx.db, "turns")} t LEFT JOIN public.cost_events c ON c.company_id=t.company_id AND c.heartbeat_run_id=t.run_id WHERE t.company_id=$1 AND t.round_id=$2 GROUP BY t.agent_id,c.provider,c.model ORDER BY t.agent_id,c.provider,c.model`,
    [room.companyId, round.id],
  );
  const agents = new Map<string, string>();
  for (const row of rows)
    if (!agents.has(row.agent_id)) {
      const a = await ctx.agents
        .get(row.agent_id, room.companyId)
        .catch(() => null);
      agents.set(row.agent_id, a?.name ?? "成员");
    }
  const models = rows.map((r) => ({
    agentId: r.agent_id,
    agentName: agents.get(r.agent_id) ?? "成员",
    provider: r.provider,
    model: r.model,
    calls: Number(r.calls),
    receipts: Number(r.receipts),
    costCents: Number(r.cost_cents),
    inputTokens: Number(r.input_tokens),
    cachedInputTokens: Number(r.cached_input_tokens),
    outputTokens: Number(r.output_tokens),
    subscriptionEvents: Number(r.subscription_events),
    unpriced: Number(r.unpriced),
  }));
  const totals = (
    await ctx.db.query<any>(
      `SELECT COUNT(*)::int AS turns,COUNT(run_id)::int AS calls,(COUNT(*) FILTER(WHERE run_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.cost_events c WHERE c.company_id=$1 AND c.heartbeat_run_id=t.run_id)))::int AS missing_receipts FROM ${table(ctx.db, "turns")} t WHERE company_id=$1 AND round_id=$2`,
      [room.companyId, round.id],
    )
  )[0];
  return ok({
    roundId: round.id,
    seq: round.seq,
    models,
    totals: {
      turns: Number(totals?.turns ?? 0),
      calls: Number(totals?.calls ?? 0),
      missingReceipts: Number(totals?.missing_receipts ?? 0),
      costCents: models.reduce((n, m) => n + m.costCents, 0),
      inputTokens: models.reduce((n, m) => n + m.inputTokens, 0),
      cachedInputTokens: models.reduce((n, m) => n + m.cachedInputTokens, 0),
      outputTokens: models.reduce((n, m) => n + m.outputTokens, 0),
    },
    subscriptionQuotaAttributionAvailable: false,
  } satisfies RoundUsageResponse);
};
