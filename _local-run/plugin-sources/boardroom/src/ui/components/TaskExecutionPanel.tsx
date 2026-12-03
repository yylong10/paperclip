import { useEffect, useRef, useState } from "react";
import { useHostContext, useHostNavigation } from "@paperclipai/plugin-sdk/ui";
import type { ParticipantView } from "../../api/types.js";
import { useBoardroomApi } from "../api.js";
import { approveAndStart, type NativeTask, type WorkApproval } from "../task-execution.js";
import { IssuePicker, type PickedIssue } from "./IssuePicker.js";
import { ErrorNotice } from "./ErrorNotice.js";
import { toError } from "../hooks.js";

interface PauseState { activePauseHold: { holdId: string; rootIssueId: string; reason: string | null } | null }
interface Preview { totals: { affectedIssues: number; activeRuns: number; queuedRuns: number }; warnings: { message: string }[] }
interface Comment { id: string; body: string; createdAt: string }
export function TaskExecutionPanel({ companyId, roomId, issueId, participants, refreshKey, onChanged }: {
  companyId: string; roomId: string; issueId: string; participants: ParticipantView[]; refreshKey: number; onChanged: () => void;
}) {
  const api = useBoardroomApi();
  const { userId } = useHostContext();
  const navigation = useHostNavigation();
  const [task, setTask] = useState<NativeTask | null>(null);
  const [pause, setPause] = useState<PauseState | null>(null);
  const [subtree, setSubtree] = useState<{nodes: {issue: {id: string; identifier?: string; title: string; status: string}; depth: number; diagnosis?: string | null}[]; truncated?: boolean} | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [resumeConfirm, setResumeConfirm] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [blockers, setBlockers] = useState<PickedIssue[]>([]);
  const [approval, setApproval] = useState<WorkApproval>({ assigneeAgentId: "", reviewerAgentId: "", scope: "", deliverable: "", acceptance: "", paths: "", blockedByIssueIds: [] });
  const requestId = useRef(crypto.randomUUID());
  const inFlight = useRef(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      api.getHost<NativeTask>(`/issues/${issueId}`),
      api.getHost<PauseState>(`/issues/${issueId}/tree-control/state`),
      api.getHost<Comment[]>(`/issues/${issueId}/comments`),
      api.getHost<NonNullable<typeof subtree>>(`/issues/${issueId}/diagnostics/subtree`),
    ]).then(([value, hold, receipts, tree]) => {
      if (!active) return;
      if (value.companyId !== companyId) throw Error("任务不属于当前组织。");
      setSubtree(tree); setTask(value); setPause(hold); setComments([...receipts].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3));
      setApproval((current) => ({ ...current, assigneeAgentId: current.assigneeAgentId || value.assigneeAgentId || "" }));
    }).catch((failure: unknown) => { if (active) setError(toError(failure)); });
    return () => { active = false; };
  }, [api, companyId, issueId, revision, refreshKey]);
  async function act(operation: () => Promise<unknown>, keepPreview = false) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try { await operation(); if (!keepPreview) { setEditing(false); setPreview(null); setResumeConfirm(false); } onChanged(); }
    catch (failure) { setError(toError(failure)); }
    finally { inFlight.current = false; setBusy(false); setRevision((value) => value + 1); }
  }
  function field(key: "scope" | "deliverable" | "acceptance" | "paths", label: string) {
    return <label className="br-field">{label}<textarea className="br-input" value={approval[key]} onChange={(event) => setApproval({ ...approval, [key]: event.target.value })} required maxLength={5000} /></label>;
  }
  return <div className="br-stack br-task-execution">
    {error && <ErrorNotice title="任务操作未完成" error={error} />}
    {!task ? <p className="br-muted">正在读取原生任务…</p> : <>
      {pause?.activePauseHold && <p role="status">工作已暂停{pause.activePauseHold.reason ? `：${pause.activePauseHold.reason}` : ""}</p>}
      {task.executionState?.currentStageType && <p>当前环节：{task.executionState.currentStageType === "review" ? "专业审查" : "交付批准"}</p>}
      <div className="br-row">
        {task.status === "backlog" && !pause?.activePauseHold && !task.executionPolicy && <button className="br-btn" disabled={busy} onClick={() => setEditing(!editing)}>配置并确认执行</button>}
        {task.status === "backlog" && !pause?.activePauseHold && task.executionPolicy && task.assigneeAgentId && <button className="br-btn" disabled={busy} onClick={() => void act(() => api.patchHost(`/issues/${issueId}`, { status: "todo", expectedStatusVersion: task.statusVersion }))}>确认按现有配置启动</button>}
        {!["done", "cancelled"].includes(task.status) && !pause?.activePauseHold && <button className="br-btn" disabled={busy} onClick={() => void act(async () => {
          const result = await api.postHost<Preview>(`/issues/${issueId}/tree-control/preview`, { mode: "pause" });
          setPreview(result);
        }, true)}>暂停关联工作…</button>}
        {pause?.activePauseHold && <button className="br-btn" disabled={busy} onClick={() => setResumeConfirm(true)}>恢复关联工作…</button>}
        <a className="br-btn" {...navigation.linkProps(`/issues/${issueId}`)}>审查与完整任务</a>
        <button className="br-btn" disabled={busy} onClick={() => setRevision((value) => value + 1)}>刷新回执</button>
      </div>
      {resumeConfirm && pause?.activePauseHold && <div className="br-notice"><p>将解除这次暂停，并由 Paperclip 唤醒可继续执行的任务。{pause.activePauseHold.rootIssueId !== issueId ? "本任务继承了上级任务的暂停；恢复会同时影响该上级任务及其子任务。" : "范围包括本任务及其子任务。"}</p>
        <a {...navigation.linkProps(`/issues/${pause.activePauseHold.rootIssueId}`)}>查看暂停所属任务</a>
        <button className="br-btn" disabled={busy} onClick={() => void act(async () => {
          const hold = pause.activePauseHold!;
          await api.postHost(`/issues/${hold.rootIssueId}/tree-holds/${hold.holdId}/release`, { reason: "用户从讨论组确认恢复关联工作", metadata: { wakeAgents: true } });
        })}>确认恢复任务树</button><button className="br-btn" onClick={() => setResumeConfirm(false)}>返回</button>
      </div>}
      {preview && <div className="br-notice"><p>将暂停 {preview.totals.affectedIssues} 个任务，涉及 {preview.totals.activeRuns} 个运行和 {preview.totals.queuedRuns} 个排队执行。讨论发言不受影响。</p>
        {preview.warnings.map((warning, i) => <p key={i}>{warning.message}</p>)}
        <button className="br-btn" disabled={busy} onClick={() => void act(() => api.postHost(`/issues/${issueId}/tree-holds`, { mode: "pause", reason: "用户从讨论组暂停关联工作", releasePolicy: { strategy: "manual" } }))}>确认暂停任务树</button>
        <button className="br-btn" onClick={() => setPreview(null)}>返回</button>
      </div>}
      {editing && <form className="br-stack" onSubmit={(event) => { event.preventDefault(); void act(async () => {
        await approveAndStart(task, { ...approval, blockedByIssueIds: blockers.map((entry) => entry.id) }, userId ?? "", roomId, requestId.current,
          (body) => api.patchHost<NativeTask>(`/issues/${issueId}`, body));
      }); }}>
        <label className="br-field">执行人<select className="br-input" required value={approval.assigneeAgentId} onChange={(event) => setApproval({ ...approval, assigneeAgentId: event.target.value })}><option value="">选择岗位</option>{participants.map((p) => <option value={p.agentId} key={p.agentId}>{p.name ?? p.title}</option>)}</select></label>
        <label className="br-field">专业审查<select className="br-input" value={approval.reviewerAgentId} onChange={(event) => setApproval({ ...approval, reviewerAgentId: event.target.value })}><option value="">由我验收</option>{participants.filter((p) => p.agentId !== approval.assigneeAgentId).map((p) => <option value={p.agentId} key={p.agentId}>{p.name ?? p.title}</option>)}</select></label>
        {field("scope", "工作范围")}{field("deliverable", "交付物")}{field("acceptance", "验收要求")}<label className="br-row"><input type="checkbox" checked={approval.readOnly === true} onChange={(event) => setApproval({ ...approval, readOnly: event.target.checked })} />只读任务（不修改文件）</label>{!approval.readOnly && field("paths", "允许修改的文件或目录（每行一项）")}
        <p className="br-muted">最终交付由你批准；现有岗位、沙箱、工具权限与预算限制继续生效。</p>
        {blockers.map((entry) => <div className="br-row" key={entry.id}>{entry.label}<button type="button" className="br-btn" onClick={() => setBlockers(blockers.filter((b) => b.id !== entry.id))}>移除依赖</button></div>)}
        <IssuePicker companyId={companyId} value={null} searchLabel="添加前置任务" onChange={(entry) => { if (entry && entry.id !== issueId && !blockers.some((b) => b.id === entry.id)) setBlockers([...blockers, entry]); }} />
        <button className="br-btn br-btn-primary" disabled={busy} type="submit">{busy ? "正在提交…" : "批准范围并交给执行人"}</button>
        <button className="br-btn" type="button" onClick={() => setEditing(false)}>取消</button>
      </form>}
      {subtree && subtree.nodes.some(node => node.issue.id !== issueId) && <details open><summary>子任务进展</summary>{subtree.nodes.filter(node => node.issue.id !== issueId).map(node => <p key={node.issue.id}><a {...navigation.linkProps(`/issues/${node.issue.id}`)}>{node.issue.identifier ?? node.issue.title}</a>{" · "}{({backlog:"待规划",todo:"待执行",in_progress:"进行中",in_review:"待审核",blocked:"受阻",done:"已完成",cancelled:"已取消"} as Record<string,string>)[node.issue.status] ?? node.issue.status}</p>)}{subtree.truncated && <p>任务树较大，请打开完整任务查看。</p>}</details>}
      {comments.length > 0 && <details><summary>最近任务回执（{comments.length}）</summary>{comments.map((comment) => <article key={comment.id} className="br-task-receipt"><time>{new Date(comment.createdAt).toLocaleString("zh-CN")}</time><p style={{ whiteSpace: "pre-wrap" }}>{comment.body}</p></article>)}</details>}
    </>}
  </div>;
}
