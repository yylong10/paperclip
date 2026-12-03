import { presentBilibiliMessage } from "./bilibili-message-presentation";
export interface MessagePresentation { text: string; raw?: string; label?: string }
export interface MessagePresentationContext { author: "agent" | "human" | "system"; sourceChannel?: string | null }
const decoders = [presentBilibiliMessage];
/** Unknown formats remain literal. Tool/runtime events use their typed cards, not this text path. */
export function presentMessage(text: string, context: MessagePresentationContext): MessagePresentation {
  if (context.author === "system") return { text };
  for (const decode of decoders) {
    const result = decode(text, context);
    if (result.raw) return { ...result, label: "查看原始消息" };
  }
  return { text };
}
