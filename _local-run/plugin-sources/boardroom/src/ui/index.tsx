import {
  type PluginPageProps,
  type PluginSidebarProps,
} from "@paperclipai/plugin-sdk/ui";
// Maintained UI source. Build directly; do not patch compiled output.
import { BoardroomStyles } from "./styles.js";
import { parseBoardroomRoute, boardroomPaths } from "./route.js";
import { RoomListPage } from "./components/RoomList.js";
import { CreateRoomPage } from "./components/CreateRoom.js";
import { RoomDetailPage } from "./components/RoomDetail.js";
import { BOARDROOM_ROUTE_PATH } from "../constants.js";
import { FromRoomChip } from "./regions/from-room-chip.js";
import { useHostLocation, useHostNavigation } from "@paperclipai/plugin-sdk/ui";
import { Fragment } from "react/jsx-runtime";
function BoardroomPage({ context }: PluginPageProps) {
  const location = useHostLocation();
  const companyId = context.companyId;
  return (
    <section className={"br-root"} aria-label={"讨论室"}>
      <BoardroomStyles />
      {companyId ? (
        <Routes
          companyId={companyId}
          pathname={location.pathname}
          companyPrefix={context.companyPrefix}
        />
      ) : (
        <p>{"请先选择组织，再打开讨论室。"}</p>
      )}
    </section>
  );
}
function Routes({
  companyId,
  pathname,
  companyPrefix,
}: {
  companyId: string;
  pathname: string;
  companyPrefix: string | null;
}) {
  const route = parseBoardroomRoute(pathname, companyPrefix);
  const navigation = useHostNavigation();
  switch (route.name) {
    case "list":
      return <RoomListPage companyId={companyId} />;
    case "new":
      return <CreateRoomPage companyId={companyId} />;
    case "room":
      return (
        <RoomDetailPage
          companyId={companyId}
          roomId={route.roomId}
          key={route.roomId}
        />
      );
    default:
      return (
        <div className={"br-stack"}>
          <p role={"alert"}>{"讨论室地址不存在。"}</p>
          <a
            {...navigation.linkProps(boardroomPaths.list())}
            className={"br-link"}
          >
            {"← 全部讨论室"}
          </a>
        </div>
      );
  }
}
function BoardroomSidebarLink(_props: PluginSidebarProps) {
  const navigation = useHostNavigation();
  const location = useHostLocation();
  const href = navigation.resolveHref(boardroomPaths.list());
  const active =
    location.pathname === href || location.pathname.startsWith(`${href}/`);
  return (
    <Fragment>
      <BoardroomStyles />
      <a
        {...navigation.linkProps(`/${BOARDROOM_ROUTE_PATH}`)}
        className={"br-nav"}
        aria-current={active ? "page" : void 0}
      >
        <svg
          className={"br-icon"}
          viewBox={"0 0 24 24"}
          fill={"none"}
          stroke={"currentColor"}
          strokeWidth={"1.9"}
          strokeLinecap={"round"}
          strokeLinejoin={"round"}
          aria-hidden={"true"}
        >
          <path
            d={"M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"}
          />
        </svg>
        <span>{"讨论室"}</span>
      </a>
    </Fragment>
  );
}
export { BoardroomPage, BoardroomSidebarLink, FromRoomChip };
