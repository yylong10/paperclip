import { useState, useEffect, useCallback } from "react";
import { useHostContext } from "@paperclipai/plugin-sdk/ui";
import type { MessageView } from "../contracts.js";
export type QuotedMessage = Pick<MessageView, "id" | "body" | "authorName">;
export function parseQuotedMessage(value: unknown): QuotedMessage | null {
  if (
    !value ||
    typeof value !== "object" ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !value.id ||
    !("body" in value) ||
    typeof value.body !== "string"
  )
    return null;
  const authorName =
    "authorName" in value && typeof value.authorName === "string"
      ? value.authorName
      : null;
  return {
    id: value.id,
    body: value.body.slice(0, 20000),
    authorName,
  };
}
function read(key: string): QuotedMessage | null {
  try {
    return parseQuotedMessage(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
}
export function useQuotedMessage(
  companyId: string,
  roomId: string,
): [QuotedMessage | null, (value: QuotedMessage | null) => void] {
  const { userId } = useHostContext(),
    key = "boardroom-quote:" + companyId + ":" + userId + ":" + roomId;
  const [state, set] = useState(() => ({
    key,
    quote: read(key),
  }));
  useEffect(
    () =>
      set({
        key,
        quote: read(key),
      }),
    [key],
  );
  const update = useCallback(
    (value: QuotedMessage | null) => {
      const quote = parseQuotedMessage(value);
      set({
        key,
        quote,
      });
      try {
        quote
          ? localStorage.setItem(key, JSON.stringify(quote))
          : localStorage.removeItem(key);
      } catch {
        /* Current-tab state remains usable when storage is unavailable. */
      }
    },
    [key],
  );
  useEffect(() => {
    const listener = (event: Event) => {
      if (
        !(event instanceof CustomEvent) ||
        !event.detail ||
        typeof event.detail !== "object"
      )
        return;
      const value: Record<string, unknown> = event.detail;
      if (value.companyId === companyId && value.roomId === roomId)
        update(parseQuotedMessage(value.message));
    };
    window.addEventListener("boardroom-quote", listener);
    return () => window.removeEventListener("boardroom-quote", listener);
  }, [companyId, roomId, update]);
  return [state.key === key ? state.quote : null, update];
}
export function QuoteComposerBanner({
  quote,
  onClear,
}: {
  quote: QuotedMessage | null;
  onClear: () => void;
}) {
  return quote ? (
    <div className="br-quote-banner">
      <span>
        引用 {quote.authorName ?? "用户"}：{quote.body.slice(0, 100)}
      </span>
      <button type="button" className="br-btn" onClick={onClear}>
        取消引用
      </button>
    </div>
  ) : null;
}
