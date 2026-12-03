import type { AgentSessionEvent, PluginContext } from "@paperclipai/plugin-sdk";
import { announceRoomChanged } from "../api/live.js";
import { getRound, getRunSnapshot, getTurn } from "../db/index.js";
import { runErrorText } from "./run-error.js";
import { isUuid } from "../api/validation.js";
import { errorMessage } from "./turn-errors.js";
import type { SettleTurn, TurnSettlement } from "./turn-contracts.js";
export function createTurnEvents({ settleTurn }: { settleTurn: SettleTurn }) {
  function handleSessionEvent(
    ctx: PluginContext,
    companyId: string,
    turnId: string,
    event: AgentSessionEvent,
  ): void {
    if (event.eventType === "status") {
      void getRoundForStatus(ctx, companyId, turnId);
      return;
    }
    // Losing the event transport does not mean the billed agent run failed.
    // Leave it running for the durable run-event handler / recovery sweep.
    if (event.payload?.reason === "delivery_unavailable") {
      ctx.logger.warn(
        "Boardroom live delivery interrupted; durable recovery owns settlement",
        {
          turnId,
          runId: event.runId,
        },
      );
      return;
    }
    let settlement: TurnSettlement | Promise<TurnSettlement>;
    if (event.eventType === "done") {
      const text = event.message ?? "";
      // Some providers omit finalText from the live status notification. Recovery
      // reads the canonical result_json.summary instead of losing a valid reply.
      if (!text.trim()) return;
      settlement = {
        outcome: "posted",
        text,
        runId: event.runId,
      };
    } else if (event.eventType === "error") {
      settlement = failedRunSettlement(ctx, companyId, event);
    } else {
      return;
    }
    void Promise.resolve(settlement)
      .then((resolved) => settleTurn(ctx, companyId, turnId, resolved))
      .catch((error: unknown) => {
        ctx.logger.error("Boardroom could not settle a Turn", {
          turnId,
          error: errorMessage(error),
        });
      });
  }
  async function getRoundForStatus(
    ctx: PluginContext,
    companyId: string,
    turnId: string,
  ): Promise<void> {
    try {
      const turn = await getTurn(ctx.db, companyId, turnId);
      if (!turn || turn.status !== "running") return;
      const round = await getRound(ctx.db, companyId, turn.roundId);
      if (round) announceRoomChanged(ctx, companyId, round.roomId);
    } catch (error) {
      ctx.logger.warn("Boardroom could not refresh run status", {
        turnId,
        error: errorMessage(error),
      });
    }
  }

  /** What a failed Turn says when the run's own error is not known (the host's live event text is `Run <status>`). */

  /** What a failed Turn says when the run's own error is not known (the host's live event text is `Run <status>`). */
  const RUN_FAILED = "Run failed";

  /**
   * The settlement for a live `error` event. Its text is only `Run <status>`; the run's real error
   * (`heartbeat_runs.error`, the reason the run page shows) comes in the event payload. When the
   * payload has none, it is read from the run row; failing that, the event's text, then "Run failed".
   */

  /**
   * The settlement for a live `error` event. Its text is only `Run <status>`; the run's real error
   * (`heartbeat_runs.error`, the reason the run page shows) comes in the event payload. When the
   * payload has none, it is read from the run row; failing that, the event's text, then "Run failed".
   */
  async function failedRunSettlement(
    ctx: PluginContext,
    companyId: string,
    event: AgentSessionEvent,
  ): Promise<TurnSettlement> {
    let hostMessage = runErrorText(event.payload?.error);
    if (!hostMessage && isUuid(event.runId)) {
      try {
        hostMessage = runErrorText(
          (await getRunSnapshot(ctx.db, companyId, event.runId))?.error,
        );
      } catch (error) {
        ctx.logger.warn("Boardroom could not read a failed run's error", {
          runId: event.runId,
          error: errorMessage(error),
        });
      }
    }
    return {
      outcome: "failed",
      runId: event.runId,
      hostMessage: hostMessage ?? runErrorText(event.message) ?? RUN_FAILED,
    };
  }

  /**
   * Settlements running in this worker, by Turn id. The host sends a run's live `done` just before its
   * `agent.run.finished`, so the run event handler usually arrives while the live settlement is still
   * saving the reply; it waits on these (`settlementsInFlight`) and then does the host part, which the
   * live callback is not allowed to do. Module state, like the worker process it models.
   */
  return {
    handleSessionEvent,
  };
}
