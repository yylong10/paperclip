/** Display-only decoding of the local Bilibili inbox protocol. Never used for delivery. */
export function presentBilibiliMessage(text: string, context: { author: string }): { text: string; raw?: string } {
  const marker = "\n\n【B站双向回复协议】";
  const offset = text.indexOf(marker);
  if (offset > 0 && /^(?:B站主账号来信（UID \d+）|【(?:@提醒|私信|评论回复|回复))/.test(text) && text.includes('"biliReply"')) {
    return { text: text.slice(0, offset), raw: text };
  }
  if (context.author !== "agent") return { text };
  try {
    const value = JSON.parse(text);
    if (value && typeof value.biliReply === "string" && Array.isArray(value.replies)
      && Object.keys(value).every(key => key === "biliReply" || key === "replies")
      && value.replies.length > 0 && value.replies.every((reply: unknown) => {
        if (!reply || typeof reply !== "object") return false;
        const entry = reply as Record<string, unknown>;
        return typeof entry.id === "string" && typeof entry.text === "string"
          && Object.keys(entry).every(key => key === "id" || key === "text");
      })) {
      return { text: value.replies.map((reply: { text: string }) => reply.text).join("\n\n---\n\n"), raw: text };
    }
  } catch { /* Ordinary prose or an incomplete stream: retain unchanged. */ }
  return { text };
}
