import type { RoomSummary } from "../../api/types.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient } from "../api.js";
import {
  useRoomChanged,
  useStreamFallbackPoll,
  useAsyncResource,
} from "../hooks.js";
import { boardroomPaths } from "../route.js";
import { LiveUpdatesNotice, ErrorNotice } from "./ErrorNotice.js";
import { formatTimestamp } from "../format.js";
import {
  Spinner,
  StatusBadge,
  useHostNavigation,
} from "@paperclipai/plugin-sdk/ui";
function RoomListPage({ companyId }: { companyId: string }) {
  const client = useBoardroomClient(companyId);
  const navigation = useHostNavigation();
  const live = useRoomChanged(companyId, null);
  const poll = useStreamFallbackPoll(live.streamError !== null, false);
  const rooms = useAsyncResource(
    () => client.listRooms(),
    [client],
    live.tick + poll.tick,
  );
  const canCreate = rooms.data?.permissions.canPost === true;
  const newRoomLink = (
    <a
      {...navigation.linkProps(boardroomPaths.create())}
      className={"br-btn br-btn-primary"}
    >
      {"新建讨论室"}
    </a>
  );
  return (
    <div className={"br-stack"}>
      <div className={"br-header"}>
        <h1 id={"boardroom-title"} className={"br-title"}>
          {"讨论室"}
        </h1>
        {canCreate && rooms.data && rooms.data.rooms.length > 0
          ? newRoomLink
          : null}
      </div>
      <LiveUpdatesNotice
        error={live.streamError}
        intervalMs={poll.intervalMs}
      />
      {rooms.error ? (
        <ErrorNotice
          title={"讨论室列表加载失败"}
          error={rooms.error}
          onRetry={rooms.reload}
        />
      ) : null}
      {rooms.loading ? (
        <p className={"br-row"} aria-live={"polite"}>
          <Spinner size={"sm"} label={"正在加载讨论室列表"} />
          <span className={"br-muted"}>{"正在加载讨论室列表…"}</span>
        </p>
      ) : null}
      {rooms.data && rooms.data.rooms.length === 0 ? (
        <div className={"br-empty"}>
          <p>
            <strong>{"暂无讨论室。"}</strong>
          </p>
          <p className={"br-muted"}>
            {canCreate
              ? "在讨论室中，你可以邀请多个 Agent 围绕一个主题讨论。新建讨论室即可开始。"
              : "管理者创建的讨论室将在此显示，你当前只有阅读权限。"}
          </p>
          {canCreate ? newRoomLink : null}
        </div>
      ) : null}
      {rooms.data && rooms.data.rooms.length > 0 ? (
        <RoomTable rooms={rooms.data.rooms} />
      ) : null}
    </div>
  );
}
function RoomTable({ rooms }: { rooms: RoomSummary[] }) {
  const navigation = useHostNavigation();
  return (
    <div className={"br-table-wrap"}>
      <table className={"br-table"} aria-labelledby={"boardroom-title"}>
        <thead>
          <tr>
            <th scope={"col"}>{"讨论室"}</th>
            <th scope={"col"}>{"状态"}</th>
            <th scope={"col"} className={"br-num"}>
              {"讨论成员"}
            </th>
            <th scope={"col"}>{"最近活动"}</th>
          </tr>
        </thead>
        <tbody>
          {rooms.map((room) => (
            <tr key={room.id}>
              <td>
                <a
                  {...navigation.linkProps(boardroomPaths.room(room.id))}
                  className={"br-link"}
                >
                  {room.title}
                </a>
              </td>
              <td>
                <StatusBadge
                  label={room.status === "open" ? "开放中" : "已关闭"}
                  status={room.status === "open" ? "ok" : "pending"}
                />
              </td>
              <td className={"br-num"}>{room.participantCount}</td>
              <td>
                <time dateTime={room.lastActivityAt}>
                  {formatTimestamp(room.lastActivityAt)}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export { RoomListPage, RoomTable };
