/** Composition root and compatibility exports; domain modules never import this facade. */
import { createRoundScheduler } from "./round-scheduler.js";
import { createTurnDispatcher } from "./turn-dispatch.js";
import { createTurnEvents } from "./turn-events.js";
import { createTurnSettlement } from "./turn-settlement.js";
import type { AdvanceRound } from "./turn-contracts.js";
export type { TurnSettlement } from "./turn-contracts.js";
export {
  isScopeRefusal,
  isAgentRefusal,
  hostAcceptsCalls,
} from "./turn-errors.js";
export { withRoundLock } from "./keyed-lock.js";

/** Each worker owns one runtime; tests may create independent runtimes.
 * Callbacks connect the execution cycle without circular module imports.
 * No callback executes during construction.
 */
export function createDiscussionRuntime() {
  const advance: AdvanceRound = (...args) => scheduler.advanceRound(...args);
  const settlement = createTurnSettlement({
    advanceRound: advance,
  });
  const events = createTurnEvents({
    settleTurn: settlement.settleTurn,
  });
  const dispatcher = createTurnDispatcher({
    ...settlement,
    ...events,
  });
  const scheduler = createRoundScheduler(dispatcher);
  return {
    ...scheduler,
    ...settlement,
    ...events,
  };
}
const runtime = createDiscussionRuntime();
export const {
  startRound,
  advanceRound,
  settleTurn,
  finalizeTurn,
  settlementsInFlight,
  finishPendingHostWork,
  handleSessionEvent,
} = runtime;
