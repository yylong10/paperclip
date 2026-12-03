import type { RegionProps } from "./frame.js";
import type { MessageArticleProps } from "./transcript.js";
import type { WrapupView, WrapupTask } from "../contracts.js";
import { toError } from "../hooks.js";
import type {
  DiscussionRegionProps,
  RoundListResponse,
  WrapupsResponse,
  RoundUsageResponse,
  MessageView,
} from "../contracts.js";
import { DiscussionControlRegion } from "./intervention-panel.tsx";
import { DiscussionContextRegion } from "./context-panel.tsx";
import { TranscriptRegion, MessageArticleBase } from "./transcript.js";
import { useBoardroomApi } from "../api.js";
import { useAsyncResource } from "../hooks.js";
import * as WorkflowReact from "react";
import { MarkdownBlock as WorkflowMarkdown } from "@paperclipai/plugin-sdk/ui";
const WorkflowContext = WorkflowReact.createContext<RegionProps | null>(null);
const roomUrl = (id: string) =>
  "/" +
  window.location.pathname.split("/").filter(Boolean)[0] +
  "/boardroom/" +
  encodeURIComponent(id);
const issueUrl = (id: string) =>
  "/" +
  window.location.pathname.split("/").filter(Boolean)[0] +
  "/issues/" +
  encodeURIComponent(id);
