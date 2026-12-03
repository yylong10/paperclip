import { randomUUID } from "node:crypto";
import type { DiscussionOptions } from "../engine/discussion-options.js";
import type { TurnPromptInput } from "../engine/prompt.js";
export interface Handoff {
  sourceTurnId: string;
  agentId: string;
  ord: number;
}
export type PromptSnapshot = Pick<
  TurnPromptInput,
  | "topic"
  | "decisionMd"
  | "decisionAt"
  | "request"
  | "messages"
  | "omittedCount"
  | "memoryContext"
>;
export interface HandoffDecision {
  sourceTurnId: string;
  sourceMessageId: string;
  fromAgentId: string;
  requestedName: string;
  targetAgentId: string | null;
  question: string;
  status: "queued" | "skipped";
  reason: string;
}
import {
  type Db,
  type Row,
  isoTimestamp,
  isoTimestampOrNull,
  num,
  selectMany,
  selectOne,
  str,
  stringArray,
  table,
  uuidArrayFromJson,
} from "./sql.js";
export const ROUND_STATUSES = [
  "running",
  "paused",
  "stopped",
  "completed",
] as const;
export type RoundStatus = (typeof ROUND_STATUSES)[number];
export const ACTIVE_ROUND_STATUSES: readonly RoundStatus[] = [
  "running",
  "paused",
];
export interface Correction {
  id: string;
  body: string;
  createdAt: string;
  userId: string;
}
export interface Round {
  workflowPhase: "discussion" | "review" | "wrapup";
  sourceRoundId: string | null;
  corrections: Correction[];
  retryOfTurnId: string | null;
  mode: "serial" | "parallel";
  maxConcurrency: number;
  autoHandoff: boolean;
  maxHandoffs: number;
  initialAgentCount: number;
  handoffs: Handoff[];
  handoffDecisions: HandoffDecision[];
  promptSnapshot: PromptSnapshot | null;
  id: string;
  companyId: string;
  roomId: string;
  seq: number;
  startedByUserId: string;
  triggerMessageId: string;
  askAll: boolean;
  /** In the order addressed. */
  addressedAgentIds: string[];
  status: RoundStatus;
  createdAt: string;
  updatedAt: string;
  /** Set when the Round is stopped or completed. */
  endedAt: string | null;
}
export function mapRound(row: Row): Round {
  return {
    workflowPhase:
      row.workflow_phase === "review"
        ? "review"
        : row.workflow_phase === "wrapup"
          ? "wrapup"
          : "discussion",
    sourceRoundId: row.source_round_id ? String(row.source_round_id) : null,
    corrections:
      (typeof row.corrections === "string"
        ? JSON.parse(row.corrections)
        : row.corrections) ?? [],
    retryOfTurnId: row.retry_of_turn_id ? String(row.retry_of_turn_id) : null,
    mode: row.discussion_mode === "parallel" ? "parallel" : "serial",
    maxConcurrency: num(row.max_concurrency ?? 1),
    autoHandoff: row.auto_handoff === true,
    maxHandoffs: num(row.max_handoffs ?? 0),
    initialAgentCount: num(
      row.initial_agent_count ?? stringArray(row.addressed_agent_ids).length,
    ),
    handoffs:
      (typeof row.handoffs_json === "string"
        ? JSON.parse(row.handoffs_json)
        : row.handoffs_json) ?? [],
    handoffDecisions:
      (typeof row.handoff_decisions === "string"
        ? JSON.parse(row.handoff_decisions)
        : row.handoff_decisions) ?? [],
    promptSnapshot:
      (typeof row.prompt_snapshot === "string"
        ? JSON.parse(row.prompt_snapshot)
        : row.prompt_snapshot) ?? null,
    id: str(row.id),
    companyId: str(row.company_id),
    roomId: str(row.room_id),
    seq: num(row.seq),
    startedByUserId: str(row.started_by_user_id),
    triggerMessageId: str(row.trigger_message_id),
    askAll: row.ask_all === true,
    addressedAgentIds: stringArray(row.addressed_agent_ids),
    status: str(row.status) as RoundStatus,
    createdAt: isoTimestamp(row.created_at),
    updatedAt: isoTimestamp(row.updated_at),
    endedAt: isoTimestampOrNull(row.ended_at),
  };
}

// `uuid[]` is read back as JSON so the driver's array parsing does not matter.
export const ROUND_COLUMNS = `id, company_id, room_id, seq, started_by_user_id, trigger_message_id, ask_all,
  workflow_phase,source_round_id,corrections, retry_of_turn_id, discussion_mode, max_concurrency, auto_handoff, max_handoffs, initial_agent_count, handoffs_json, handoff_decisions, prompt_snapshot,
  array_to_json(addressed_agent_ids) AS addressed_agent_ids, status, created_at, updated_at, ended_at`;
export interface NewRound {
  workflowPhase?: "review" | "wrapup";
  sourceRoundId?: string;
  retryOfTurnId?: string;
  options?: DiscussionOptions;
  promptSnapshot?: PromptSnapshot | null;
  roomId: string;
  seq: number;
  startedByUserId: string;
  triggerMessageId: string;
  askAll: boolean;
  addressedAgentIds: string[];
}

/**
 * Start a Round (status `running`). Returns `null` when the Room already has a `running` or
 * `paused` Round. Throws on a repeated `seq` (use `nextRoundSeq`).
 */
