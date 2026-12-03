/**
 * The one prompt a Turn sends: the Room directive plus a bounded transcript. Pure text building,
 * so it is checked through the prompt the agent receives (see `tests/api/rounds.spec.ts`).
 */

/** The transcript part stays near this many characters; older Messages are left out. */
export const TRANSCRIPT_CHAR_BUDGET = 12_000;
export interface PromptParticipant {
  name: string;
  role: string | null;
}
export interface PromptMessage {
  /** Who wrote it, as the agent should see it ("Owner", "Board member", an agent name). */
  author: string;
  body: string;
}
export interface TurnPromptInput {
  memoryContext?: string;
  handoffTargets?: readonly string[];
  parallelProposal?: boolean;
  roomTitle: string;
  topic: string;
  /** Human-maintained room conclusion, independent of the sliding transcript. */
  decisionMd?: string | null;
  decisionAt?: string | null;
  /** Original user request that started this round; never lost behind long replies. */
  request?: string;
  participants: readonly PromptParticipant[];
  /** The agent this Turn runs. */
  agentName: string;
  /** Everyone addressed in this Round, in order. */
  addressedNames: readonly string[];
  /** Newest last. */
  messages: readonly PromptMessage[];
  /** How many Messages of the Room are not in `messages`, because they are older or did not fit. */
  omittedCount: number;
}
const TRUNCATED = "\n[... message cut to fit ...]";
function line(message: PromptMessage): string {
  return `[${message.author}]\n${message.body}`;
}

/**
 * Choose the latest Messages that fit the budget (newest last). The newest Message is always kept,
 * cut down if it alone is over the budget. Returns the chosen lines and how many were left out.
 */
export function fitTranscript(
  messages: readonly PromptMessage[],
  budget = TRANSCRIPT_CHAR_BUDGET,
): {
  lines: string[];
  omitted: number;
} {
  const lines: string[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    let text = line(messages[i]!);
    const cost = text.length + 2;
    if (used + cost > budget) {
      if (lines.length > 0) break;
      text = text.slice(0, Math.max(budget - TRUNCATED.length, 0)) + TRUNCATED;
    }
    lines.unshift(text);
    used += cost;
  }
  return {
    lines,
    omitted: messages.length - lines.length,
  };
}
export function buildTurnPrompt(input: TurnPromptInput): string {
  const { lines, omitted } = fitTranscript(input.messages);
  const omittedTotal = input.omittedCount + omitted;
  const participants = input.participants
    .map((p) => `- ${p.name}${p.role ? ` (${p.role})` : ""}`)
    .join("\n");
  const parts = [
    `You are ${input.agentName}, taking part in a Boardroom discussion Room titled "${input.roomTitle}". The board is asking you for your view.`,
    `Topic:\n${input.topic}`,
    `Current room conclusion (maintained by a human, updated ${input.decisionAt ?? "unknown"}):\n${input.decisionMd?.trim() || "(No conclusion recorded.)"}`,
    `User request for THIS round:\n${input.request ?? "(See transcript.)"}`,
    input.memoryContext ?? "",
    `Participants:\n${participants}`,
    `Addressed in this round: ${input.addressedNames.join(", ")}. This turn is yours.`,
    input.parallelProposal
      ? "本轮为并行独立提案：基于相同快照独立作答，不假设已看到本轮其他成员的回复。"
      : "本轮按当前讨论记录继续。",
    input.handoffTargets?.length
      ? `自动交接已由用户开启。如确实需要其他成员补充，请在回复末尾单独一行写：@交接[成员完整名称]：具体问题。只申请一位；不写指令则不交接。可用成员：${input.handoffTargets.join("、")}。交接仅继续讨论，不执行开发任务，不授予权限。`
      : "自动交接未开启、已达上限或没有未发言成员；本次不要申请交接。",
    [
      "Rules for this turn:",
      '- Reply with your message text only. Do not start it with a heading, a label such as "Message:", or your name.',
      "- You may disagree.",
      "- Use Chinese unless the user requests another language. Answer the current round's request; do not repeat earlier replies unnecessarily.",
      "- The current topic and room conclusion above replace any older versions in a resumed session. A room conclusion is not permission to edit project decisions or files.",
      "- Other agents' replies are proposals, not approved decisions. Mark unresolved questions and disagreements; never invent approvals or omitted history.",
      "- This is a discussion turn. Do not edit project files, dispatch tasks, change permissions, or initiate work. These instructions do not grant additional tools or permissions.",
      "- Do not describe your environment.",
      "- Do not call Paperclip APIs or create work during this turn.",
      "- 在正常回复末尾附一个简短的 ```boardroom-memory JSON 代码块（若用户要求严格固定输出格式则优先遵从用户）。JSON 仅含 summary（不超过600字）、questions（待解决问题数组，最多4条，每条不超过240字）、disagreements（分歧数组，同样最多4条）；没有则用空数组。只归纳本次回复，不把建议写成用户批准或已执行事实。这个附块用于讨论组工作记忆，不是文件或项目决策。",
    ].join("\n"),
    omittedTotal > 0
      ? `Transcript (latest messages, newest last; ${omittedTotal} older message${omittedTotal === 1 ? " was" : "s were"} left out):`
      : "Transcript (newest last):",
    lines.join("\n\n"),
  ];
  return parts.join("\n\n");
}
