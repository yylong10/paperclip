import type { RoomDetail } from "../../api/types.js";
import type { RegionProps } from "../regions/frame.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient, useBoardroomApi, getProjectName } from "../api.js";
import {
  useRoomChanged,
  useStreamFallbackPoll,
  useAsyncResource,
} from "../hooks.js";
import { boardroomPaths } from "../route.js";
import { ErrorNotice, LiveUpdatesNotice } from "./ErrorNotice.js";
import { formatTimestamp, shortId } from "../format.js";
import { RoundProgressRegion } from "../regions/round-progress.js";
import {
  DiscussionToolsRegion,
  WorkflowTranscriptRegion,
} from "../regions/workflow-panel.tsx";
import { ComposerRegion } from "../regions/composer.js";
import { ParticipantsRegion } from "../regions/participants.js";
import { RoomSettingsRegion } from "../regions/room-settings.js";
import { CostStripRegion } from "../regions/cost-strip.js";
import { FollowUpWorkRegion } from "../regions/follow-up-work.js";
import { DecisionRecordRegion } from "../regions/decision-record.js";
import { useEffect, useState } from "react";
import {
  MarkdownBlock,
  Spinner,
  StatusBadge,
  useHostContext,
  useHostNavigation,
} from "@paperclipai/plugin-sdk/ui";
import { Fragment } from "react/jsx-runtime";
function RoomDetailPage({
  companyId,
  roomId,
}: {
  companyId: string;
  roomId: string;
}) {
  const client = useBoardroomClient(companyId);
  const navigation = useHostNavigation();
  const live = useRoomChanged(companyId, roomId);
  const [roundActive, setRoundActive] = useState(false);
  const [waitingForRun, setWaitingForRun] = useState(false);
  const poll = useStreamFallbackPoll(
    live.streamError !== null,
    roundActive || waitingForRun,
  );
  const refreshKey = live.tick + poll.tick;
  const room = useAsyncResource(
    () => client.getRoom(roomId),
    [client, roomId],
    refreshKey,
  );
  const hasActiveRound = room.data?.activeRound != null;
  useEffect(() => setRoundActive(hasActiveRound), [hasActiveRound]);
  const back = (
    <a {...navigation.linkProps(boardroomPaths.list())} className={"br-link"}>
      {"← 全部讨论室"}
    </a>
  );
  if (room.loading) {
    return (
      <div className={"br-stack"}>
        {back}
        <p className={"br-row"} aria-live={"polite"}>
          <Spinner size={"sm"} label={"正在加载讨论室"} />
          <span className={"br-muted"}>{"正在加载讨论室…"}</span>
        </p>
      </div>
    );
  }
  if (!room.data) {
    return (
      <div className={"br-stack"}>
        {back}
        <ErrorNotice
          title={"讨论室加载失败"}
          error={room.error ?? new Error("未能加载讨论室。")}
          onRetry={room.reload}
        />
      </div>
    );
  }
  const regionProps: RegionProps = {
    companyId,
    detail: room.data,
    refreshKey,
    reloadRoom: room.reload,
    onWaitingForRun: setWaitingForRun,
  };
  return (
    <div className={"br-stack br-room-thread"}>
      {back}
      {room.error ? (
        <ErrorNotice
          title={"讨论室刷新失败"}
          error={room.error}
          onRetry={room.reload}
        />
      ) : null}
      <LiveUpdatesNotice
        error={live.streamError}
        intervalMs={poll.intervalMs}
      />
      <RoomHeader companyId={companyId} detail={room.data} />
      {room.data.room.status === "closed" ? (
        <p
          className={"br-notice br-notice-warn"}
          role={"status"}
          data-testid={"closed-banner"}
        >
          {"讨论室已关闭"}
          {room.data.room.closedAt
            ? ` (${formatTimestamp(room.data.room.closedAt)})`
            : ""}
          {"。历史记录仅可阅读，仍可关联后续任务。"}
        </p>
      ) : null}
      <div className={"br-layout br-messenger"}>
        <div className={"br-stack"}>
          <RoundProgressRegion {...regionProps} />
          <DiscussionToolsRegion {...regionProps} />
          <WorkflowTranscriptRegion {...regionProps} />
          <ComposerRegion {...regionProps} />
        </div>
        <details className={"br-stack br-conversation-details"}>
          <summary>{"任务与讨论详情"}</summary>
          <FollowUpWorkRegion {...regionProps} />
          <ParticipantsRegion {...regionProps} />
          <RoomSettingsRegion {...regionProps} />
          <CostStripRegion {...regionProps} />
          <DecisionRecordRegion {...regionProps} />
        </details>
      </div>
    </div>
  );
}
function RoomHeader({
  companyId,
  detail,
}: {
  companyId: string;
  detail: RoomDetail;
}) {
  const { room } = detail;
  const { userId } = useHostContext();
  return (
    <header className={"br-stack"}>
      <div className={"br-row"}>
        <h1 className={"br-title"}>{room.title}</h1>
        <StatusBadge
          label={room.status === "open" ? "开放中" : "已关闭"}
          status={room.status === "open" ? "ok" : "pending"}
        />
      </div>
      <details className={"br-stack br-topic-details"}>
        <summary>{"讨论主题与基本信息"}</summary>
        <MarkdownBlock content={room.topic} />
        <dl className={"br-meta"}>
          <dt>{"主持人"}</dt>
          <dd>
            {room.ownerUserId === userId
              ? "你"
              : `管理者 ${shortId(room.ownerUserId)}`}
          </dd>
          <dt>{"项目"}</dt>
          <dd>
            {room.projectId ? (
              <ProjectName companyId={companyId} projectId={room.projectId} />
            ) : (
              <span className={"br-muted"}>{"无"}</span>
            )}
          </dd>
          <dt>{"发言次数上限"}</dt>
          <dd>{room.maxTotalTurns}</dd>
          <dt>{"创建时间"}</dt>
          <dd>
            <time dateTime={room.createdAt}>
              {formatTimestamp(room.createdAt)}
            </time>
          </dd>
          {room.closedAt ? (
            <Fragment>
              <dt>{"已关闭"}</dt>
              <dd>
                <time dateTime={room.closedAt}>
                  {formatTimestamp(room.closedAt)}
                </time>
              </dd>
            </Fragment>
          ) : null}
        </dl>
      </details>
    </header>
  );
}
function ProjectName({
  companyId,
  projectId,
}: {
  companyId: string;
  projectId: string;
}) {
  const api = useBoardroomApi();
  const project = useAsyncResource(
    () => getProjectName(api, projectId),
    [api, companyId, projectId],
  );
  if (project.loading) return <span className={"br-muted"}>{"正在加载…"}</span>;
  if (project.error || !project.data) {
    return (
      <span>
        {"项目 "}
        {shortId(projectId)}{" "}
        <span className={"br-muted br-small"}>
          {"（名称不可用："}
          {project.error?.message ?? "未找到"}
          {")"}
        </span>
      </span>
    );
  }
  return <span>{project.data.name}</span>;
}
export { RoomDetailPage, RoomHeader, ProjectName };
