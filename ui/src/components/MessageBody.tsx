import { useMemo } from "react";
import { AppContextMenu } from "./AppContextMenu";
import { MarkdownBody } from "./MarkdownBody";
import { presentMessage } from "@/lib/message-presentation";
export function MessageRawDetails({ raw }: { raw?: string }) {
  return raw ? <details data-native-context-menu className="max-w-full text-xs text-muted-foreground"><summary className="cursor-pointer">查看原始消息</summary><pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3">{raw}</pre></details> : null;
}
/** Shared final/live text path. Structured runtime events stay in their dedicated cards. */
export function MessageBody({ children, author = "agent" }: { children: string; author?: "agent" | "human" | "system" }) {
  const content = useMemo(() => presentMessage(children, { author }), [children, author]);
  return <AppContextMenu text={content.text}><div tabIndex={0} className="min-w-0 max-w-full"><MarkdownBody softBreaks linkIssueReferences>{content.text}</MarkdownBody><MessageRawDetails raw={content.raw} /></div></AppContextMenu>;
}
