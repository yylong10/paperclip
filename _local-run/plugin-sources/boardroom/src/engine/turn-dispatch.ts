import { buildPrompt } from "./turn-prompt.js";
import type { PluginContext } from "@paperclipai/plugin-sdk";
import { announceRoomChanged } from "../api/live.js";
import {
  getRound,
  getRoom,
  listActiveParticipants,
  setTurnRunId,
  setTurnSession,
  skipRunningTurn,
  type Round,
  type Turn,
} from "../db/index.js";
import { STOP_CANCEL_REASON } from "../constants.js";
import { cancelSessionRun } from "../host-features.js";
import { sendDiscussionTurn } from "./session-continuity.js";
import { mayAutoHandoff } from "./handoffs.js";
import { table } from "../db/sql.js";

/** What a Turn ended with. `posted` carries the reply text. */
/**
 * The one function that moves a Round forward; every ticket calls it (Round start, a Turn
 * finishing, Resume, the sweep). While the Round is `running` and no Turn is running it starts the
 * next queued Turn (lowest order); when no Turn is left unfinished it completes the Round. A paused,
 * stopped or completed Round is left alone. Safe to call twice: starting a Turn is a guarded
 * single statement.
 */

import { errorMessage, isAgentRefusal } from "./turn-errors.js";
import type {
  SettleTurn,
  FinalizeTurn,
  SessionEventHandler,
} from "./turn-contracts.js";
export function createTurnDispatcher({
  settleTurn,
  finalizeTurn,
  handleSessionEvent,
}: {
  settleTurn: SettleTurn;
  finalizeTurn: FinalizeTurn;
  handleSessionEvent: SessionEventHandler;
}) {
  /**
   * Run one Turn: a new session, one prompt, the run id kept on the Turn. Returns true while the
   * Turn is waiting for the agent, false when no run started and the Turn is already settled:
   * skipped as stopped (the Round was stopped while it was starting), skipped because the host
   * refused the agent, or failed (the caller then continues with the next Turn, which on a stopped
   * Round starts nothing). A Turn is never retried.
   */
  async function dispatchTurn(
    ctx: PluginContext,
    round: Round,
    turn: Turn,
  ): Promise<boolean> {
    const companyId = round.companyId;
    try {
      const room = await getRoom(ctx.db, companyId, round.roomId);
      if (!room) throw new Error("The Room no longer exists");
      if (turn.ord > round.initialAgentCount) {
        const active = await listActiveParticipants(ctx.db, companyId, room.id);
        if (
          !(await mayAutoHandoff(ctx, room, round)) ||
          !active.some((p) => p.agentId === turn.agentId)
        ) {
          await skipTurn(
            ctx,
            companyId,
            turn.id,
            "自动交接授权已失效或成员已移出讨论组",
          );
          return false;
        }
      }
      round = (await getRound(ctx.db, companyId, round.id))!;
      const received = round.corrections ?? [];
      await ctx.db.execute(
        `UPDATE ${table(ctx.db, "turns")} SET correction_ids=$3::jsonb WHERE company_id=$1 AND id=$2 AND status='running'`,
        [companyId, turn.id, JSON.stringify(received.map((c) => c.id))],
      );
      const prompt = await buildPrompt(ctx, room, round, turn);
      const reason = `Boardroom: ${room.title}`;
      const sent = await sendDiscussionTurn(
        ctx,
        round,
        turn,
        reason,
        {
          prompt,
          onEvent: (event) =>
            handleSessionEvent(ctx, companyId, turn.id, event),
        },
        {
          save: (sessionId) =>
            setTurnSession(ctx.db, companyId, turn.id, sessionId),
          stopped: () => roundIsStopped(ctx, companyId, round.id),
        },
      );
      // A Stop that landed while this Turn was starting found nothing to cancel: start no run.
      if (!sent) {
        if (
          await skipRunningTurn(ctx.db, companyId, turn.id, {
            reason: "stopped",
          })
        ) {
          await finalizeTurn(ctx, companyId, turn.id, {
            advance: false,
          });
        }
        return false;
      }
      const { runId, sessionId } = sent;
      try {
        await setTurnRunId(ctx.db, companyId, turn.id, runId);
      } catch (error) {
        // The agent is already running; the run id also arrives with its completion event.
        ctx.logger.warn("Boardroom could not store a run id", {
          turnId: turn.id,
          runId,
          error: errorMessage(error),
        });
      }
      // A Stop that landed during the send had no run to cancel yet: cancel it now. The Turn then
      // settles from the cancelled run like any stopped Turn. Without a host cancel, Stop answered
      // `fallback` with no run id and the page cancels the run by its id: announce the Room so the
      // page re-reads and finds it. A run nobody cancels settles like one whose cancel failed.
      if (await roundIsStopped(ctx, companyId, round.id)) {
        const cancel = await cancelSessionRun(
          ctx,
          sessionId,
          companyId,
          STOP_CANCEL_REASON,
        );
        if (cancel === "fallback") {
          ctx.logger.info(
            "Boardroom left a run that started after its Round was stopped to the page to cancel",
            {
              turnId: turn.id,
              runId,
            },
          );
        } else if (cancel === "failed") {
          ctx.logger.warn(
            "Boardroom could not cancel a run that started after its Round was stopped",
            {
              turnId: turn.id,
              runId,
            },
          );
        }
        announceRoomChanged(ctx, companyId, round.roomId);
      }
      return true;
    } catch (error) {
      ctx.logger.warn("Boardroom could not run a Turn", {
        turnId: turn.id,
        error: errorMessage(error),
      });
      if (isAgentRefusal(error)) {
        // A rejected send (budget, paused agent, not invokable) is a skipped Turn with the host's own words.
        await skipTurn(ctx, companyId, turn.id, errorMessage(error));
      } else {
        // Anything else (a scope error, a host fault) is a failed Turn with the real error text, not a claim about the agent.
        await settleTurn(
          ctx,
          companyId,
          turn.id,
          {
            outcome: "failed",
            hostMessage: errorMessage(error),
          },
          {
            advance: false,
          },
        );
      }
      return false;
    }
  }

  /** Whether the Round was stopped meanwhile. A failed read counts as not stopped (the Turn goes ahead as before). */

  /** Whether the Round was stopped meanwhile. A failed read counts as not stopped (the Turn goes ahead as before). */
  async function roundIsStopped(
    ctx: PluginContext,
    companyId: string,
    roundId: string,
  ): Promise<boolean> {
    try {
      return (await getRound(ctx.db, companyId, roundId))?.status === "stopped";
    } catch {
      return false;
    }
  }

  /** Skip a running Turn whose session or send the host refused: no run started, so it is not counted. */

  /** Skip a running Turn whose session or send the host refused: no run started, so it is not counted. */
  async function skipTurn(
    ctx: PluginContext,
    companyId: string,
    turnId: string,
    hostMessage: string,
  ): Promise<void> {
    if (
      !(await skipRunningTurn(ctx.db, companyId, turnId, {
        reason: "not_invokable",
        hostMessage,
      }))
    )
      return;
    await finalizeTurn(ctx, companyId, turnId, {
      advance: false,
    });
  }

  /** Turn a live session event into a settlement. Only `done` and `error` end a Turn. */
  return {
    dispatchTurn,
  };
}
