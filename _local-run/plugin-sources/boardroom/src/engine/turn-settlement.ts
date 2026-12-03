import type { PluginContext } from "@paperclipai/plugin-sdk";
import { audit } from "../api/audit.js";
import { announceRoomChanged } from "../api/live.js";
import { touchRoomSafely } from "../api/room-touch.js";
import {
  claimTurnFinalization,
  listUnfinalizedTurns,
  finishRunningTurn,
  getRound,
  getTurn,
  insertMessage,
  listIdleRunningRounds,
  markPostedTurnFailed,
  setTurnMessage,
} from "../db/index.js";
import { isUuid } from "../api/validation.js";
import { rememberMessage } from "./memory.js";
import { rememberWrapup } from "./workflow.js";
import { errorMessage, hostAcceptsCalls } from "./turn-errors.js";
import type { AdvanceRound, TurnSettlement } from "./turn-contracts.js";
export function createTurnSettlement({
  advanceRound,
}: {
  advanceRound: AdvanceRound;
}) {
  /**
   * Settlements running in this worker, by Turn id. The host sends a run's live `done` just before its
   * `agent.run.finished`, so the run event handler usually arrives while the live settlement is still
   * saving the reply; it waits on these (`settlementsInFlight`) and then does the host part, which the
   * live callback is not allowed to do. Module state, like the worker process it models.
   */
  const inFlightSettlements = new Map<string, Set<Promise<boolean>>>();

  /**
   * Wait until every settlement of this Turn running in this worker has ended, or `timeoutMs` has passed.
   * Never throws. Settlements in another worker process are not seen; the caller polls the database for those.
   */

  async function settlementsInFlight(
    turnId: string,
    timeoutMs: number,
  ): Promise<void> {
    const running = inFlightSettlements.get(turnId);
    if (!running || running.size === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, timeoutMs));
    });
    try {
      await Promise.race([Promise.allSettled([...running]), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
  function settleTurn(
    ctx: PluginContext,
    companyId: string,
    turnId: string,
    settlement: TurnSettlement,
    options: {
      advance?: boolean;
    } = {},
  ): Promise<boolean> {
    const work = settleTurnOnce(ctx, companyId, turnId, settlement, options);
    let running = inFlightSettlements.get(turnId);
    if (!running) inFlightSettlements.set(turnId, (running = new Set()));
    running.add(work);
    const done = () => {
      running.delete(work);
      if (running.size === 0 && inFlightSettlements.get(turnId) === running)
        inFlightSettlements.delete(turnId);
    };
    work.then(done, done);
    return work;
  }
  async function settleTurnOnce(
    ctx: PluginContext,
    companyId: string,
    turnId: string,
    settlement: TurnSettlement,
    options: {
      advance?: boolean;
    },
  ): Promise<boolean> {
    const claimedRunId = isUuid(settlement.runId) ? settlement.runId : null;
    const won = await finishRunningTurn(ctx.db, companyId, turnId, {
      outcome: settlement.outcome,
      runId: claimedRunId,
      hostMessage:
        settlement.outcome === "failed"
          ? (settlement.hostMessage ?? null)
          : null,
    });
    if (!won) return false;
    const turn = await getTurn(ctx.db, companyId, turnId);
    if (!turn) return true;
    const round = await getRound(ctx.db, companyId, turn.roundId);
    if (!round) return true;
    if (settlement.outcome === "posted") {
      try {
        const message = await insertMessage(ctx.db, companyId, {
          roomId: round.roomId,
          authorKind: "agent",
          authorId: turn.agentId,
          body: settlement.text,
          roundId: round.id,
          turnId: turn.id,
          runId: turn.runId,
        });
        if (!message) throw new Error("The reply was not saved");
        await setTurnMessage(ctx.db, companyId, turn.id, message.id);
        await rememberWrapup(ctx, message).catch((error) =>
          ctx.logger.warn("收尾草稿稍后从来源恢复", {
            error: errorMessage(error),
          }),
        );
        await rememberMessage(ctx, message).catch((error) =>
          ctx.logger.warn(
            "Boardroom memory will be recovered from its source message",
            {
              messageId: message.id,
              error: errorMessage(error),
            },
          ),
        );
        await touchRoomSafely(ctx, companyId, round.roomId);
      } catch (error) {
        ctx.logger.error("Boardroom could not save a reply", {
          turnId,
          error: errorMessage(error),
        });
        const hostMessage = "The reply could not be saved";
        await markPostedTurnFailed(
          ctx.db,
          companyId,
          turn.id,
          hostMessage,
        ).catch(() => false);
      }
    }
    await finalizeTurn(ctx, companyId, turnId, {
      advance: options.advance !== false,
    });
    return true;
  }

  /**
   * The host part of settling a finished Turn: the activity entry, closing the session, the live
   * update and advancing the Round. These are worker-to-host calls, which the host admits only
   * inside an invocation for the company (or for a company with a plugin configuration row). A
   * live session event is neither, so there the Turn stays `host_pending` and a later signal that
   * is inside an invocation finishes it: the run's `agent.run.finished` (which waits for the live
   * settlement to finish saving, see `handleRunEvent`), an API request, or the sweep for a company
   * with a configuration row. Done once: the
   * `host_pending` claim decides. Returns true when this call did it.
   */

  async function finalizeTurn(
    ctx: PluginContext,
    companyId: string,
    turnId: string,
    options: {
      advance?: boolean;
    } = {},
  ): Promise<boolean> {
    if (!(await hostAcceptsCalls(ctx, companyId))) return false;
    if (!(await claimTurnFinalization(ctx.db, companyId, turnId))) return false;
    const turn = await getTurn(ctx.db, companyId, turnId);
    if (!turn) return true;
    const round = await getRound(ctx.db, companyId, turn.roundId);
    if (!round) return true;
    const outcome = turn.outcome ?? "failed";
    await audit(ctx, {
      companyId,
      actingUserId: null,
      roomId: round.roomId,
      message: `Turn ${outcome}`,
      metadata: {
        roundId: round.id,
        turnId: turn.id,
        agentId: turn.agentId,
        runId: turn.runId,
        outcome,
        messageId: turn.messageId,
        ...(turn.skipReason
          ? {
              skipReason: turn.skipReason,
            }
          : {}),
        ...(turn.hostMessage
          ? {
              hostMessage: turn.hostMessage,
            }
          : {}),
      },
    });
    if (turn.sessionId && outcome !== "posted" && outcome !== "silent") {
      try {
        await ctx.agents.sessions.close(turn.sessionId, companyId);
      } catch (error) {
        ctx.logger.warn("Boardroom could not close a session", {
          turnId,
          sessionId: turn.sessionId,
          error: errorMessage(error),
        });
      }
    }
    announceRoomChanged(ctx, companyId, round.roomId);
    if (options.advance !== false) await advanceRound(ctx, companyId, round.id);
    return true;
  }
  async function finishPendingHostWork(
    ctx: PluginContext,
    companyId: string,
  ): Promise<void> {
    try {
      const turns = await listUnfinalizedTurns(ctx.db, companyId);
      const rounds = await listIdleRunningRounds(ctx.db, companyId);
      if (turns.length === 0 && rounds.length === 0) return;
      if (!(await hostAcceptsCalls(ctx, companyId))) return;
      for (const turn of turns) await finalizeTurn(ctx, companyId, turn.id);
      for (const round of rounds) await advanceRound(ctx, companyId, round.id);
    } catch (error) {
      ctx.logger.error("Boardroom could not finish pending host work", {
        companyId,
        error: errorMessage(error),
      });
    }
  }
  return {
    settleTurn,
    finalizeTurn,
    settlementsInFlight,
    finishPendingHostWork,
  };
}
