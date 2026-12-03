import { parseComposerDraft, type ComposerDraft } from "../drafts.js";
import { type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import type { IgnoredMention, IgnoredMentionReason } from "../../api/types.js";
import { type MentionTrigger } from "../mentions.js";
import { type RegionProps } from "./frame.js";
interface PickedMention {
  agentId: string;
  name: string;
}
interface Pending {
  key: string;
  signature: string;
}

/**
 * Post a note. A Markdown text area with an `@` picker limited to active Participants: picking one
 * writes `@Name` into the text and remembers the agent id, which is what the server uses.
 * Each send gets an idempotency key that is reused while the same text is retried after a failure.
 */
// Maintained UI source. Build directly; do not patch compiled output.
import { useHostContext } from "@paperclipai/plugin-sdk/ui";
import { RegionFrame } from "./frame.js";
import { useQuotedMessage, QuoteComposerBanner } from "./quote-state.tsx";
import { useBoardroomClient } from "../api.js";
import { findMentionTrigger, applyMention, bodyMentions } from "../mentions.js";
import { newIdempotencyKey } from "../idempotency.js";
import { announceMessagePosted } from "./message-bus.js";
import { apiErrorCode, toError } from "../hooks.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import { boardroomRoleZh } from "../localization.js";
import { shortId } from "../format.js";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
var COMPOSER_BODY_MAX = 2e4;

const boardroomDraftFallback = new Map<string, ComposerDraft>();
const boardroomSessionDrafts = {
  storageKey(key: string) {
    return "paperclip:discussion-chat-draft:v1:" + key;
  },
  get(key: string): ComposerDraft | undefined {
    try {
      const raw = sessionStorage.getItem(this.storageKey(key));
      if (raw !== null) {
        const value = parseComposerDraft(JSON.parse(raw));
        if (value) return value;
      }
    } catch {}
    return boardroomDraftFallback.get(key);
  },
  set(key: string, value: ComposerDraft) {
    boardroomDraftFallback.set(key, value);
    try {
      sessionStorage.setItem(this.storageKey(key), JSON.stringify(value));
    } catch {}
  },
  delete(key: string) {
    boardroomDraftFallback.delete(key);
    try {
      sessionStorage.removeItem(this.storageKey(key));
    } catch {}
  },
};
var IGNORED_REASON_TEXT: Record<IgnoredMentionReason, string> = {
  not_a_participant: "不是本讨论室成员",
  removed_participant: "已被移出讨论室",
  unknown_agent: "不是本组织的 Agent",
};
function ComposerRegion({ companyId, detail, reloadRoom }: RegionProps) {
  const { canPost, role } = detail.permissions;
  return (
    <RegionFrame region={"composer"} title={"发送消息"}>
      {canPost ? (
        <ComposerForm
          companyId={companyId}
          detail={detail}
          reloadRoom={reloadRoom}
          key={detail.room.id}
        />
      ) : (
        <p className={"br-notice br-notice-warn"} role={"status"}>
          {detail.room.status === "closed"
            ? "讨论室已关闭，仅可查阅。"
            : role === "viewer"
              ? "你可以阅读本讨论室，但无权发言。"
              : "你无权在本讨论室发言。"}
        </p>
      )}
    </RegionFrame>
  );
}
function ComposerForm({
  companyId,
  detail,
  reloadRoom,
}: Pick<RegionProps, "companyId" | "detail" | "reloadRoom">) {
  const [quotedMessage, setQuotedMessage] = useQuotedMessage(
    companyId,
    detail.room.id,
  );
  const roomId = detail.room.id;
  const client = useBoardroomClient(companyId);
  const fieldId = useId();
  const listId = useId();
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const sending = useRef(false);
  const pending = useRef<Pending | null>(null);
  const { userId: draftUserId } = useHostContext();
  const draftKey = JSON.stringify([companyId, draftUserId, roomId]);
  const savedDraft = boardroomSessionDrafts.get(draftKey);
  const [draft, setDraft] = useState(savedDraft?.draft ?? "");
  const [picked, setPicked] = useState<PickedMention[]>(
    savedDraft?.picked ?? [],
  );
  const [askAll, setAskAll] = useState(savedDraft?.askAll ?? false);
  const [discussionMode, setDiscussionMode] = useState<"serial" | "parallel">(
    savedDraft?.mode === "parallel" ? "parallel" : "serial",
  );
  const [maxConcurrency, setMaxConcurrency] = useState(
    [2, 3, 4].includes(savedDraft?.maxConcurrency ?? 0)
      ? savedDraft!.maxConcurrency!
      : 2,
  );
  const [autoHandoff, setAutoHandoff] = useState(
    savedDraft?.autoHandoff === true,
  );
  const [maxHandoffs, setMaxHandoffs] = useState(
    [1, 2, 3].includes(savedDraft?.maxHandoffs ?? 0)
      ? savedDraft!.maxHandoffs!
      : 2,
  );
  useEffect(() => {
    if (
      draft ||
      picked.length ||
      askAll ||
      autoHandoff ||
      discussionMode === "parallel"
    )
      boardroomSessionDrafts.set(draftKey, {
        draft,
        picked,
        askAll,
        mode: discussionMode,
        maxConcurrency,
        autoHandoff,
        maxHandoffs,
      });
    else boardroomSessionDrafts.delete(draftKey);
  }, [
    draftKey,
    draft,
    picked,
    askAll,
    discussionMode,
    maxConcurrency,
    autoHandoff,
    maxHandoffs,
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [ignored, setIgnored] = useState<IgnoredMention[] | null>(null);
  const [trigger, setTrigger] = useState<MentionTrigger | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const canStartRound = detail.permissions.canControl;
  const activeRound = detail.activeRound;
  const participants = useMemo(
    () =>
      canStartRound
        ? detail.participants.filter(
            (
              p,
            ): p is typeof p & {
              name: string;
            } => typeof p.name === "string" && p.name.trim() !== "",
          )
        : [],
    [detail.participants, canStartRound],
  );
  const options = useMemo(() => {
    if (!trigger) return [];
    const needle = trigger.query.toLowerCase();
    return participants.filter((p) => p.name.toLowerCase().includes(needle));
  }, [participants, trigger]);
  const pickerOpen = trigger !== null && options.length > 0;
  const safeIndex = Math.min(activeIndex, Math.max(options.length - 1, 0));
  useLayoutEffect(() => {
    const el = textarea.current;
    if (el && pendingCaret.current !== null) {
      el.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  });
  const refreshTrigger = (text: string, caret: number) => {
    setTrigger(findMentionTrigger(text, caret));
    setActiveIndex(0);
  };
  const onChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(event.target.value);
    refreshTrigger(
      event.target.value,
      event.target.selectionStart ?? event.target.value.length,
    );
  };
  const choose = (option: { agentId: string; name: string }) => {
    const el = textarea.current;
    if (!trigger || !el) return;
    const caret = el.selectionStart ?? draft.length;
    const next = applyMention(draft, trigger, caret, option.name);
    setDraft(next.text);
    pendingCaret.current = next.caret;
    setPicked((current) =>
      current.some((m) => m.agentId === option.agentId)
        ? current
        : [
            ...current,
            {
              agentId: option.agentId,
              name: option.name,
            },
          ],
    );
    setTrigger(null);
    el.focus();
  };
  const currentMentions = (text: string): string[] => {
    const active = new Set(participants.map((p) => p.agentId.toLowerCase()));
    return picked
      .filter(
        (m) =>
          active.has(m.agentId.toLowerCase()) && bodyMentions(text, m.name),
      )
      .map((m) => m.agentId);
  };
  const submit = async () => {
    const text = draft.trim();
    if (!text || sending.current) return;
    const mentions = currentMentions(text);
    const everyone = askAll && canStartRound;
    const signature = JSON.stringify([
      text,
      mentions,
      everyone,
      discussionMode,
      maxConcurrency,
      autoHandoff,
      maxHandoffs,
      quotedMessage?.id,
    ]);
    if (!pending.current || pending.current.signature !== signature)
      pending.current = {
        key: newIdempotencyKey(),
        signature,
      };
    sending.current = true;
    setBusy(true);
    setError(null);
    setIgnored(null);
    try {
      const response = await client.sendMessage(roomId, {
        body: text,
        mentions,
        replyToMessageId: quotedMessage?.id,
        ...(everyone
          ? {
              askAll: true,
            }
          : {}),
        idempotencyKey: pending.current.key,
        mode: discussionMode,
        maxConcurrency,
        autoHandoff,
        maxHandoffs,
      });
      pending.current = null;
      setDraft("");
      setQuotedMessage(null);
      setPicked([]);
      setAskAll(false);
      setTrigger(null);
      setIgnored(response.ignoredMentions);
      announceMessagePosted(roomId);
      reloadRoom();
      textarea.current?.focus();
    } catch (cause) {
      const failure = toError(cause);
      setError(failure);
      if (
        ["room_closed", "round_active", "round_not_allowed"].includes(
          String(apiErrorCode(failure)),
        )
      )
        reloadRoom();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent?.isComposing || event.keyCode === 229) return;
    if (pickerOpen) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((safeIndex + 1) % options.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((safeIndex - 1 + options.length) % options.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        choose(options[safeIndex]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setTrigger(null);
        return;
      }
    }
    if (
      event.key === "Enter" &&
      (!event.shiftKey || event.ctrlKey || event.metaKey)
    ) {
      event.preventDefault();
      void submit();
    }
  };
  const tooLong = draft.trim().length > COMPOSER_BODY_MAX;
  const mentionedNames = picked
    .filter((m) => currentMentions(draft).includes(m.agentId))
    .map((m) => m.name);
  const addressing = mentionedNames.length > 0 || (askAll && canStartRound);
  const startsRound = addressing && activeRound === null;
  const blockedByRound = addressing && activeRound !== null;
  const askAllNames = participants.map((p) => p.name);
  const replyNames = askAll && canStartRound ? askAllNames : mentionedNames;
  const optionId = (index: number) => `${listId}-${index}`;
  return (
    <form className={"br-stack"} onSubmit={onSubmit} noValidate={true}>
      <QuoteComposerBanner
        quote={quotedMessage}
        onClear={() => setQuotedMessage(null)}
      />
      {error ? (
        <ErrorNotice title={"消息发送失败，草稿已保留。"} error={error} />
      ) : null}
      <div className={"br-field"}>
        <label className={"br-label"} htmlFor={fieldId}>
          {"消息（Markdown）"}
        </label>
        <textarea
          id={fieldId}
          ref={textarea}
          className={"br-input br-composer-input"}
          value={draft}
          readOnly={busy}
          rows={4}
          placeholder={
            canStartRound ? "输入消息，使用 @ 邀请成员回复。" : "输入消息。"
          }
          onChange={onChange}
          onKeyDown={onKeyDown}
          onKeyUp={(event) => {
            if (
              ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
            ) {
              refreshTrigger(
                event.currentTarget.value,
                event.currentTarget.selectionStart ?? 0,
              );
            }
          }}
          onClick={(event) =>
            refreshTrigger(
              event.currentTarget.value,
              event.currentTarget.selectionStart ?? 0,
            )
          }
          onBlur={() => setTrigger(null)}
          aria-invalid={tooLong}
          aria-controls={pickerOpen ? listId : void 0}
          aria-activedescendant={pickerOpen ? optionId(safeIndex) : void 0}
        />
        {pickerOpen ? (
          <ul
            id={listId}
            className={"br-mention-list"}
            role={"listbox"}
            aria-label={"提及讨论成员"}
          >
            {options.map((option, index) => (
              <li
                id={optionId(index)}
                role={"option"}
                aria-selected={index === safeIndex}
                className={"br-mention-option"}
                data-active={index === safeIndex}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(option);
                }}
                key={option.agentId}
              >
                <span>{option.name}</span>
                {option.role ? (
                  <span className={"br-muted br-small"}>
                    {boardroomRoleZh(option.role)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {tooLong ? (
          <p className={"br-error-text br-small"} role={"alert"}>
            {"消息长度超过 "}
            {COMPOSER_BODY_MAX.toLocaleString("en-US")}
            {" 个字符。"}
          </p>
        ) : null}
      </div>
      {canStartRound ? (
        <label className={"br-row br-small"}>
          <input
            type={"checkbox"}
            checked={askAll}
            disabled={busy || detail.participants.length === 0}
            onChange={(event) => setAskAll(event.target.checked)}
          />
          {" 请所有成员回复"}
        </label>
      ) : null}
      {canStartRound ? (
        <div className={"br-discussion-options br-row br-small"}>
          <label className={"br-row"}>
            {"讨论方式"}
            <select
              aria-label={"讨论方式"}
              className={"br-input"}
              value={discussionMode}
              disabled={busy || Boolean(activeRound)}
              onChange={(e) =>
                setDiscussionMode(
                  e.target.value === "parallel" ? "parallel" : "serial",
                )
              }
            >
              <option value={"serial"}>{"轮流讨论"}</option>
              <option value={"parallel"}>{"并行提案"}</option>
            </select>
          </label>
          {discussionMode === "parallel" ? (
            <label className={"br-row"}>
              {"同时回复"}
              <select
                aria-label={"同时回复人数"}
                className={"br-input"}
                value={maxConcurrency}
                disabled={busy || Boolean(activeRound)}
                onChange={(e) => setMaxConcurrency(Number(e.target.value))}
              >
                {[2, 3, 4].map((n) => (
                  <option value={n} key={n}>
                    {n + " 位"}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={"br-row"}>
            <input
              type={"checkbox"}
              checked={autoHandoff}
              disabled={busy || Boolean(activeRound)}
              onChange={(e) => setAutoHandoff(e.target.checked)}
            />
            {"自动交接"}
          </label>
          {autoHandoff ? (
            <label className={"br-row"}>
              {"最多追加"}
              <select
                aria-label={"自动交接上限"}
                className={"br-input"}
                value={maxHandoffs}
                disabled={busy || Boolean(activeRound)}
                onChange={(e) => setMaxHandoffs(Number(e.target.value))}
              >
                {[1, 2, 3].map((n) => (
                  <option value={n} key={n}>
                    {n + " 次"}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
      {autoHandoff && canStartRound ? (
        <p className={"br-muted br-small"}>
          {
            "成员可通过明确交接请求唤起本轮尚未发言的组员；每人本轮最多回复一次，仍受讨论次数与宿主预算限制。"
          }
        </p>
      ) : null}
      {canStartRound && !startsRound && !blockedByRound ? (
        <p className={"br-muted br-small"}>
          {"使用 @ 指定回复成员，发送后开始一轮讨论。"}
        </p>
      ) : null}
      {startsRound ? (
        <p className={"br-notice br-notice-warn"} role={"status"}>
          {"发送后将开始一轮讨论："}
          {replyNames.join(", ")}
          {discussionMode === "parallel"
            ? " 将基于相同快照独立回复。"
            : " 将依次回复。"}
        </p>
      ) : null}
      {blockedByRound ? (
        <p className={"br-notice br-notice-warn"} role={"status"}>
          {"当前轮次尚未结束。移除 @ 提及可发送普通消息，或等待本轮结束。"}
        </p>
      ) : null}
      {ignored && ignored.length > 0 ? (
        <div className={"br-notice br-notice-warn br-stack"} role={"status"}>
          <p>
            <strong>{"消息已发送，但以下提及未生效："}</strong>
          </p>
          <ul className={"br-stack"}>
            {ignored.map((mention) => (
              <li key={mention.agentId}>
                {mention.name ?? `Agent ${shortId(mention.agentId)}`}{" "}
                {IGNORED_REASON_TEXT[mention.reason]}
                {"."}
              </li>
            ))}
          </ul>
          <div className={"br-row"}>
            <button
              type={"button"}
              className={"br-btn"}
              onClick={() => setIgnored(null)}
            >
              {"关闭提示"}
            </button>
          </div>
        </div>
      ) : null}
      <div className={"br-footer"}>
        <span className={"br-muted br-small"}>
          {"Enter 发送 · Shift+Enter 换行"}
        </span>
        <button
          type={"submit"}
          className={"br-btn br-btn-primary"}
          disabled={busy || draft.trim() === "" || tooLong || blockedByRound}
        >
          {busy ? "正在发送…" : "发送"}
        </button>
      </div>
    </form>
  );
}
export {
  COMPOSER_BODY_MAX,
  boardroomDraftFallback,
  boardroomSessionDrafts,
  IGNORED_REASON_TEXT,
  ComposerRegion,
  ComposerForm,
};