export async function insertRound(
  db: Db,
  companyId: string,
  input: NewRound,
): Promise<Round | null> {
  const id = randomUUID();
  const { rowCount } = await db.execute(
    `INSERT INTO ${table(db, "rounds")}
       (id, company_id, room_id, seq, started_by_user_id, trigger_message_id, ask_all, addressed_agent_ids, status,
        discussion_mode,max_concurrency,auto_handoff,max_handoffs,initial_agent_count,prompt_snapshot,retry_of_turn_id,workflow_phase,source_round_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, ${uuidArrayFromJson("$8")}, 'running',$9,$10,$11,$12,$13,$14::jsonb,$15::uuid,$16,$17::uuid)
     ON CONFLICT DO NOTHING`,
    [
      id,
      companyId,
      input.roomId,
      input.seq,
      input.startedByUserId,
      input.triggerMessageId,
      input.askAll,
      JSON.stringify(input.addressedAgentIds),
      input.options?.mode ?? "serial",
      input.options?.maxConcurrency ?? 1,
      input.options?.autoHandoff ?? false,
      input.options?.maxHandoffs ?? 0,
      input.addressedAgentIds.length,
      input.promptSnapshot ? JSON.stringify(input.promptSnapshot) : null,
      input.retryOfTurnId ?? null,
      input.workflowPhase ?? "discussion",
      input.sourceRoundId ?? null,
    ],
  );
  if (rowCount === 0) return null;
  return getRound(db, companyId, id);
}
export function getRound(
  db: Db,
  companyId: string,
  roundId: string,
): Promise<Round | null> {
  return selectOne(
    db,
    `SELECT ${ROUND_COLUMNS} FROM ${table(db, "rounds")} WHERE company_id = $1 AND id = $2`,
    [companyId, roundId],
    mapRound,
  );
}

/** The Room's `running` or `paused` Round, if any. */
export function getActiveRound(
  db: Db,
  companyId: string,
  roomId: string,
): Promise<Round | null> {
  return selectOne(
    db,
    `SELECT ${ROUND_COLUMNS} FROM ${table(db, "rounds")}
     WHERE company_id = $1 AND room_id = $2 AND status IN ('running', 'paused')`,
    [companyId, roomId],
    mapRound,
  );
}

/** The Round a Message started, if any (the idempotency replay finds the original Round here). */
export function getRoundByTriggerMessage(
  db: Db,
  companyId: string,
  roomId: string,
  messageId: string,
): Promise<Round | null> {
  return selectOne(
    db,
    `SELECT ${ROUND_COLUMNS} FROM ${table(db, "rounds")} WHERE company_id = $1 AND room_id = $2 AND trigger_message_id = $3`,
    [companyId, roomId, messageId],
    mapRound,
  );
}

/** The Room's Rounds by sequence number. */
export function listRounds(
  db: Db,
  companyId: string,
  roomId: string,
): Promise<Round[]> {
  return selectMany(
    db,
    `SELECT ${ROUND_COLUMNS.replace("prompt_snapshot", "NULL AS prompt_snapshot")} FROM ${table(db, "rounds")} WHERE company_id = $1 AND room_id = $2 ORDER BY seq`,
    [companyId, roomId],
    mapRound,
  );
}
export async function nextRoundSeq(
  db: Db,
  companyId: string,
  roomId: string,
): Promise<number> {
  const rows = await db.query<Row>(
    `SELECT coalesce(max(seq), 0)::int + 1 AS next FROM ${table(db, "rounds")} WHERE company_id = $1 AND room_id = $2`,
    [companyId, roomId],
  );
  return num(rows[0]?.next ?? 1);
}

/**
 * Set a Round's status; `ended_at` is set for `stopped` and `completed` and cleared otherwise.
 *
 * With `expectedFrom`, the update is a compare-and-set: it applies only while the Round is in one
 * of those statuses, so two callers racing (for example Stop against the Round finishing) cannot
 * both win. Returns whether a row changed: false when the Round does not exist in the company or,
 * with `expectedFrom`, was not in an expected status. An empty `expectedFrom` never matches.
 * Without `expectedFrom` it does not check transitions: callers do.
 * Setting `running` or `paused` throws if another Round of the Room is already active.
 *
 * The expected statuses travel as a JSON string, not a JS array: the host expands an array
 * parameter into a parenthesised list, so `= ANY($n)` with an array fails there.
 */
export async function setRoundStatus(
  db: Db,
  companyId: string,
  roundId: string,
  status: RoundStatus,
  options: {
    expectedFrom?: readonly RoundStatus[];
  } = {},
): Promise<boolean> {
  const { expectedFrom } = options;
  if (expectedFrom && expectedFrom.length === 0) return false;
  const params: unknown[] = [companyId, roundId, status];
  let guard = "";
  if (expectedFrom) {
    params.push(JSON.stringify(expectedFrom));
    guard = "AND status IN (SELECT jsonb_array_elements_text($4::jsonb))";
  }
  const { rowCount } = await db.execute(
    `UPDATE ${table(db, "rounds")}
     SET status = $3,
         updated_at = now(),
         ended_at = CASE WHEN $3 IN ('stopped', 'completed') THEN now() ELSE NULL END
     WHERE company_id = $1 AND id = $2 ${guard}`,
    params,
  );
  return rowCount > 0;
}
