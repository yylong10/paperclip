import type { MemoryEntry } from "../../engine/memory-format.js";
import { toError } from "../hooks.js";
import type {
  DiscussionRegionProps,
  RoundListResponse,
  MemoryResponse,
  MessageView,
} from "../contracts.js";
import { useBoardroomApi } from "../api.js";
import { useAsyncResource } from "../hooks.js";
import * as MemoryReact from "react";
import { MarkdownBlock as MemoryMarkdown } from "@paperclipai/plugin-sdk/ui";
export function DiscussionContextRegion({
  companyId,
  detail,
  refreshKey,
}: DiscussionRegionProps) {
  const api = useBoardroomApi(),
    roomId = detail.room.id;
  const memory = useAsyncResource(
    () =>
      api.get<MemoryResponse>(`/rooms/${roomId}/memory`, {
        companyId,
      }),
    [api, roomId],
    refreshKey,
  );
  const rounds = useAsyncResource(
    () =>
      api.get<RoundListResponse>(`/rooms/${roomId}/rounds`, {
        companyId,
      }),
    [api, roomId],
    refreshKey,
  );
  const [busy, setBusy] = MemoryReact.useState(""),
    [error, setError] = MemoryReact.useState("");
  const [showRemoved, setShowRemoved] = MemoryReact.useState(false),
    [source, setSource] = MemoryReact.useState<MessageView | null>(null);
  const entries = memory.data?.entries ?? [],
    active = entries.filter((e) => !e.dismissed);
  const openCount = active.filter(
    (e) => !e.resolved && (e.questions.length || e.disagreements.length),
  ).length;
  const visible = entries.filter((e) => showRemoved || !e.dismissed);
  const handoffs = (rounds.data?.rounds ?? [])
    .flatMap((r) =>
      (r.handoffViews ?? []).map((h) => ({
        ...h,
        roundSeq: r.seq,
        roundId: r.id,
      })),
    )
    .slice(0, 40);
  async function change(
    entry: MemoryEntry,
    patch: Partial<Pick<MemoryEntry, "pinned" | "resolved" | "dismissed">>,
  ) {
    setBusy(entry.id);
    setError("");
    try {
      await api.patch(`/rooms/${roomId}/memory/${entry.id}`, {
        companyId,
        ...patch,
      });
      memory.reload();
    } catch (e) {
      setError(toError(e).message || "讨论记忆更新失败，请重试。");
    } finally {
      setBusy("");
    }
  }
  async function showSource(id: string | null) {
    if (!id) {
      setError("来源消息暂不可用。");
      return;
    }
    setError("");
    try {
      const result = await api.get<{
        message: MessageView;
      }>(`/rooms/${roomId}/messages/${id}`, {
        companyId,
      });
      setSource(result.message);
    } catch (e) {
      setError(toError(e).message || "来源消息加载失败，请重试。");
    }
  }
  const status: Record<string, string> = {
    waiting: "等待处理",
    queued: "已排队",
    running: "正在回复",
    posted: "已回复",
    failed: "执行失败",
    stopped: "已停止",
    skipped: "未执行",
  };
  return (
    <details className="br-context-panel">
      <summary>
        讨论记忆与交接{" "}
        <span className="br-muted br-small">
          {active.length} 条记忆 · {openCount} 项待处理 · {handoffs.length}{" "}
          条交接
        </span>
      </summary>
      <div className="br-context-body br-stack">
        <p className="br-muted br-small">
          工作记忆仅供讨论参考，不代表用户批准。每轮优先携带置顶与未处理事项，原文可查；人工结论在“讨论详情”中单独维护。
        </p>
        {error ? (
          <p role="alert" className="br-error-text">
            {error}
          </p>
        ) : null}
        {memory.error ? (
          <p role="alert">
            讨论记忆加载失败。
            <button type="button" className="br-btn" onClick={memory.reload}>
              重试
            </button>
          </p>
        ) : null}
        {source ? (
          <section className="br-context-source" aria-label="来源消息">
            <div className="br-row">
              <strong>来源原文 · {source.authorName ?? "用户"}</strong>
              <button
                type="button"
                className="br-btn"
                onClick={() => setSource(null)}
              >
                关闭原文
              </button>
            </div>
            <MemoryMarkdown content={source.body} />
          </section>
        ) : null}
        <h3>讨论工作记忆</h3>
        <label className="br-row br-small">
          <input
            type="checkbox"
            checked={showRemoved}
            onChange={(e) => setShowRemoved(e.target.checked)}
          />
          显示已移出条目
        </label>
        {memory.loading ? (
          <p className="br-muted">正在加载讨论记忆…</p>
        ) : !visible.length ? (
          <p className="br-muted">尚无工作记忆，消息发送后自动整理。</p>
        ) : null}
        {visible.map((entry) => (
          <article
            key={entry.id}
            className="br-context-entry"
            data-memory-id={entry.id}
            data-dismissed={entry.dismissed || undefined}
          >
            <div className="br-row br-small">
              <strong>
                {entry.kind === "model_summary"
                  ? "模型归纳 · 未确认"
                  : entry.kind === "user_excerpt"
                    ? "用户消息摘录"
                    : "成员回复摘录"}
              </strong>
              {entry.pinned ? <span>已置顶</span> : null}
              {entry.resolved ? <span>已处理</span> : null}
              {entry.dismissed ? <span>已移出</span> : null}
            </div>
            <p className="br-memory-summary">{entry.summary}</p>
            {entry.questions.length ? (
              <div>
                <strong>待解决问题{entry.resolved ? "（已处理）" : ""}</strong>
                <ul>
                  {entry.questions.map((q: string, i: number) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {entry.disagreements.length ? (
              <div>
                <strong>分歧{entry.resolved ? "（已处理）" : ""}</strong>
                <ul>
                  {entry.disagreements.map((q: string, i: number) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="br-row br-context-actions">
              <button
                type="button"
                className="br-btn"
                onClick={() => void showSource(entry.sourceMessageId)}
              >
                查看来源
              </button>
              {detail.permissions.canControl ? (
                <>
                  <button
                    type="button"
                    className="br-btn"
                    disabled={busy === entry.id}
                    onClick={() =>
                      void change(entry, {
                        pinned: !entry.pinned,
                      })
                    }
                  >
                    {entry.pinned ? "取消置顶" : "置顶"}
                  </button>
                  {entry.questions.length || entry.disagreements.length ? (
                    <button
                      type="button"
                      className="br-btn"
                      disabled={busy === entry.id}
                      onClick={() =>
                        void change(entry, {
                          resolved: !entry.resolved,
                        })
                      }
                    >
                      {entry.resolved ? "恢复待处理" : "标为已处理"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="br-btn"
                    disabled={busy === entry.id}
                    onClick={() =>
                      void change(entry, {
                        dismissed: !entry.dismissed,
                      })
                    }
                  >
                    {entry.dismissed ? "恢复记忆" : "移出工作记忆"}
                  </button>
                </>
              ) : null}
            </div>
          </article>
        ))}
        {memory.data?.backfillMayRemain ? (
          <button type="button" className="br-btn" onClick={memory.reload}>
            继续整理更早消息
          </button>
        ) : null}
        <h3>交接记录</h3>
        {rounds.error ? (
          <p role="alert">
            交接记录加载失败。
            <button type="button" className="br-btn" onClick={rounds.reload}>
              重试
            </button>
          </p>
        ) : null}
        {!handoffs.length ? (
          <p className="br-muted">尚无明确交接请求。</p>
        ) : null}
        {handoffs.map((h) => (
          <article
            key={h.roundId + h.sourceTurnId + h.requestedName}
            className="br-context-entry"
            data-handoff-status={h.currentStatus}
          >
            <div className="br-row">
              <strong>
                {h.fromName} → {h.targetName}
              </strong>
              <span className="br-muted br-small">
                第 {h.roundSeq} 轮 · {status[h.currentStatus] ?? "待核实"}
              </span>
            </div>
            {h.question ? <p>{h.question}</p> : null}
            <p className="br-muted br-small">{h.reasonText}</p>
            <div className="br-row br-context-actions">
              <button
                type="button"
                className="br-btn"
                onClick={() => void showSource(h.sourceMessageId)}
              >
                查看交接原文
              </button>
              {h.targetMessageId ? (
                <button
                  type="button"
                  className="br-btn"
                  onClick={() => void showSource(h.targetMessageId)}
                >
                  查看回复
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </details>
  );
}
