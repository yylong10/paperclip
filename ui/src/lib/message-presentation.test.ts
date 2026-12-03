import { describe, it, expect } from "vitest";
import { presentMessage } from "./message-presentation";
const agent = { author: "agent" as const };
const envelope = JSON.stringify({ biliReply: "token", replies: [{ id: "at:1", text: "第一行\n第二行" }] });
describe("message presentation boundaries", () => {
  it.each(["普通消息", '{"text":"keep","status":"failed"}', '```json\n'+envelope+'\n```', '{"biliReply":', '{"biliReply":"t","replies":[{}]}', '<script>alert(1)</script>'])("preserves unknown or explicitly quoted data: %s", text => {
    expect(presentMessage(text, agent)).toEqual({ text });
  });
  it("decodes a recognized reply but preserves its exact original", () => {
    expect(presentMessage(envelope, agent)).toMatchObject({ text: "第一行\n第二行", raw: envelope });
  });
  it("never rewrites user JSON or system events", () => {
    expect(presentMessage(envelope, { author: "human" })).toEqual({ text: envelope });
    expect(presentMessage(envelope, { author: "system" })).toEqual({ text: envelope });
  });
  it("does not hide unknown envelope fields", () => {
    const text = JSON.stringify({ ...JSON.parse(envelope), warning: "must remain visible" });
    expect(presentMessage(text, agent)).toEqual({ text });
  });
});

it("folds only a recognized inbound protocol and keeps the complete raw source", () => {
 const body = 'B站主账号来信（UID 123）。\n\n【评论回复 · time · reply:1】\n来信';
 const text = body + '\n\n【B站双向回复协议】' + envelope;
 expect(presentMessage(text, { author: "human" })).toMatchObject({ text: body, raw: text });
 expect(presentMessage('普通示例\n\n【B站双向回复协议】'+envelope, { author: "human" }).raw).toBeUndefined();
});
