import { uiText as __uiText } from "@/i18n/ui-text";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { HeartbeatRun, RoutineRunSummary } from "@paperclipai/shared";
import { Activity, CircleDotDashed } from "lucide-react";
import { agentsApi } from "@/api/agents";
import { heartbeatsApi } from "@/api/heartbeats";
import { routinesApi } from "@/api/routines";
import { EmptyState } from "@/components/EmptyState";
import { QueryErrorState, useQueryView, type QueryViewState } from "@/components/QueryView";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { queryKeys } from "@/lib/queryKeys";
import { Link, useSearchParams } from "@/lib/router";
import { relativeTime } from "@/lib/utils";

const ALL = "__all";
const RUN_LIMIT = 200;

function runErrorLabel(run: HeartbeatRun) {
  if (run.status === "timed_out") return "执行超时；打开详情查看超时设置与原始诊断。";
  if (run.status === "cancelled") return "执行已取消；打开详情查看原因。";
  const labels: Record<string, string> = {
    adapter_execution_failed: "执行入口失败", authentication_required: "需要重新登录",
    execution_reconciliation_required: "需要核对上次运行结果", quota_exhausted: "服务商额度已用尽",
    rate_limited: "服务商请求频率受限",
  };
  return run.errorCode && labels[run.errorCode] ? `${labels[run.errorCode]}；打开详情查看原始诊断。` : null;
}

