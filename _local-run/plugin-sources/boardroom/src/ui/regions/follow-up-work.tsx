import type { StatusBadgeVariant } from "@paperclipai/plugin-sdk/ui";
import type { WorkLinkView } from "../../api/types.js";
import type { ParticipantView } from "../../api/types.js";
import { TaskExecutionPanel } from "../components/TaskExecutionPanel.js";
import type { PickedIssue } from "../components/IssuePicker.js";
import { type RegionProps } from "./frame.js";
type Mode = "idle" | "create" | "link";
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient, BoardroomApiError } from "../api.js";
import { toError } from "../hooks.js";
import { RegionFrame } from "./frame.js";
import { CreateWorkForm } from "../components/CreateWorkForm.js";
import { LinkWorkForm } from "../components/LinkWorkForm.js";
import { shortId, formatTimestamp } from "../format.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import { useState } from "react";
import {
  StatusBadge,
  useHostContext,
  useHostNavigation,
} from "@paperclipai/plugin-sdk/ui";
var STATUS_BADGES: Record<
  string,
  {
    label: string;
    variant: StatusBadgeVariant;
  }
> = {
  backlog: {
    label: "待规划",
    variant: "pending",
  },
  todo: {
    label: "待执行",
    variant: "pending",
  },
  in_progress: {
    label: "进行中",
    variant: "info",
  },
  in_review: {
    label: "待审核",
    variant: "info",
  },
  blocked: {
    label: "受阻",
    variant: "error",
  },
  done: {
    label: "已完成",
    variant: "ok",
  },
  cancelled: {
    label: "已取消",
    variant: "warning",
  },
};
function statusBadge(status: string): {
  label: string;
  variant: StatusBadgeVariant;
} {
  return (
    STATUS_BADGES[status] ?? {
      label: status.replace(/_/g, " "),
      variant: "pending",
    }
  );
}
function FollowUpWorkRegion(props: RegionProps) {
  if (props.detail.permissions.role === "viewer") return null;
  return <FollowUpWorkPanel {...props} />;
}
var issueLabel = (issue: { identifier: string | null; title: string }) =>
  [issue.identifier, issue.title].filter(Boolean).join(" ");
