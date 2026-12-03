export interface PickedMention {
  agentId: string;
  name: string;
}
export interface ComposerDraft {
  draft: string;
  picked: PickedMention[];
  askAll: boolean;
  mode: "serial" | "parallel";
  maxConcurrency: number;
  autoHandoff: boolean;
  maxHandoffs: number;
}
export interface SteeringRequest {
  signature: string;
  key: string;
  roundId: string;
  mode: "pending" | "restart";
  body: string;
}
export function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
export function parseComposerDraft(value: unknown): ComposerDraft | null {
  const v = record(value);
  if (
    !v ||
    typeof v.draft !== "string" ||
    !Array.isArray(v.picked) ||
    typeof v.askAll !== "boolean"
  )
    return null;
  const picked: PickedMention[] = [];
  for (const raw of v.picked.slice(0, 32)) {
    const p = record(raw);
    if (p && typeof p.agentId === "string" && typeof p.name === "string")
      picked.push({ agentId: p.agentId, name: p.name });
  }
  return {
    draft: v.draft.slice(0, 20000),
    picked,
    askAll: v.askAll,
    mode: v.mode === "parallel" ? "parallel" : "serial",
    maxConcurrency:
      typeof v.maxConcurrency === "number" &&
      [2, 3, 4].includes(v.maxConcurrency)
        ? v.maxConcurrency
        : 2,
    autoHandoff: v.autoHandoff === true,
    maxHandoffs:
      typeof v.maxHandoffs === "number" && [1, 2, 3].includes(v.maxHandoffs)
        ? v.maxHandoffs
        : 2,
  };
}
export function parseSteeringRequest(value: unknown): SteeringRequest | null {
  const v = record(value);
  if (
    !v ||
    typeof v.signature !== "string" ||
    typeof v.key !== "string" ||
    typeof v.roundId !== "string" ||
    typeof v.body !== "string" ||
    !["pending", "restart"].includes(String(v.mode))
  )
    return null;
  return {
    signature: v.signature,
    key: v.key,
    roundId: v.roundId,
    body: v.body,
    mode: v.mode === "restart" ? "restart" : "pending",
  };
}
