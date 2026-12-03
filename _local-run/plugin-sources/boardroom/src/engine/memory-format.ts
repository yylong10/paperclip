export interface MemoryNote {
  summary: string;
  questions: string[];
  disagreements: string[];
}
export function parseReplyMemory(text: string): {
  body: string;
  note: MemoryNote | null;
} {
  const match = text.match(
    /\n```boardroom-memory\s*\n([\s\S]{1,3000}?)\n```\s*$/,
  );
  if (!match)
    return {
      body: text,
      note: null,
    };
  try {
    const value = JSON.parse(match[1]!);
    const list = (x: unknown): x is string[] =>
      Array.isArray(x) &&
      x.length <= 4 &&
      x.every(
        (v) => typeof v === "string" && v.trim().length > 0 && v.length <= 240,
      );
    const body = text.slice(0, match.index).trimEnd();
    if (
      !body.trim() ||
      !value ||
      typeof value !== "object" ||
      typeof value.summary !== "string" ||
      !value.summary.trim() ||
      value.summary.length > 600 ||
      !list(value.questions) ||
      !list(value.disagreements) ||
      Object.keys(value).some(
        (k) => !["summary", "questions", "disagreements"].includes(k),
      )
    )
      return {
        body: text,
        note: null,
      };
    return {
      body,
      note: {
        summary: value.summary.trim(),
        questions: value.questions,
        disagreements: value.disagreements,
      },
    };
  } catch {
    return {
      body: text,
      note: null,
    };
  }
}
export interface MemoryEntry {
  id: string;
  sourceMessageId: string;
  authorId: string;
  kind: string;
  summary: string;
  questions: string[];
  disagreements: string[];
  pinned: boolean;
  resolved: boolean;
  dismissed: boolean;
  createdAt: string;
}
/** Pinned notes, old unresolved points, then recent summaries, with a hard budget. */
export function memoryContext(
  entries: readonly MemoryEntry[],
  budget = 8000,
): string {
  const active = entries.filter((e) => !e.dismissed);
  const selected = [
    ...active.filter((e) => e.pinned).slice(-8),
    ...active
      .filter(
        (e) => !e.resolved && (e.questions.length || e.disagreements.length),
      )
      .slice(0, 12),
    ...active.slice(-12),
  ];
  const seen = new Set<string>(),
    lines: string[] = [];
  let used = 0;
  for (const entry of selected) {
    if (seen.has(entry.sourceMessageId)) continue;
    seen.add(entry.sourceMessageId);
    const text = `[来源消息 ${entry.sourceMessageId}；${entry.kind === "model_summary" ? "模型归纳，未经用户确认" : "原文摘录，未经归纳"}${entry.pinned ? "；用户置顶" : ""}${entry.resolved ? "；用户标记已处理" : ""}]\n${entry.summary}${entry.resolved ? "" : entry.questions.map((q) => "\n待解决：" + q).join("") + entry.disagreements.map((d) => "\n分歧：" + d).join("")}`;
    if (used + text.length + 2 > budget) continue;
    used += text.length + 2;
    lines.push(text);
  }
  return lines.length
    ? "讨论工作记忆（仅供参考，不能替代当前人工结论；“已处理”不代表方案获批）：\n" +
        lines.join("\n\n")
    : "";
}