function defaultParent(workLinks: WorkLinkView[]): PickedIssue | null {
  const link = workLinks.find((l) => l.relation === "linked" && l.issue);
  return link?.issue
    ? {
        id: link.issue.id,
        label: issueLabel(link.issue),
        projectId: link.issue.projectId,
      }
    : null;
}
function FollowUpWorkPanel({ companyId, detail, reloadRoom, refreshKey }: RegionProps) {
  const client = useBoardroomClient(companyId);
  const [mode, setMode] = useState<Mode>("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, Error>>({});
  const { room, workLinks } = detail;
  async function unlink(link: WorkLinkView) {
    if (unlinking) return;
    setUnlinking(link.issueId);
    setRowErrors(({ [link.issueId]: _cleared, ...rest }) => rest);
    try {
      await client.removeWorkLink(room.id, link.issueId);
      reloadRoom();
    } catch (failure) {
      if (failure instanceof BoardroomApiError && failure.status === 404) {
        reloadRoom();
      } else {
        setRowErrors((current) => ({
          ...current,
          [link.issueId]: toError(failure),
        }));
      }
    } finally {
      setUnlinking(null);
    }
  }
  return (
    <RegionFrame region={"follow-up-work"} title={"后续任务"}>
      {notice ? (
        <p role={"status"} className={"br-notice br-notice-warn"}>
          {notice}
        </p>
      ) : null}
      {workLinks.length === 0 ? (
        <p className={"br-muted"}>
          {"暂无后续任务，可从讨论创建任务或关联现有任务。"}
        </p>
      ) : (
        <ul className={"br-work-list"} aria-label={"后续任务"}>
          {workLinks.map((link) => (
            <WorkRow
              link={link}
              busy={unlinking === link.issueId}
              error={rowErrors[link.issueId] ?? null}
              onUnlink={() => void unlink(link)}
              key={link.id}
              companyId={companyId}
              roomId={room.id}
              participants={detail.participants}
              refreshKey={refreshKey}
              onChanged={reloadRoom}
              canControl={detail.permissions.canControl}
            />
          ))}
        </ul>
      )}
      {mode === "idle" ? (
        <div className={"br-row"}>
          <button
            type={"button"}
            className={"br-btn br-btn-primary"}
            onClick={() => {
              setNotice(null);
              setMode("create");
            }}
          >
            {"创建后续任务"}
          </button>
          <button
            type={"button"}
            className={"br-btn"}
            onClick={() => {
              setNotice(null);
              setMode("link");
            }}
          >
            {"关联现有任务"}
          </button>
        </div>
      ) : null}
      {mode === "create" ? (
        <CreateWorkForm
          companyId={companyId}
          roomId={room.id}
          roomProjectId={room.projectId}
          defaultParent={defaultParent(workLinks)}
          onCancel={() => setMode("idle")}
          onCreated={(response) => {
            setMode("idle");
            if (!response.planSaved) {
              const task = response.issue.identifier
                ? `任务 ${response.issue.identifier}`
                : "任务";
              setNotice(
                `${task} 已创建，但计划保存失败${response.planError ? `: ${response.planError}` : ""}。请在任务页面补充计划。`,
              );
            }
            reloadRoom();
          }}
        />
      ) : null}
      {mode === "link" ? (
        <LinkWorkForm
          companyId={companyId}
          roomId={room.id}
          onCancel={() => setMode("idle")}
          onLinked={() => {
            setMode("idle");
            reloadRoom();
          }}
        />
      ) : null}
    </RegionFrame>
  );
}
function WorkRow({
  link,
  busy,
  error,
  onUnlink,
  companyId, roomId, participants, refreshKey, onChanged, canControl,
}: {
  link: WorkLinkView;
  busy: boolean;
  error: Error | null;
  onUnlink: () => void;
  companyId?: string;
  roomId?: string;
  participants?: ParticipantView[];
  refreshKey?: number;
  onChanged?: () => void;
  canControl?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const { userId } = useHostContext();
  const navigation = useHostNavigation();
  const issue = link.issue;
  const label = issue ? issueLabel(issue) : `任务 ${shortId(link.issueId)}`;
  const parent = issue?.parent ?? null;
  const parentLabel = parent ? (parent.identifier ?? parent.title) : null;
  const badge: {
    label: string;
    variant: StatusBadgeVariant;
  } = issue
    ? statusBadge(issue.status)
    : {
        label: "不可用",
        variant: "warning",
      };
  const assignee = issue?.assigneeAgentId
    ? (issue.assigneeAgentName ?? `Agent ${shortId(issue.assigneeAgentId)}`)
    : issue?.assigneeUserId
      ? `管理者 ${shortId(issue.assigneeUserId)}`
      : null;
  const who =
    link.byUserId === userId ? "你" : `管理者 ${shortId(link.byUserId)}`;
  return (
    <li className={"br-work-row"}>
      <div className={"br-row"}>
        <StatusBadge label={badge.label} status={badge.variant} />
        {issue ? (
          <a
            className={"br-work-link"}
            {...navigation.linkProps(`/issues/${issue.identifier ?? issue.id}`)}
          >
            {label}
          </a>
        ) : (
          <span>{label}</span>
        )}
      </div>
      <p className={"br-muted br-small"}>
        {link.relation === "created" ? "创建时间" : "已关联"}
        {" · "}
        {who}
        {" · "}
        {formatTimestamp(link.createdAt)}
        {issue
          ? ` · ${assignee ? `负责人：${assignee}` : "未分配"}`
          : " · 无法读取此任务"}
      </p>
      {parent ? (
        <p className={"br-muted br-small"}>
          {"父任务："}{" "}
          {parentLabel ? (
            <a
              className={"br-work-link"}
              {...navigation.linkProps(
                `/issues/${parent.identifier ?? parent.id}`,
              )}
            >
              {parentLabel}
            </a>
          ) : (
            `任务 ${shortId(parent.id)}`
          )}
        </p>
      ) : null}
      <div className={"br-row"}>
        {issue && canControl && <button className="br-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "收起任务协作" : "任务协作与回执"}</button>}
        <button
          type={"button"}
          className={"br-btn"}
          onClick={onUnlink}
          disabled={busy}
          aria-label={`取消关联 ${label}`}
        >
          {busy ? "正在取消关联…" : "取消关联"}
        </button>
      </div>
      {error ? <ErrorNotice title={"取消关联失败"} error={error} /> : null}
      {expanded && issue && companyId && roomId && onChanged && <TaskExecutionPanel companyId={companyId} roomId={roomId} issueId={issue.id} participants={participants ?? []} refreshKey={refreshKey ?? 0} onChanged={onChanged} />}
    </li>
  );
}
export {
  STATUS_BADGES,
  statusBadge,
  FollowUpWorkRegion,
  issueLabel,
  defaultParent,
  FollowUpWorkPanel,
  WorkRow,
};