const compact = (n: number) =>
  new Intl.NumberFormat("zh-CN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
export function DiscussionToolsRegion(props: DiscussionRegionProps) {
  const root = WorkflowReact.useRef<HTMLDivElement>(null);
  WorkflowReact.useEffect(() => {
    const element = root.current;
    if (!element) return;
    const toggle = (event: Event) => {
      const target = event.target;
      if (
        !(target instanceof HTMLDetailsElement) ||
        !target.open ||
        target.parentElement !== element
      )
        return;
      for (const item of element.children)
        if (item !== target && item instanceof HTMLDetailsElement)
          item.open = false;
    };
    element.addEventListener("toggle", toggle, true);
    return () => element.removeEventListener("toggle", toggle, true);
  }, []);
  return (
    <div ref={root} className="br-discussion-tools">
      <DiscussionWorkflowRegion {...props} />
      <DiscussionControlRegion {...props} />
      <DiscussionContextRegion {...props} />
    </div>
  );
}
export function WorkflowTranscriptRegion(props: RegionProps) {
  return (
    <WorkflowContext.Provider value={props}>
      <TranscriptRegion {...props} MessageArticle={MessageArticle} />
    </WorkflowContext.Provider>
  );
}
export function MessageArticle(props: MessageArticleProps) {
  const context = WorkflowReact.useContext(WorkflowContext),
    api = useBoardroomApi(),
    m = props.message;
  const [branch, setBranch] = WorkflowReact.useState(false),
    [title, setTitle] = WorkflowReact.useState(""),
    [busy, setBusy] = WorkflowReact.useState(false),
    [error, setError] = WorkflowReact.useState(""),
    [original, setOriginal] = WorkflowReact.useState<MessageView | null>(null);
  const branchKey = WorkflowReact.useRef<string | null>(null);
  async function createBranch() {
    if (!context || !title.trim()) return;
    setBusy(true);
    setError("");
    branchKey.current ??= crypto.randomUUID();
    try {
      const result = await api.post<{
        room: {
          id: string;
        };
      }>(`/rooms/${context.detail.room.id}/branches`, {
        companyId: context.companyId,
        messageId: m.id,
        title,
        idempotencyKey: branchKey.current,
      });
      window.location.assign(roomUrl(result.room.id));
    } catch (e) {
      setError(toError(e).message || "新议题创建失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  async function source() {
    if (!context) return;
    try {
      const r = await api.get<{
        message: MessageView;
      }>(`/rooms/${context.detail.room.id}/messages/${m.replyToMessageId}`, {
        companyId: context.companyId,
      });
      setOriginal(r.message);
    } catch (e) {
      setError(toError(e).message || "引用来源暂不可用。");
    }
  }
  return (
    <div className="br-message-wrap" id={"br-message-" + m.id}>
      {m.replyToMessageId && context ? (
        <details
          className="br-reply-source"
          onToggle={(e) => {
            if (e.currentTarget.open && !original) void source();
          }}
        >
          <summary>引用消息 · 查看原文</summary>
          {original ? (
            <WorkflowMarkdown content={original.body} />
          ) : (
            <p className="br-muted">正在加载来源…</p>
          )}
        </details>
      ) : null}
      <MessageArticleBase {...props} />
      {context ? (
        <div className="br-message-actions">
          {context.detail.permissions.canPost ? (
            <button
              type="button"
              className="br-btn"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent("boardroom-quote", {
                    detail: {
                      companyId: context.companyId,
                      roomId: context.detail.room.id,
                      message: {
                        id: m.id,
                        authorName: m.authorName,
                        body: m.body.slice(0, 200),
                      },
                    },
                  }),
                );
                document
                  .querySelector<HTMLTextAreaElement>(".br-composer-input")
                  ?.focus();
              }}
            >
              引用回复
            </button>
          ) : null}
          {context.detail.permissions.canControl ? (
            <button
              type="button"
              className="br-btn"
              onClick={() => {
                setBranch(true);
                setTitle("");
                branchKey.current = null;
              }}
            >
              另开议题
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="br-error-text">
          {error}
        </p>
      ) : null}
      {branch ? (
        <div
          className="br-dialog-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setBranch(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !busy) setBranch(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="另开议题"
            className="br-branch-dialog br-stack"
          >
            <h3>从这条消息另开议题</h3>
            {error ? (
              <p role="alert" className="br-error-text">
                {error}
              </p>
            ) : null}
            <p className="br-muted br-small">
              保留来源链接与必要背景，沿用当前组员；新建后由你发起讨论。
            </p>
            <label>
              议题名称
              <input
                className="br-input"
                aria-label="分支议题名称"
                autoFocus
                maxLength={200}
                value={title}
                disabled={busy}
                onChange={(e) => {
                  setTitle(e.target.value);
                  branchKey.current = null;
                }}
              />
            </label>
            <div className="br-row">
              <button
                className="br-btn"
                disabled={busy}
                onClick={() => setBranch(false)}
              >
                取消
              </button>
              <button
                className="br-btn"
                disabled={busy || !title.trim()}
                onClick={() => void createBranch()}
              >
                {busy ? "正在创建…" : "新建议题"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
export function DiscussionWorkflowRegion({
  companyId,
  detail,
  refreshKey,
}: DiscussionRegionProps) {
  const api = useBoardroomApi(),
    roomId = detail.room.id,
    canControl = detail.permissions.canControl;
  const rounds = useAsyncResource(
    () =>
      api.get<RoundListResponse>(`/rooms/${roomId}/rounds`, {
        companyId,
      }),
    [api, roomId],
    refreshKey,
  );
  const wrapups = useAsyncResource(
    () =>
      api.get<WrapupsResponse>(`/rooms/${roomId}/wrapups`, {
        companyId,
      }),
    [api, roomId],
    refreshKey,
  );
  const items = rounds.data?.rounds ?? [],
    ended = items.filter(
      (r) =>
        ["completed", "stopped"].includes(r.status) &&
        r.turns.some((t) => t.messageId),
    ),
    active = items.find((r) => ["running", "paused"].includes(r.status));
  const [selected, setSelected] = WorkflowReact.useState(""),
    [reviewers, setReviewers] = WorkflowReact.useState<string[]>([]),
    [summarizer, setSummarizer] = WorkflowReact.useState(""),
    [busy, setBusy] = WorkflowReact.useState(""),
    [error, setError] = WorkflowReact.useState(""),
    [notice, setNotice] = WorkflowReact.useState(""),
    [editor, setEditor] = WorkflowReact.useState<WrapupView | null>(null),
    [confirmed, setConfirmed] = WorkflowReact.useState<Record<string, boolean>>(
      {},
    ),
    [assignees, setAssignees] = WorkflowReact.useState<Record<string, string>>(
      {},
    );
  const pending = WorkflowReact.useRef<{
      signature: string;
      key: string;
    } | null>(null),
    chosen = items.find((r) => r.id === selected) ?? items[0],
    source = ended.find((r) => r.id === selected) ?? ended[0];
  const usage = useAsyncResource(
    () =>
      chosen
        ? api.get<RoundUsageResponse>(
            `/rooms/${roomId}/rounds/${chosen.id}/usage`,
            {
              companyId,
            },
          )
        : Promise.resolve(null),
    [api, roomId, chosen?.id],
    refreshKey,
  );
  WorkflowReact.useEffect(() => {
    setSelected("");
    setReviewers([]);
    setSummarizer("");
    setError("");
    setNotice("");
    setEditor(null);
    setConfirmed({});
    setAssignees({});
    pending.current = null;
  }, [roomId]);
  const summaryAgent =
    summarizer ||
    detail.participants.find((p) => p.name === "秘书")?.agentId ||
    detail.participants[0]?.agentId;
  const actions = wrapups.data?.actions ?? [];
  async function follow(phase: "review" | "wrapup") {
    if (!source) return;
    setBusy(phase);
    setError("");
    setNotice("");
    const mentions = phase === "wrapup" ? [summaryAgent] : reviewers;
    const signature = source.id + phase + mentions.join(",");
    if (pending.current?.signature !== signature)
      pending.current = {
        signature,
        key: crypto.randomUUID(),
      };
    try {
      await api.post(`/rooms/${roomId}/messages`, {
        companyId,
        body:
          phase === "review"
            ? `请对第 ${source.seq} 轮进行交叉评议，比较依据、风险与分歧；不执行项目工作。`
            : `请整理第 ${source.seq} 轮的收尾草稿与候选任务，所有建议仍需用户确认。`,
        mentions,
        workflowPhase: phase,
        sourceRoundId: source.id,
        idempotencyKey: pending.current.key,
      });
      pending.current = null;
      setNotice(
        phase === "review"
          ? "已发起指定成员的交叉评议。"
          : "已请指定成员整理草稿；完成后显示在下方。",
      );
      rounds.reload();
      wrapups.reload();
    } catch (e) {
      setError(toError(e).message || "讨论请求未完成，请重试。");
    } finally {
      setBusy("");
    }
  }
  async function saveDraft() {
    if (!editor) return;
    setBusy("save");
    setError("");
    try {
      await api.patch(`/rooms/${roomId}/wrapups/${editor.id}`, {
        companyId,
        expectedRevision: editor.revision,
        draft: editor.draft,
      });
      setEditor(null);
      wrapups.reload();
    } catch (e) {
      setError(toError(e).message || "草稿保存失败。");
    } finally {
      setBusy("");
    }
  }
  async function createTask(w: WrapupView, t: WrapupTask) {
    setBusy(t.id);
    setError("");
    setNotice("");
    try {
      await api.post(`/rooms/${roomId}/wrapups/${w.id}/tasks/${t.id}/create`, {
        companyId,
        confirmed: true,
        expectedRevision: w.revision,
        assigneeAgentId: assignees[t.id] || undefined,
      });
      setNotice("已创建待办任务，未启动执行。");
      wrapups.reload();
    } catch (e) {
      setError(toError(e).message || "创建结果待核对，请勿重复提交。");
      wrapups.reload();
    } finally {
      setBusy("");
    }
  }
  return (
    <details className="br-context-panel br-workflow-panel">
      <summary>
        评议与收尾{" "}
        <span className="br-muted br-small">
          {wrapups.data?.wrapups?.length ?? 0} 份草稿
        </span>
      </summary>
      <div className="br-context-body br-stack">
        {detail.room.parentRoomId ? (
          <p className="br-small">
            来源议题：
            <a
              href={
                roomUrl(detail.room.parentRoomId) +
                "#br-message-" +
                detail.room.parentMessageId
              }
            >
              查看原讨论
            </a>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="br-error-text">
            {error}
          </p>
        ) : null}
        {notice ? <p role="status">{notice}</p> : null}
        {rounds.error || wrapups.error ? (
          <p role="alert">
            讨论资料加载失败。
            <button
              className="br-btn"
              onClick={() => {
                rounds.reload();
                wrapups.reload();
              }}
            >
              重试加载
            </button>
          </p>
        ) : null}
        <label>
          查看轮次
          <select
            className="br-input"
            aria-label="工作流轮次"
            value={chosen?.id ?? ""}
            onChange={(e) => setSelected(e.target.value)}
          >
            {!items.length ? <option value="">尚无讨论轮次</option> : null}
            {items.map((r) => (
              <option key={r.id} value={r.id}>
                第 {r.seq} 轮 ·{" "}
                {r.workflowPhase === "review"
                  ? "交叉评议"
                  : r.workflowPhase === "wrapup"
                    ? "收尾整理"
                    : "讨论"}
              </option>
            ))}
          </select>
        </label>
        <section>
          <h3>本轮消耗</h3>
          {usage.error ? (
            <p role="alert">
              用量加载失败。
              <button className="br-btn" onClick={usage.reload}>
                重试
              </button>
            </p>
          ) : null}
          {usage.data?.totals ? (
            <>
              <div className="br-usage-overview">
                <span>{usage.data.totals.calls} 次调用</span>
                <span>
                  已记录费用 US${(usage.data.totals.costCents / 100).toFixed(4)}
                </span>
                <span>
                  输入 {compact(usage.data.totals.inputTokens)} · 输出{" "}
                  {compact(usage.data.totals.outputTokens)}
                </span>
              </div>
              {usage.data.totals.missingReceipts ? (
                <p className="br-muted br-small">
                  {usage.data.totals.missingReceipts}{" "}
                  次运行尚无用量回报，当前统计可能不完整。
                </p>
              ) : null}
              <div className="br-table-scroll">
                <table className="br-usage-table">
                  <thead>
                    <tr>
                      <th>成员／模型</th>
                      <th>调用</th>
                      <th>输入／缓存／输出</th>
                      <th>记录费用</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.data.models.map((m) => (
                      <tr key={m.agentId + m.provider + m.model}>
                        <td>
                          {m.agentName}
                          <small>
                            {m.provider} · {m.model}
                          </small>
                        </td>
                        <td>{m.calls}</td>
                        <td>
                          {compact(m.inputTokens)}／
                          {compact(m.cachedInputTokens)}／
                          {compact(m.outputTokens)}
                        </td>
                        <td>
                          US${(m.costCents / 100).toFixed(4)}
                          {m.subscriptionEvents ? (
                            <small>含订阅用量</small>
                          ) : null}
                          {m.unpriced ? <small>费用未完整计价</small> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="br-muted br-small">
                缓存按服务商原始字段列示；订阅 Token
                无法直接折算套餐扣额，零记录费用不代表没有消耗。
              </p>
            </>
          ) : (
            <p className="br-muted">
              {chosen ? "正在加载用量…" : "尚无运行记录。"}
            </p>
          )}
        </section>
        {canControl && detail.room.status === "open" && source ? (
          <section className="br-stack">
            <h3>继续评议或整理草稿</h3>
            <p className="br-muted br-small">
              来源：第 {source.seq}{" "}
              轮。每次操作都会调用所选成员并消耗额度，不自动追加后续轮次。
            </p>
            <fieldset>
              <legend>评议成员</legend>
              {detail.participants.map((p) => (
                <label className="br-inline-choice" key={p.agentId}>
                  <input
                    type="checkbox"
                    checked={reviewers.includes(p.agentId)}
                    disabled={!!busy || !!active}
                    onChange={(e) =>
                      setReviewers((v) =>
                        e.target.checked
                          ? [...v, p.agentId]
                          : v.filter((id) => id !== p.agentId),
                      )
                    }
                  />
                  {p.name ?? "成员"}
                </label>
              ))}
            </fieldset>
            <button
              className="br-btn"
              disabled={!!busy || !!active || !reviewers.length}
              onClick={() => void follow("review")}
            >
              发起交叉评议
            </button>
            <label>
              收尾整理成员
              <select
                className="br-input"
                aria-label="收尾整理成员"
                value={summaryAgent ?? ""}
                onChange={(e) => setSummarizer(e.target.value)}
              >
                {detail.participants.map((p) => (
                  <option key={p.agentId} value={p.agentId}>
                    {p.name ?? "成员"}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="br-btn"
              disabled={!!busy || !!active || !summaryAgent}
              onClick={() => void follow("wrapup")}
            >
              生成收尾与任务草稿
            </button>
            {active ? (
              <p className="br-muted br-small">
                请先等待当前轮次结束，或停止当前轮次。
              </p>
            ) : null}
          </section>
        ) : null}
        <h3>收尾草稿 · 待确认</h3>
        {!wrapups.data?.wrapups?.length ? (
          <p className="br-muted">
            尚无结构化草稿。若模型格式不符，可查看原回复后重新整理。
          </p>
        ) : null}
        {(wrapups.data?.wrapups ?? []).map((w) => (
          <article className="br-context-entry" key={w.id}>
            <WorkflowMarkdown content={w.draft.summary} />
            {w.draft.questions.length ? (
              <>
                <strong>待决定事项</strong>
                <ul>
                  {w.draft.questions.map((q: string, i: number) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </>
            ) : null}
            {canControl ? (
              <button
                className="br-btn"
                disabled={!!busy}
                onClick={() => setEditor(JSON.parse(JSON.stringify(w)))}
              >
                编辑草稿
              </button>
            ) : null}
            {w.draft.tasks.map((t) => {
              const action = actions.find((a) => a.task_id === t.id);
              return (
                <section className="br-context-entry" key={t.id}>
                  <strong>{t.title}</strong>
                  <WorkflowMarkdown content={t.description} />
                  {t.suggestedAgentName ? (
                    <p className="br-muted br-small">
                      建议负责人：{t.suggestedAgentName}（未分配）
                    </p>
                  ) : null}
                  {action?.issue_id ? (
                    <a href={issueUrl(action.issue_id)}>查看已创建任务</a>
                  ) : canControl ? (
                    <div className="br-stack">
                      <label>
                        创建时负责人
                        <select
                          className="br-input"
                          aria-label={"任务负责人 " + t.title}
                          value={assignees[t.id] ?? ""}
                          disabled={!!busy || !!action}
                          onChange={(e) =>
                            setAssignees((v) => ({
                              ...v,
                              [t.id]: e.target.value,
                            }))
                          }
                        >
                          <option value="">暂不分配</option>
                          {detail.participants.map((p) => (
                            <option key={p.agentId} value={p.agentId}>
                              {p.name ?? "成员"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="br-row br-small">
                        <input
                          type="checkbox"
                          checked={!!confirmed[t.id]}
                          disabled={!!busy}
                          onChange={(e) =>
                            setConfirmed((v) => ({
                              ...v,
                              [t.id]: e.target.checked,
                            }))
                          }
                        />
                        确认创建此待办；不代表方案或预算获批
                      </label>
                      <button
                        className="br-btn"
                        disabled={!!busy || !confirmed[t.id] || !!editor}
                        onClick={() => void createTask(w, t)}
                      >
                        {action ? "查询原创建结果" : "确认创建待办"}
                      </button>
                    </div>
                  ) : null}
                </section>
              );
            })}
          </article>
        ))}
        {editor ? (
          <section role="region" aria-label="编辑收尾草稿" className="br-stack">
            <h3>编辑草稿</h3>
            <label>
              总结
              <textarea
                aria-label="收尾总结"
                className="br-input"
                rows={5}
                maxLength={6000}
                value={editor.draft.summary}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    draft: {
                      ...editor.draft,
                      summary: e.target.value,
                    },
                  })
                }
              />
            </label>
            <label>
              待决定事项（每行一项）
              <textarea
                className="br-input"
                rows={3}
                value={editor.draft.questions.join("\n")}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    draft: {
                      ...editor.draft,
                      questions: e.target.value.split("\n").filter(Boolean),
                    },
                  })
                }
              />
            </label>
            {editor.draft.tasks.map((t: WrapupTask, i: number) => {
              const locked = actions.some((a) => a.task_id === t.id);
              const change = (
                field: "title" | "description",
                value: string,
              ) => {
                const tasks = [...editor.draft.tasks];
                tasks[i] = {
                  ...t,
                  [field]: value,
                };
                setEditor({
                  ...editor,
                  draft: {
                    ...editor.draft,
                    tasks,
                  },
                });
              };
              return (
                <div className="br-stack" key={t.id}>
                  <label>
                    候选任务标题
                    <input
                      className="br-input"
                      value={t.title}
                      disabled={locked}
                      maxLength={200}
                      onChange={(e) => change("title", e.target.value)}
                    />
                  </label>
                  <label>
                    交付与验收
                    <textarea
                      className="br-input"
                      rows={4}
                      value={t.description}
                      disabled={locked}
                      maxLength={4000}
                      onChange={(e) => change("description", e.target.value)}
                    />
                  </label>
                </div>
              );
            })}
            <div className="br-row">
              <button
                className="br-btn"
                disabled={!!busy}
                onClick={() => setEditor(null)}
              >
                取消编辑
              </button>
              <button
                className="br-btn"
                disabled={!!busy}
                onClick={() => void saveDraft()}
              >
                保存草稿
              </button>
            </div>
          </section>
        ) : null}
      </div>
    </details>
  );
}
