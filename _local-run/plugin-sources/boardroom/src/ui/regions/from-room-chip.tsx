import { type PluginHostContext } from "@paperclipai/plugin-sdk/ui";
import type { IssueRoomView } from "../../api/types.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient } from "../api.js";
import { useAsyncResource } from "../hooks.js";
import { BoardroomStyles } from "../styles.js";
import { boardroomPaths } from "../route.js";
import { useState } from "react";
import { useHostNavigation } from "@paperclipai/plugin-sdk/ui";
import { Fragment } from "react/jsx-runtime";
function FromRoomChip({ context }: { context: PluginHostContext }) {
  const issueId =
    context.entityType === "issue" &&
    typeof context.entityId === "string" &&
    !context.entityId.startsWith("chat:")
      ? context.entityId
      : null;
  const client = useBoardroomClient(context.companyId ?? "");
  const lookup = useAsyncResource(
    async () =>
      issueId ? (await client.listRoomsForIssue(issueId)).rooms : [],
    [client, issueId],
  );
  if (!issueId || lookup.loading) return null;
  if (lookup.error && !lookup.data) {
    return (
      <Fragment>
        <BoardroomStyles />
        <span
          role={"status"}
          className={"br-chip br-small"}
          title={lookup.error.message}
        >
          {"来源讨论室：不可用"}
          <button
            type={"button"}
            onClick={lookup.reload}
            aria-label={"重新加载关联讨论室"}
          >
            {"重试"}
          </button>
        </span>
      </Fragment>
    );
  }
  const rooms = lookup.data ?? [];
  if (rooms.length === 0) return null;
  return (
    <Fragment>
      <BoardroomStyles />
      <RoomChips rooms={rooms} />
    </Fragment>
  );
}
function RoomChips({ rooms }: { rooms: IssueRoomView[] }) {
  const navigation = useHostNavigation();
  const [open, setOpen] = useState(false);
  const [first, ...others] = rooms;
  return (
    <span className={"br-from-room"}>
      <a
        {...navigation.linkProps(boardroomPaths.room(first.roomId))}
        className={"br-chip br-small"}
      >
        {"来源讨论室："}
        {first.title}
      </a>
      {others.length > 0 ? (
        <Fragment>
          <button
            type={"button"}
            className={"br-chip br-small"}
            aria-expanded={open}
            aria-label={`另有 ${others.length} 个关联讨论室`}
            onClick={() => setOpen((value) => !value)}
          >
            {"+"}
            {others.length}
          </button>
          {open ? (
            <ul className={"br-from-room-list"} aria-label={"关联讨论室"}>
              {rooms.map((room) => (
                <li key={room.roomId}>
                  <a
                    {...navigation.linkProps(boardroomPaths.room(room.roomId))}
                    className={"br-link"}
                  >
                    {room.title}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </Fragment>
      ) : null}
    </span>
  );
}
export { FromRoomChip, RoomChips };
