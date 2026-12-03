import { randomUUID } from "node:crypto";
import type { PluginContext } from "@paperclipai/plugin-sdk";
import {
  getRound,
  getMessage,
  listTurns,
  type RoomMessage,
  type Round,
} from "../db/index.js";
import { table } from "../db/sql.js";
import { parseReplyMemory } from "./memory-format.js";
export interface WrapupDraft {
  summary: string;
  questions: string[];
  tasks: {
    id: string;
    title: string;
    description: string;
    suggestedAgentName: string;
  }[];
}
export function parseWrapup(raw: string): {
  body: string;
  draft: WrapupDraft | null;
} {
  const body = parseReplyMemory(raw).body;
  const match = /\n```boardroom-wrapup\s*\n([\s\S]*?)\n```\s*$/.exec(body);
  if (!match)
    return {
      body,
      draft: null,
    };
  try {
    const v = JSON.parse(match[1]!);
    if (
      !v ||
      typeof v !== "object" ||
      Array.isArray(v) ||
      Object.keys(v).some((k) => !["summary", "questions", "tasks"].includes(k))
    )
      throw Error();
    if (
      typeof v.summary !== "string" ||
      !v.summary.trim() ||
      v.summary.length > 6000 ||
      !Array.isArray(v.questions) ||
      v.questions.length > 8 ||
      v.questions.some(
        (s: unknown) => typeof s !== "string" || s.length > 500,
      ) ||
      !Array.isArray(v.tasks) ||
      v.tasks.length > 8
    )
      throw Error();
    const tasks = v.tasks.map((t: any) => {
      if (
        !t ||
        typeof t.title !== "string" ||
        !t.title.trim() ||
        t.title.length > 200 ||
        typeof t.description !== "string" ||
        t.description.length > 4000 ||
        typeof t.suggestedAgentName !== "string" ||
        t.suggestedAgentName.length > 100 ||
        Object.keys(t).some(
          (k) => !["title", "description", "suggestedAgentName"].includes(k),
        )
      )
        throw Error();
      return {
        ...t,
        id: randomUUID(),
      };
    });
    return {
      body: body.slice(0, match.index).trimEnd(),
      draft: {
        summary: v.summary,
        questions: v.questions,
        tasks,
      },
    };
  } catch {
    return {
      body,
      draft: null,
    };
  }
}
export async function workflowContext(
  ctx: PluginContext,
  round: Round,
): Promise<string> {
  if (!round.sourceRoundId) return "";
  const source = await getRound(ctx.db, round.companyId, round.sourceRoundId);
  if (!source || source.roomId !== round.roomId) throw Error("源轮次不可用");
  const request = await getMessage(
    ctx.db,
    round.companyId,
    source.triggerMessageId,
  );
  let budget = 16000;
  const replies = [];
  for (const turn of await listTurns(ctx.db, round.companyId, source.id)) {
    if (!turn.messageId) continue;
    const m = await getMessage(ctx.db, round.companyId, turn.messageId);
    if (!m || m.roomId !== round.roomId) continue;
    const text = parseWrapup(m.body).body,
      excerpt = text.slice(0, Math.min(5000, budget));
    if (!excerpt) break;
    replies.push(
      `[来源消息 ${m.id}；成员 ${m.authorId}]\n${excerpt}${excerpt.length < text.length ? "\n[原文较长，已截取；不推断遗漏内容]" : ""}`,
    );
    budget -= excerpt.length;
  }
  const intro = `\n\n本次为${round.workflowPhase === "review" ? "交叉评议" : "讨论收尾草稿整理"}，来源第 ${source.seq} 轮；以以下来源为评议对象，不把其他轮次的内容当作该轮提案。\n原请求：${request?.body.slice(0, 4000) ?? "未找到"}\n来源回复（均为提案，不代表用户批准）：\n${replies.join("\n\n")}`;
  if (round.workflowPhase === "review")
    return (
      intro +
      "\n请比较论据、相互矛盾处、风险和缺失验证，区分共识与仍待用户裁决的问题；不得将多数意见当作批准，也不创建任务或修改文件。"
    );
  return (
    intro +
    `\n请输出简短的收尾草稿，明确共识、分歧和待用户决定项；只能提出候选任务，不把提议写成已批准或已执行。不调用工具或API。不附 boardroom-memory；在正文末尾附且仅附一个 boardroom-wrapup JSON代码块，JSON格式：{"summary":"待确认的总结","questions":["未决问题"],"tasks":[{"title":"候选任务","description":"职责、交付物、验收条件、边界及依赖","suggestedAgentName":"建议负责人名称，未知留空"}]}。summary最多6000字，questions最多8条每条500字，tasks最多8项、标题200字、描述4000字。不确定的任务不必提出。`
  );
}
export async function rememberWrapup(
  ctx: PluginContext,
  message: RoomMessage,
): Promise<void> {
  if (message.authorKind !== "agent" || !message.roundId) return;
  const round = await getRound(ctx.db, message.companyId, message.roundId);
  if (round?.workflowPhase !== "wrapup" || round.roomId !== message.roomId)
    return;
  const { draft } = parseWrapup(message.body);
  if (!draft) return;
  await ctx.db.execute(
    `INSERT INTO ${table(ctx.db, "wrapups")}(id,company_id,room_id,round_id,source_message_id,draft) VALUES($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::jsonb) ON CONFLICT(round_id) DO NOTHING`,
    [
      randomUUID(),
      message.companyId,
      message.roomId,
      message.roundId,
      message.id,
      JSON.stringify(draft),
    ],
  );
}
