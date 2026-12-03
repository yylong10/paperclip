import { PROMPT_MESSAGE_FETCH } from "./turn-prompt.js";
import type { PluginContext } from "@paperclipai/plugin-sdk";
import { audit } from "../api/audit.js";
import { announceRoomChanged } from "../api/live.js";
import { touchRoomSafely } from "../api/room-touch.js";
import { toMessageViews } from "../api/message-view.js";
import {
  countMessages,
  countCountedTurns,
  listTurns,
  countUnfinishedTurns,
  getRound,
  getRoom,
  insertRound,
  listMessagesPage,
  nextRoundSeq,
  setRoundStatus,
  startNextTurn,
  type Room,
  type Round,
  type RoomMessage,
  type Turn,
} from "../db/index.js";
import {
  discussionOptions,
  type DiscussionOptions,
} from "./discussion-options.js";
import { planHandoffs, reconcileRoundTurns } from "./handoffs.js";
import { roomMemoryContext } from "./memory.js";
import { quotedContext } from "./quoted-context.js";
/** What a Turn ended with. `posted` carries the reply text. */
/**
 * The one function that moves a Round forward; every ticket calls it (Round start, a Turn
 * finishing, Resume, the sweep). While the Round is `running` and no Turn is running it starts the
 * next queued Turn (lowest order); when no Turn is left unfinished it completes the Round. A paused,
 * stopped or completed Round is left alone. Safe to call twice: starting a Turn is a guarded
 * single statement.
 */
import { withRoundLock } from "./keyed-lock.js";
import type { DispatchTurn } from "./turn-contracts.js";
export function createRoundScheduler({
  dispatchTurn,
}: {
  dispatchTurn: DispatchTurn;
}) {
  async function startRound(
    ctx: PluginContext,
    input: {
      workflowPhase?: "review" | "wrapup";
      sourceRoundId?: string;
      retryOfTurnId?: string;
      room: Room;
      startedByUserId: string;
      triggerMessage: RoomMessage;
      agentIds: readonly string[];
      askAll: boolean;
      options?: DiscussionOptions;
    },
  ): Promise<Round | null> {
    const { room, triggerMessage } = input;
    const companyId = room.companyId;
    const seq = await nextRoundSeq(ctx.db, companyId, room.id);
    const options = discussionOptions(input.options ?? {});
    const remaining =
      room.maxTotalTurns -
      (await countCountedTurns(ctx.db, companyId, room.id)) -
      input.agentIds.length;
    if (remaining < 0) throw new Error("讨论次数已达到上限");
    options.maxHandoffs = Math.min(options.maxHandoffs, remaining);
    // Retain the user's opt-in even if the room cap leaves zero extra turns;
    // visibility must explain the cap rather than claim the user disabled it.
    let promptSnapshot = null;
    if (options.mode === "parallel") {
      const page = await listMessagesPage(ctx.db, companyId, room.id, {
        limit: PROMPT_MESSAGE_FETCH,
      });
      const quoted = await quotedContext(
        ctx,
        companyId,
        room.id,
        await toMessageViews(ctx, companyId, page.messages),
        triggerMessage,
      );
      promptSnapshot = {
        topic: room.topic,
        decisionMd: room.decisionMd,
        decisionAt: room.decisionAt,
        request: quoted.request,
        memoryContext: await roomMemoryContext(ctx, companyId, room.id),
        messages: quoted.messages.map((m) => ({
          author:
            m.authorKind === "agent"
              ? (m.authorName ?? "Agent")
              : m.authorId === room.ownerUserId
                ? "Owner"
                : "Board member",
          body: m.body,
        })),
        omittedCount: Math.max(
          0,
          (await countMessages(ctx.db, companyId, room.id)) -
            page.messages.length,
        ),
      };
    }
    const round = await insertRound(ctx.db, companyId, {
      roomId: room.id,
      seq,
      startedByUserId: input.startedByUserId,
      triggerMessageId: triggerMessage.id,
      askAll: input.askAll,
      addressedAgentIds: [...input.agentIds],
      options,
      promptSnapshot,
      retryOfTurnId: input.retryOfTurnId,
      workflowPhase: input.workflowPhase,
      sourceRoundId: input.sourceRoundId,
    });
    if (!round) return null;
    await reconcileRoundTurns(ctx, round);
    await touchRoomSafely(ctx, companyId, room.id);
    await audit(ctx, {
      companyId,
      actingUserId: input.startedByUserId,
      roomId: room.id,
      message: "Round started",
      metadata: {
        roundId: round.id,
        seq: round.seq,
        triggerMessageId: triggerMessage.id,
        addressedAgentIds: round.addressedAgentIds,
        askAll: round.askAll,
        mode: options.mode,
        maxConcurrency: options.maxConcurrency,
        autoHandoff: options.autoHandoff,
        maxHandoffs: options.maxHandoffs,
      },
    });
    announceRoomChanged(ctx, companyId, room.id);
    await advanceRound(ctx, companyId, round.id);
    return round;
  }
  async function advanceRound(
    ctx: PluginContext,
    companyId: string,
    roundId: string,
  ): Promise<void> {
    await withRoundLock(companyId, roundId, () =>
      advanceRoundLocked(ctx, companyId, roundId),
    );
  }
  async function advanceRoundLocked(
    ctx: PluginContext,
    companyId: string,
    roundId: string,
  ): Promise<void> {
    for (;;) {
      let round = await getRound(ctx.db, companyId, roundId);
      if (!round || round.status !== "running") return;
      await reconcileRoundTurns(ctx, round);
      const room = await getRoom(ctx.db, companyId, round.roomId);
      if (!room) return;
      round = await planHandoffs(ctx, room, round);
      const turns = await listTurns(ctx.db, companyId, round.id);
      const initialPending = turns.some(
        (t) => t.ord <= round!.initialAgentCount && t.status !== "finished",
      );
      const concurrency =
        round.mode === "parallel" && initialPending ? round.maxConcurrency : 1;
      const claimed: Turn[] = [];
      for (let i = 0; i < concurrency; i++) {
        const turn = await startNextTurn(
          ctx.db,
          companyId,
          roundId,
          concurrency,
        );
        if (!turn) break;
        claimed.push(turn);
      }
      if (claimed.length) {
        announceRoomChanged(ctx, companyId, room.id);
        const results = await Promise.all(
          claimed.map((t) => dispatchTurn(ctx, round!, t)),
        );
        if (results.every(Boolean)) return;
        continue;
      }
      if ((await countUnfinishedTurns(ctx.db, companyId, roundId)) > 0) return; // A Turn is running.

      const completed = await setRoundStatus(
        ctx.db,
        companyId,
        roundId,
        "completed",
        {
          expectedFrom: ["running"],
        },
      );
      if (completed) {
        await touchRoomSafely(ctx, companyId, round.roomId);
        await audit(ctx, {
          companyId,
          actingUserId: null,
          roomId: round.roomId,
          message: "Round completed",
          metadata: {
            roundId,
            seq: round.seq,
          },
        });
        announceRoomChanged(ctx, companyId, round.roomId);
      }
      return;
    }
  }

  /**
   * Run one Turn: a new session, one prompt, the run id kept on the Turn. Returns true while the
   * Turn is waiting for the agent, false when no run started and the Turn is already settled:
   * skipped as stopped (the Round was stopped while it was starting), skipped because the host
   * refused the agent, or failed (the caller then continues with the next Turn, which on a stopped
   * Round starts nothing). A Turn is never retried.
   */
  return {
    startRound,
    advanceRound,
  };
}
