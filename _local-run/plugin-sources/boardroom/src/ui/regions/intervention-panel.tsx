import { parseSteeringRequest, type SteeringRequest } from "../drafts.js";
import { useHostContext } from "@paperclipai/plugin-sdk/ui";
import type { RoundView, TurnView } from "../../api/types.js";

import { toError } from "../hooks.js";
import type { DiscussionRegionProps, RoundListResponse } from "../contracts.js";
import { useBoardroomApi } from "../api.js";
import { useAsyncResource } from "../hooks.js";
import * as ControlReact from "react";
export function DiscussionControlRegion({
  companyId,
  detail,
  refreshKey,
}: DiscussionRegionProps) {
  const api = useBoardroomApi(),
    roomId = detail.room.id;
  const rounds = useAsyncResource(
    () =>
      api.get<RoundListResponse>(`/rooms/${roomId}/rounds`, {
        companyId,
      }),
    [api, roomId],
    refreshKey,
  );
  const items = rounds.data?.rounds ?? [],
    active = items.find((r) => ["running", "paused"].includes(r.status));
  const [body, setBody] = ControlReact.useState(""),
    [mode, setMode] = ControlReact.useState<"pending" | "restart">("pending"),
    [busy, setBusy] = ControlReact.useState(""),
    [error, setError] = ControlReact.useState(""),
    [notice, setNotice] = ControlReact.useState("");
  const { userId } = useHostContext();
  const scope = companyId + ":" + userId + ":" + roomId;
  const request = ControlReact.useRef<SteeringRequest | null>(null);
  const steeringRound =
    active ??
    (mode === "restart" && request.current?.roundId
      ? items.find((r) => r.id === request.current?.roundId)
      : null);
  const failures = items
    .flatMap((r) =>
      r.turns
        .filter(
          (t) =>
            t.status === "finished" &&
            ["failed", "silent", "skipped"].includes(t.outcome ?? ""),
        )
        .map((t) => ({
          ...t,
          round: r,
          retried: items.some((n) => n.retryOfTurnId === t.id),
        })),
    )
    .slice(0, 12);
  const corrected = items.filter((r) => r.corrections?.length).slice(0, 5);
  ControlReact.useEffect(() => {
    const draft = localStorage.getItem("boardroom-steer:" + scope) ?? "";
    setBody(draft);
    request.current = null;
    setMode("pending");
    try {
      const saved = parseSteeringRequest(
        JSON.parse(
          localStorage.getItem("boardroom-steer-request:" + scope) ?? "null",
        ),
      );
      if (saved && saved.body === draft) {
        request.current = saved;
        setMode(saved.mode);
      }
    } catch {}
    setError("");
    setNotice("");
  }, [roomId, companyId, userId]);
  function change(value: string) {
    setBody(value);
    localStorage.setItem("boardroom-steer:" + scope, value);
    request.current = null;
    localStorage.removeItem("boardroom-steer-request:" + scope);
  }
  async function steer() {
    if (!steeringRound || !body.trim()) return;
    const signature = steeringRound.id + mode + body;
    if (request.current?.signature !== signature)
      request.current = {
        signature,
        key: crypto.randomUUID(),
        roundId: steeringRound.id,
        mode,
        body,
      };
    localStorage.setItem(
      "boardroom-steer-request:" + scope,
      JSON.stringify(request.current),
    );
    setBusy("steer");
    setError("");
    setNotice("");
    try {
      await api.post(
        `/rooms/${roomId}/rounds/${request.current.roundId}/steer`,
        {
          companyId,
          body,
          mode,
          idempotencyKey: request.current.key,
        },
      );
      change("");
      request.current = null;
      setNotice(
        mode === "pending"
          ? "纠偏已保存；下方显示哪些成员已纳入请求。"
          : "原轮次已停止，已按新要求重新发起讨论。",
      );
      rounds.reload();
    } catch (e) {
      setError(toError(e).message || "纠偏未完成，请重试。");
      rounds.reload();
    } finally {
      setBusy("");
    }
  }
  async function retry(
    t: TurnView & {
      round: RoundView;
    },
  ) {
    setBusy(t.id);
    setError("");
    setNotice("");
    try {
      await api.post(
        `/rooms/${roomId}/rounds/${t.round.id}/turns/${t.id}/retry`,
        {
          companyId,
        },
      );
      setNotice("已仅为该成员发起重试；原记录与其他成员回复保留。");
      rounds.reload();
    } catch (e) {
      setError(toError(e).message || "重试未完成，请稍后再试。");
    } finally {
      setBusy("");
    }
  }
  const canControl =
    detail.permissions.canControl && detail.room.status === "open";
  return (
    <details className="br-context-panel br-controls-panel">
      <summary>
        讨论控制{" "}
        <span className="br-muted br-small">
          {active ? "第 " + active.seq + " 轮进行中" : "暂无进行中的轮次"}
          {failures.length ? " · " + failures.length + " 条未完成记录" : ""}
        </span>
      </summary>
      <div className="br-context-body br-stack">
        {error ? (
          <p role="alert" className="br-error-text">
            {error}
          </p>
        ) : null}
        {notice ? <p role="status">{notice}</p> : null}
        {rounds.error ? (
          <p role="alert">
            轮次加载失败。
            <button className="br-btn" onClick={rounds.reload}>
              重试加载
            </button>
          </p>
        ) : null}
        {canControl && steeringRound ? (
          <section className="br-stack">
            <label>
              补充或纠正本轮要求
              <textarea
                aria-label="纠偏要求"
                className="br-input"
                rows={3}
                maxLength={4000}
                value={body}
                disabled={!!busy}
                onChange={(e) => change(e.target.value)}
              />
            </label>
            <label>
              生效方式
              <select
                aria-label="纠偏生效方式"
                className="br-input"
                value={mode}
                disabled={!!busy}
                onChange={(e) => {
                  setMode(e.target.value === "restart" ? "restart" : "pending");
                  request.current = null;
                  localStorage.removeItem("boardroom-steer-request:" + scope);
                }}
              >
                <option value="pending">追加给尚未开始的成员</option>
                <option value="restart">停止本轮，按新要求重新讨论</option>
              </select>
            </label>
            <p className="br-muted br-small">
              追加不会改变正在执行成员的输入；重新讨论会停止原执行并再次调用原首批成员，产生新的用量。
            </p>
            <button
              className="br-btn"
              disabled={!!busy || !body.trim()}
              onClick={() => void steer()}
            >
              {busy === "steer" ? "正在处理…" : "提交纠偏"}
            </button>
          </section>
        ) : null}
        {corrected.map((r) => (
          <section key={r.id}>
            <h3>第 {r.seq} 轮追加要求</h3>
            {r.corrections.map((c) => (
              <article className="br-context-entry" key={c.id}>
                <p className="br-memory-summary">{c.body}</p>
                <ul className="br-small">
                  {r.turns.map((t) => (
                    <li key={t.id}>
                      {t.agentName ?? "成员"}：
                      {t.correctionIds?.includes(c.id)
                        ? "已纳入本次请求"
                        : t.status === "queued"
                          ? "等待开始时纳入"
                          : "本次请求未纳入"}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </section>
        ))}
        <h3>单成员重试</h3>
        <p className="br-muted br-small">
          仅重试失败、未回复或未执行的成员，可能再次消耗额度；先结束当前轮次及原执行。
        </p>
        {!failures.length ? (
          <p className="br-muted">暂无需要重试的成员。</p>
        ) : null}
        {failures.map((t) => (
          <article className="br-context-entry" key={t.id}>
            <div className="br-row">
              <strong>{t.agentName ?? "成员"}</strong>
              <span className="br-small br-muted">
                第 {t.round.seq} 轮 ·{" "}
                {t.outcome === "failed"
                  ? "执行失败"
                  : t.outcome === "silent"
                    ? "未回复"
                    : "未执行"}
              </span>
            </div>
            {t.hostMessage ? (
              <p className="br-small br-muted">
                {t.hostMessage === "Boardroom: Round stopped"
                  ? "讨论室：本轮已停止"
                  : t.hostMessage}
              </p>
            ) : null}
            {canControl ? (
              <button
                className="br-btn"
                disabled={!!busy || !!active || t.retried}
                onClick={() => void retry(t)}
              >
                {t.retried
                  ? "已发起重试"
                  : busy === t.id
                    ? "正在提交…"
                    : "仅重试此成员"}
              </button>
            ) : null}
          </article>
        ))}
      </div>
    </details>
  );
}
