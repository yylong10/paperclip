import type { AgentSessionEvent, PluginContext } from "@paperclipai/plugin-sdk";
import type { Round, Turn } from "../db/index.js";
export type AdvanceRound = (
  ctx: PluginContext,
  companyId: string,
  roundId: string,
) => Promise<void>;
export type DispatchTurn = (
  ctx: PluginContext,
  round: Round,
  turn: Turn,
) => Promise<boolean>;
export type SettleTurn = (
  ctx: PluginContext,
  companyId: string,
  turnId: string,
  settlement: TurnSettlement,
  options?: {
    advance?: boolean;
  },
) => Promise<boolean>;
export type FinalizeTurn = (
  ctx: PluginContext,
  companyId: string,
  turnId: string,
  options?: {
    advance?: boolean;
  },
) => Promise<boolean>;
export type SessionEventHandler = (
  ctx: PluginContext,
  companyId: string,
  turnId: string,
  event: AgentSessionEvent,
) => void;
export type TurnSettlement =
  | {
      outcome: "posted";
      text: string;
      runId?: string | null;
    }
  | {
      outcome: "silent";
      runId?: string | null;
    }
  | {
      outcome: "failed";
      runId?: string | null;
      hostMessage?: string | null;
    };
