import type { ComponentType } from "react";
import type { HostAgent } from "../api.js";
import type { MessageView, RoundView, TurnView } from "../../api/types.js";
import { type BoardroomClient } from "../api.js";
import { type RegionProps } from "./frame.js";
interface TranscriptState {
  messages: MessageView[];
  hasEarlier: boolean;
  loading: boolean;
  /** The first load failed: nothing to show. */
  loadError: Error | null;
  /** A refresh after the first load failed: keep showing what we have. */
  refreshError: Error | null;
  earlierError: Error | null;
  loadingEarlier: boolean;
}

/**
 * The Room's transcript: the latest page, "load earlier" pages before it, and catch-up pages
 * after the newest Message whenever the Room changes. Messages are merged by id, so a Message
 * that arrives by two routes (the sender's own signal and the live event) shows once.
 */

/** A finished Turn that left no Message (silent, failed or skipped), shown inline where it ended. */
interface TurnMarker {
  turn: TurnView;
  round: RoundView;
  /** Where the marker sits in time (ms): see `turnMarkers`. */
  at: number;
}
type TranscriptItem =
  | {
      kind: "message";
      message: MessageView;
    }
  | {
      kind: "marker";
      marker: TurnMarker;
    };

/** Merge Messages and markers by time; a Message wins a tie, so a marker never precedes the Message it follows. */
// Maintained UI source. Build directly; do not patch compiled output.
import { toError, useAsyncResource } from "../hooks.js";
import { onMessagePosted } from "./message-bus.js";
import { shortId, formatTimestamp } from "../format.js";
import { TurnCost } from "../components/TurnCost.js";
import {
  useBoardroomApi,
  listCompanyAgents,
  useBoardroomClient,
} from "../api.js";
import { RegionFrame } from "./frame.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import { turnAgentLabel, turnSkipText, turnStatusText } from "../rounds.js";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  MarkdownBlock,
  copyTextToClipboard,
  Spinner,
  useHostContext,
} from "@paperclipai/plugin-sdk/ui";
import { Fragment } from "react/jsx-runtime";
var PAGE_SIZE = 50;
var STICK_DISTANCE = 80;
var CATCH_UP_PAGE = 200;
var CATCH_UP_MAX_PAGES = 10;
function mergeMessages(
  current: MessageView[],
  incoming: MessageView[],
  position: "start" | "end",
): MessageView[] {
  const known = new Set(current.map((m) => m.id));
  const fresh = incoming.filter((m) => !known.has(m.id));
  if (fresh.length === 0) return current;
  return position === "start" ? [...fresh, ...current] : [...current, ...fresh];
}
function useTranscript(
  client: BoardroomClient,
  roomId: string,
  refreshKey: number,
) {
  const [state, setState] = useState<TranscriptState>({
    messages: [],
    hasEarlier: false,
    loading: true,
    loadError: null,
    refreshError: null,
    earlierError: null,
    loadingEarlier: false,
  });
  const messagesRef = useRef<MessageView[]>([]);
  const epoch = useRef(0);
  const running = useRef(false);
  const again = useRef(false);
  const commit = useCallback((patch: Partial<TranscriptState>) => {
    if (patch.messages) messagesRef.current = patch.messages;
    setState((current) => ({
      ...current,
      ...patch,
    }));
  }, []);
  const loadLatest = useCallback(async () => {
    const mine = epoch.current;
    try {
      const page = await client.listMessages(roomId, {
        limit: PAGE_SIZE,
      });
      if (mine !== epoch.current) return;
      commit({
        messages: page.messages,
        hasEarlier: page.hasMore,
        loading: false,
        loadError: null,
        refreshError: null,
      });
    } catch (error) {
      if (mine !== epoch.current) return;
      commit({
        loading: false,
        loadError: messagesRef.current.length === 0 ? toError(error) : null,
        refreshError: messagesRef.current.length > 0 ? toError(error) : null,
      });
    }
  }, [client, roomId, commit]);
  const catchUpOnce = useCallback(async () => {
    const mine = epoch.current;
    if (messagesRef.current.length === 0) return loadLatest();
    try {
      for (let i = 0; i < CATCH_UP_MAX_PAGES; i += 1) {
        const last = messagesRef.current.at(-1);
        const page = await client.listMessages(roomId, {
          after: last!.id,
          limit: CATCH_UP_PAGE,
        });
        if (mine !== epoch.current) return;
        commit({
          messages: mergeMessages(messagesRef.current, page.messages, "end"),
          refreshError: null,
        });
        if (!page.hasMore || page.messages.length === 0) break;
      }
    } catch (error) {
      if (mine === epoch.current)
        commit({
          refreshError: toError(error),
        });
    }
  }, [client, roomId, commit, loadLatest]);
  const catchUp = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    const mine = epoch.current;
    try {
      do {
        again.current = false;
        await catchUpOnce();
      } while (again.current && mine === epoch.current);
    } finally {
      if (mine === epoch.current) running.current = false;
    }
  }, [catchUpOnce]);
  useEffect(() => {
    epoch.current += 1;
    running.current = false;
    again.current = false;
    messagesRef.current = [];
    setState({
      messages: [],
      hasEarlier: false,
      loading: true,
      loadError: null,
      refreshError: null,
      earlierError: null,
      loadingEarlier: false,
    });
    void loadLatest();
    return () => {
      epoch.current += 1;
    };
  }, [loadLatest]);
  const firstKey = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === firstKey.current) return;
    firstKey.current = refreshKey;
    void catchUp();
  }, [refreshKey, catchUp]);
  useEffect(
    () => onMessagePosted(roomId, () => void catchUp()),
    [roomId, catchUp],
  );
  const loadEarlier = useCallback(async () => {
    const first = messagesRef.current[0];
    if (!first) return;
    const mine = epoch.current;
    commit({
      loadingEarlier: true,
      earlierError: null,
    });
    try {
      const page = await client.listMessages(roomId, {
        before: first.id,
        limit: PAGE_SIZE,
      });
      if (mine !== epoch.current) return;
      commit({
        messages: mergeMessages(messagesRef.current, page.messages, "start"),
        hasEarlier: page.hasMore,
        loadingEarlier: false,
      });
    } catch (error) {
      if (mine === epoch.current)
        commit({
          loadingEarlier: false,
          earlierError: toError(error),
        });
    }
  }, [client, roomId, commit]);
  const retry = useCallback(() => {
    if (messagesRef.current.length === 0) {
      commit({
        loading: true,
        loadError: null,
      });
      void loadLatest();
    } else {
      void catchUp();
    }
  }, [commit, loadLatest, catchUp]);
  return {
    ...state,
    loadEarlier,
    retry,
  };
}
var MARKER_TEXT: Record<string, string> = {
  silent: "未回复",
  failed: "未能回复（本次执行失败）",
  skipped: "已跳过",
};
function turnMarkers(
  rounds: readonly RoundView[],
  messages: readonly MessageView[],
  hasEarlier: boolean,
): TurnMarker[] {
  const oldest = messages[0] ? Date.parse(messages[0].createdAt) : void 0;
  const replyAt = new Map(
    messages.flatMap((m) =>
      m.turnId ? [[m.turnId, Date.parse(m.createdAt)]] : [],
    ),
  );
  const markers: TurnMarker[] = [];
  for (const round of rounds) {
    let floor = -Infinity;
    for (const turn of [...round.turns].sort((a, b) => a.ord - b.ord)) {
      if (turn.status !== "finished" || !turn.finishedAt) continue;
      const ended = Date.parse(turn.finishedAt);
      if (!Number.isNaN(ended))
        floor = Math.max(floor, ended, replyAt.get(turn.id) ?? -Infinity);
      if (turn.outcome === "posted" || turn.outcome === null) continue;
      if (hasEarlier && oldest !== void 0 && floor < oldest) continue;
      markers.push({
        turn,
        round,
        at: floor,
      });
    }
  }
  return markers.sort(
    (a, b) =>
      a.at - b.at || a.round.seq - b.round.seq || a.turn.ord - b.turn.ord,
  );
}
function interleave(
  messages: readonly MessageView[],
  markers: readonly TurnMarker[],
): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  let next = 0;
  for (const message of messages) {
    while (
      next < markers.length &&
      markers[next].at < Date.parse(message.createdAt)
    ) {
      items.push({
        kind: "marker",
        marker: markers[next],
      });
      next += 1;
    }
    items.push({
      kind: "message",
      message,
    });
  }
  while (next < markers.length) {
    items.push({
      kind: "marker",
      marker: markers[next],
    });
    next += 1;
  }
  return items;
}
function authorLabel(
  message: MessageView,
  currentUserId: string | null | undefined,
): string {
  if (message.authorKind === "agent")
    return (
      message.authorName ?? `已移除的 Agent（${shortId(message.authorId)}）`
    );
  if (currentUserId && message.authorId === currentUserId) return "你";
  if (message.authorName) return message.authorName;
  return message.authorId === "local-board"
    ? "管理者"
    : `管理者 ${shortId(message.authorId)}`;
}
function MessageArticleBase({
  message,
  userId,
  activeAgentIds,
  turn,
  agents,
}: MessageArticleProps) {
  const self = message.authorId === userId;
  const [copyState, setCopyState] = useState("复制消息");
  useEffect(() => { setCopyState("复制消息"); }, [message.body]);
  const agent = agents?.find((a) => a.id === message.authorId);
  const avatar =
    agent?.avatarUrl ??
    (agent?.appearance?.customAvatarAssetId
      ? "/api/assets/" +
        encodeURIComponent(agent.appearance.customAvatarAssetId) +
        "/content"
      : null);
  return (
    <article
      className={"br-message"}
      data-message-id={message.id}
      data-self={self ? "true" : undefined}
      data-author-kind={message.authorKind}
    >
      {!self ? (
        <header className={"br-message-head"}>
          {avatar ? (
            <img src={avatar} alt={""} className={"br-message-avatar"} />
          ) : null}
          <strong>{authorLabel(message, userId)}</strong>
          {message.authorKind === "agent" &&
          !activeAgentIds.has(message.authorId.toLowerCase()) ? (
            <span className={"br-muted br-small"}>{"已退出讨论组"}</span>
          ) : null}
        </header>
      ) : null}
      <div className={"br-message-body"}>
        <MarkdownBlock content={message.body} messageAuthor={message.authorKind === "agent" ? "agent" : "human"} />
      </div>
      <footer className={"br-message-footer"}>
        <time dateTime={message.createdAt} title={formatTimestamp(message.createdAt)}>
          {formatTimestamp(message.createdAt)}
        </time>
        {turn ? (
          <details className={"br-message-cost"}>
            <summary>{"用量"}</summary>
            <TurnCost cost={turn.cost} />
          </details>
        ) : null}
        <button type="button" className="br-message-copy" aria-label="复制消息" title={copyState} onClick={async () => {
          try { await copyTextToClipboard(message.body); setCopyState("已复制"); }
          catch { setCopyState("复制失败，请重试"); }
        }}>{copyState}</button>
      </footer>
    </article>
  );
}
function TranscriptRegion({
  MessageArticle = MessageArticleBase,
  companyId,
  detail,
  refreshKey,
}: RegionProps & {
  MessageArticle?: ComponentType<MessageArticleProps>;
}) {
  const rosterApi = useBoardroomApi();
  const roster = useAsyncResource(
    () => listCompanyAgents(rosterApi, companyId),
    [rosterApi, companyId],
  );
  const roomId = detail.room.id;
  const client = useBoardroomClient(companyId);
  const { userId } = useHostContext();
  const transcript = useTranscript(client, roomId, refreshKey);
  const rounds = useAsyncResource(
    () => client.listRounds(roomId),
    [client, roomId],
    refreshKey,
  );
  const items = useMemo(
    () =>
      interleave(
        transcript.messages,
        turnMarkers(
          rounds.data?.rounds ?? [],
          transcript.messages,
          transcript.hasEarlier,
        ),
      ),
    [transcript.messages, transcript.hasEarlier, rounds.data],
  );
  const turnsById = useMemo(
    () =>
      new Map(
        (rounds.data?.rounds ?? [])
          .flatMap((round) => round.turns)
          .map((turn) => [turn.id, turn]),
      ),
    [rounds.data],
  );
  const activeAgentIds = useMemo(
    () => new Set(detail.participants.map((p) => p.agentId.toLowerCase())),
    [detail.participants],
  );
  const scroller = useRef<HTMLDivElement | null>(null);
  const stuckToEnd = useRef(true);
  const prependAnchor = useRef<{
    height: number;
    top: number;
  } | null>(null);
  const lastSeenId = useRef<string | null>(null);
  const loadEarlier = () => {
    const el = scroller.current;
    if (el)
      prependAnchor.current = {
        height: el.scrollHeight,
        top: el.scrollTop,
      };
    void transcript.loadEarlier();
  };
  const newestId = transcript.messages.at(-1)?.id ?? null;
  const oldestId = transcript.messages[0]?.id ?? null;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const anchor = prependAnchor.current;
    if (anchor && newestId === lastSeenId.current) {
      el.scrollTop = el.scrollHeight - anchor.height + anchor.top;
      prependAnchor.current = null;
      return;
    }
    prependAnchor.current = null;
    if (newestId !== lastSeenId.current) {
      lastSeenId.current = newestId;
      if (stuckToEnd.current) el.scrollTop = el.scrollHeight;
    }
  }, [newestId, oldestId, transcript.loading]);
  const onScroll = () => {
    const el = scroller.current;
    if (el)
      stuckToEnd.current =
        el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_DISTANCE;
  };
  return (
    <RegionFrame region={"transcript"} title={"讨论记录"}>
      {transcript.loading ? (
        <p className={"br-row"} aria-live={"polite"}>
          <Spinner size={"sm"} label={"正在加载讨论记录"} />
          <span className={"br-muted"}>{"正在加载讨论记录…"}</span>
        </p>
      ) : transcript.loadError ? (
        <ErrorNotice
          title={"讨论记录加载失败"}
          error={transcript.loadError}
          onRetry={transcript.retry}
        />
      ) : (
        <Fragment>
          {transcript.refreshError ? (
            <ErrorNotice
              title={"讨论记录刷新失败"}
              error={transcript.refreshError}
              onRetry={transcript.retry}
            />
          ) : null}
          {rounds.error ? (
            <ErrorNotice
              title={"发言标记加载失败"}
              error={rounds.error}
              onRetry={rounds.reload}
            />
          ) : null}
          <div
            ref={scroller}
            onScroll={onScroll}
            className={"br-transcript"}
            role={"log"}
            aria-label={"讨论记录"}
            tabIndex={0}
          >
            {transcript.hasEarlier ? (
              <div className={"br-stack"}>
                {transcript.earlierError ? (
                  <ErrorNotice
                    title={"历史消息加载失败"}
                    error={transcript.earlierError}
                  />
                ) : null}
                <button
                  type={"button"}
                  className={"br-btn"}
                  onClick={loadEarlier}
                  disabled={transcript.loadingEarlier}
                >
                  {transcript.loadingEarlier
                    ? "正在加载历史消息…"
                    : "加载更早消息"}
                </button>
              </div>
            ) : null}
            {transcript.messages.length === 0 ? (
              <p className={"br-muted"}>{"暂无消息。"}</p>
            ) : (
              items.map((item) =>
                item.kind === "marker" ? (
                  <p
                    className={"br-turn-marker"}
                    role={"status"}
                    data-turn-id={item.marker.turn.id}
                    data-turn-outcome={item.marker.turn.outcome ?? ""}
                    key={`turn-${item.marker.turn.id}`}
                  >
                    <strong>{turnAgentLabel(item.marker.turn)}</strong>{" "}
                    <span>
                      {MARKER_TEXT[item.marker.turn.outcome ?? ""] ??
                        "finished"}
                    </span>
                    {(item.marker.turn.outcome === "failed" ||
                      item.marker.turn.outcome === "skipped") &&
                    item.marker.turn.hostMessage ? (
                      <span className={"br-small"}>
                        {item.marker.turn.hostMessage}
                      </span>
                    ) : null}
                    {item.marker.turn.outcome === "skipped" ? (
                      <span className={"br-small"} data-skip-reason={true}>
                        {turnSkipText(item.marker.turn)}
                      </span>
                    ) : (
                      <TurnCost cost={item.marker.turn.cost} />
                    )}
                  </p>
                ) : (
                  <MessageArticle
                    agents={roster.data ?? []}
                    message={item.message}
                    userId={userId}
                    activeAgentIds={activeAgentIds}
                    turn={
                      item.message.turnId
                        ? turnsById.get(item.message.turnId)
                        : void 0
                    }
                    key={item.message.id}
                  />
                ),
              )
            )}
            {detail.activeRound ? (
              <div
                className={"br-pending-replies br-small br-muted"}
                role={"status"}
                aria-live={"polite"}
              >
                {detail.activeRound.turns
                  .filter((t) => t.status !== "finished")
                  .map((t) => (
                    <p key={t.id}>
                      {turnAgentLabel(t) + " · " + turnStatusText(t)}
                    </p>
                  ))}
              </div>
            ) : null}
          </div>
        </Fragment>
      )}
    </RegionFrame>
  );
}
export {
  PAGE_SIZE,
  STICK_DISTANCE,
  CATCH_UP_PAGE,
  CATCH_UP_MAX_PAGES,
  mergeMessages,
  useTranscript,
  MARKER_TEXT,
  turnMarkers,
  interleave,
  authorLabel,
  MessageArticleBase,
  TranscriptRegion,
};
export interface MessageArticleProps {
  message: MessageView;
  userId?: string | null;
  activeAgentIds: Set<string>;
  turn?: TurnView;
  agents: HostAgent[];
}

