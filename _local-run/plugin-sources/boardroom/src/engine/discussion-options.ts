import { badRequest } from "../api/errors.js";
export interface DiscussionOptions {
  mode: "serial" | "parallel";
  maxConcurrency: number;
  autoHandoff: boolean;
  maxHandoffs: number;
}
export function discussionOptions(raw: {
  mode?: unknown;
  maxConcurrency?: unknown;
  autoHandoff?: unknown;
  maxHandoffs?: unknown;
}): DiscussionOptions {
  const mode = raw.mode ?? "serial";
  if (mode !== "serial" && mode !== "parallel")
    throw badRequest("讨论模式只能是轮流讨论或并行提案");
  const concurrency = raw.maxConcurrency ?? 2;
  if (
    !Number.isInteger(concurrency) ||
    Number(concurrency) < 1 ||
    Number(concurrency) > 4
  )
    throw badRequest("同时回复人数必须是 1–4 的整数");
  if (raw.autoHandoff !== undefined && typeof raw.autoHandoff !== "boolean")
    throw badRequest("自动交接必须是开关值");
  const limit = raw.maxHandoffs ?? 2;
  if (
    !Number.isInteger(limit) ||
    Number(limit) < (raw.autoHandoff === true ? 1 : 0) ||
    Number(limit) > 3
  )
    throw badRequest("自动交接上限必须是 1–3 的整数");
  return {
    mode,
    maxConcurrency: mode === "serial" ? 1 : Number(concurrency),
    autoHandoff: raw.autoHandoff === true,
    maxHandoffs: raw.autoHandoff === true ? Number(limit) : 0,
  };
}

/** Only explicit full-line directives outside fenced code request a handoff. */
export function handoffNames(text: string): string[] {
  return handoffRequests(text).map((r) => r.name);
}
export function handoffRequests(text: string): {
  name: string;
  question: string;
}[] {
  let fence: string | null = null;
  const requests: {
    name: string;
    question: string;
  }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const delimiter = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (delimiter) {
      if (!fence) fence = delimiter[1]!;
      else if (
        delimiter[1]![0] === fence[0] &&
        delimiter[1]!.length >= fence.length
      )
        fence = null;
      continue;
    }
    if (fence) continue;
    const match = line.match(
      /^@交接\[([^\]\n]{1,200})\](?:\s*[:：]\s*(\S.*))?\s*$/,
    );
    if (
      match &&
      !requests.some((r) => r.name === match[1]!.trim()) &&
      requests.length < 8
    )
      requests.push({
        name: match[1]!.trim(),
        question: (match[2] ?? "").trim().slice(0, 240),
      });
  }
  return requests;
}