function runSummary(run: HeartbeatRun) {
  const result = run.resultJson as { summary?: unknown; result?: unknown } | null;
  const value = result?.summary ?? result?.result ?? run.error;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function runDuration(run: HeartbeatRun) {
  const start = run.startedAt ? new Date(run.startedAt).getTime() : null;
  const end = run.finishedAt ? new Date(run.finishedAt).getTime() : null;
  if (start == null || end == null || !Number.isFinite(start) || !Number.isFinite(end)) return null;
  const seconds = Math.max(0, Math.round((end - start) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

function readableSource(source: string) {
  return ({ on_demand: "手动触发", assignment: "任务分配", automation: "自动触发", timer: "定时触发" } as Record<string, string>)[source] ?? source.replaceAll("_", " ");
}

function routineRunTitle(run: RoutineRunSummary) {
  return run.linkedIssue?.title ?? run.trigger?.label ?? "Routine run";
}

function RoutineScopedRuns({
  runs,
  view,
}: {
  runs: RoutineRunSummary[];
  view: QueryViewState<RoutineRunSummary[]>;
}) {
  // A loaded list stays on screen through a failed refetch; an outage before
  // the first load reads as loading, and only a real failure shows copy.
  if (view.kind === "loading" || view.kind === "reconnecting") {
    return (
      <div className="border-y border-border py-14 text-center text-sm text-muted-foreground">
        Loading routine runs…
      </div>
    );
  }

  if (view.kind === "error") {
    return (
      <QueryErrorState
        error={view.error}
        action="load routine runs"
        onRetry={view.retry}
        retrying={view.isFetching}
      />
    );
  }

  if (runs.length === 0) {
    return <EmptyState icon={Activity} message={__uiText("No routine runs yet.")} />;
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Routine runs</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Executions created by this routine, newest first.
        </p>
      </div>
      <ul className="divide-y divide-border border-y border-border" aria-label="Routine runs">
        {runs.map((run) => {
          const content = (
            <>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{routineRunTitle(run)}</span>
                  <StatusBadge status={run.status} />
                </div>
                <p className="mt-1 truncate text-sm text-muted-foreground">
                  {run.trigger?.label ?? readableSource(run.source)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground sm:justify-end">
                <span className="capitalize">{readableSource(run.source)}</span>
                <time dateTime={new Date(run.triggeredAt).toISOString()}>
                  {relativeTime(run.triggeredAt)}
                </time>
              </div>
            </>
          );
          const rowClassName = "flex flex-col gap-2 px-1 py-3 text-inherit no-underline transition-colors hover:bg-muted/50 sm:flex-row sm:items-start sm:justify-between sm:px-3";
          return (
            <li key={run.id}>
              {run.linkedIssue ? (
                <Link to={`/issues/${run.linkedIssue.identifier ?? run.linkedIssue.id}`} className={rowClassName}>
                  {content}
                </Link>
              ) : (
                <div className={rowClassName}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">Showing the {RUN_LIMIT} most recent routine runs.</p>
    </div>
  );
}

export function AuditRuns({
  companyId,
  routineId,
  lockedAgentId,
  hideHeader = false,
}: {
  companyId: string;
  routineId?: string;
  /** Pin the list to one agent and hide the agent filter (the agent page's Runs). */
  lockedAgentId?: string;
  hideHeader?: boolean;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const agentId = lockedAgentId ?? searchParams.get("agentId") ?? ALL;
  const status = searchParams.get("runStatus") ?? ALL;
  const agents = useQuery({
    queryKey: queryKeys.agents.list(companyId),
    queryFn: () => agentsApi.list(companyId),
    enabled: !routineId,
  });
  const runs = useQuery({
    queryKey: queryKeys.audit.runs(companyId, agentId === ALL ? null : agentId),
    queryFn: () =>
      heartbeatsApi.list(companyId, agentId === ALL ? undefined : agentId, RUN_LIMIT, {
        summary: true,
      }),
    refetchInterval: 15_000,
    enabled: !routineId,
  });
  const routineRuns = useQuery({
    queryKey: [...queryKeys.routines.runs(routineId ?? ""), "audit"],
    queryFn: () => routinesApi.listRuns(routineId!, RUN_LIMIT),
    enabled: Boolean(routineId),
    refetchInterval: 15_000,
  });
  const runsView = useQueryView(runs);
  const routineRunsView = useQueryView(routineRuns);
  const agentById = useMemo(
    () => new Map((agents.data ?? []).map((agent) => [agent.id, agent])),
    [agents.data],
  );
  const statuses = useMemo(
    () => Array.from(new Set((runs.data ?? []).map((run) => run.status))).sort(),
    [runs.data],
  );
  const visibleRuns = useMemo(
    () => (runs.data ?? []).filter((run) => status === ALL || run.status === status),
    [runs.data, status],
  );

  const updateFilter = (key: "agentId" | "runStatus", value: string) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === ALL) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };

  const clearFilters = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("agentId");
        next.delete("runStatus");
        return next;
      },
      { replace: true },
    );
  };

  if (routineId) {
    return (
      <RoutineScopedRuns
        runs={routineRuns.data ?? []}
        view={routineRunsView}
      />
    );
  }

  return (
    <div className="space-y-4">
      {hideHeader ? null : (
        <div>
          <h2 className="text-lg font-semibold text-foreground">{__uiText("Runs")}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            最近执行结果与任务上下文；点击记录查看原始输出。
          </p>
        </div>
      )}

      <div data-canonical-toolbar="audit-runs" role="toolbar" aria-label="Audit filters" className="flex flex-wrap items-end gap-3 border-y border-border py-3">
        {lockedAgentId ? null : <label className="grid gap-1 text-(length:--text-micro) font-medium text-muted-foreground">
          <span>{__uiText("Agent")}</span>
          <Select value={agentId} onValueChange={(value) => updateFilter("agentId", value)}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder={__uiText("All agents")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{__uiText("All agents")}</SelectItem>
              {(agents.data ?? []).map((agent) => (
                <SelectItem key={agent.id} value={agent.id}>
                  {agent.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>}
        <label className="grid gap-1 text-(length:--text-micro) font-medium text-muted-foreground">
          <span>{__uiText("Status")}</span>
          <Select value={status} onValueChange={(value) => updateFilter("runStatus", value)}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder={__uiText("All statuses")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{__uiText("All statuses")}</SelectItem>
              {statuses.map((value) => (
                <SelectItem key={value} value={value}>
                  {readableSource(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        {(!lockedAgentId && agentId !== ALL) || status !== ALL ? (
          <Button variant="ghost" size="sm" onClick={clearFilters}>{__uiText("Clear filters")}{" "}</Button>
        ) : null}
      </div>

      {runsView.kind === "loading" || runsView.kind === "reconnecting" ? (
        <div className="border-y border-border py-14 text-center text-sm text-muted-foreground">{__uiText("Loading runs…")}{" "}</div>
      ) : runsView.kind === "error" ? (
        <QueryErrorState
          error={runsView.error}
          action="load runs"
          onRetry={runsView.retry}
          retrying={runsView.isFetching}
        />
      ) : visibleRuns.length === 0 ? (
        <EmptyState
          icon={agentId !== ALL || status !== ALL ? CircleDotDashed : Activity}
          message={agentId !== ALL || status !== ALL ? __uiText("No runs match these filters.") : __uiText("No runs yet.")}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full table-fixed text-left text-sm">
            <colgroup><col className="w-1/5" /><col className="w-2/5" /><col className="w-1/5" /><col className="w-1/5" /></colgroup>
            <thead className="bg-muted/40 text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Agent / 状态</th><th className="px-3 py-2 font-medium">任务与执行内容</th><th className="px-3 py-2 font-medium">触发方式 / 耗时</th><th className="px-3 py-2 font-medium">开始时间</th></tr></thead>
            <tbody className="divide-y divide-border">{visibleRuns.map(run => {
              const agent = agentById.get(run.agentId);
              const context = run.contextSnapshot as Record<string, unknown> | null;
              const title = typeof context?.issueTitle === "string" ? context.issueTitle : typeof context?.taskTitle === "string" ? context.taskTitle : null;
              const summary = runErrorLabel(run) ?? runSummary(run);
              return <tr key={run.id} className="hover:bg-muted/30">
                <td className="px-3 py-3 align-top"><div className="break-words font-medium">{agent?.name ?? "已移除的 Agent"}</div><StatusBadge status={run.status} /></td>
                <td className="px-3 py-3 align-top"><Link to={`/agents/${run.agentId}/runs/${run.id}`} className="block break-words text-primary hover:underline">{title ?? `执行记录 ${run.id.slice(0,8)}`}</Link>{summary ? <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground" title={summary}>{summary}</p> : <p className="mt-1 text-xs text-muted-foreground">打开查看任务上下文和输出</p>}</td>
                <td className="px-3 py-3 align-top text-xs text-muted-foreground"><div>{readableSource(run.invocationSource)}</div><div className="mt-1 font-mono">{runDuration(run) ?? "—"}</div></td>
                <td className="px-3 py-3 align-top text-xs text-muted-foreground"><time title={new Date(run.createdAt).toLocaleString()} dateTime={new Date(run.createdAt).toISOString()}>{relativeTime(run.createdAt)}</time></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">仅显示最近 {RUN_LIMIT} 次执行；状态筛选仅作用于此范围，包含已归档任务的历史运行。</p>
    </div>
  );
}
