import type { ParticipantView } from "../../api/types.js";
import { type RegionProps } from "./frame.js";

/**
 * The active Participants in join order. With `control` on an open Room, the Owner can remove a
 * Participant and add an agent; both are disabled, with the reason shown, while a Round is active
 * (membership never changes during a Round). A closed Room, and anyone without `control`, sees the list only.
 */
// Maintained UI source. Build directly; do not patch compiled output.
import {
  useBoardroomClient,
  useBoardroomApi,
  listCompanyAgents,
} from "../api.js";
import { MAX_PARTICIPANTS } from "../limits.js";
import { apiErrorCode, toError, useAsyncResource } from "../hooks.js";
import { RegionFrame } from "./frame.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import { boardroomRoleZh } from "../localization.js";
import { shortId } from "../format.js";
import { useId, useState } from "react";
import { Fragment } from "react/jsx-runtime";
function ParticipantsRegion({ companyId, detail, reloadRoom }: RegionProps) {
  const client = useBoardroomClient(companyId);
  const canEdit =
    detail.permissions.canControl && detail.room.status === "open";
  const roundActive = detail.activeRound !== null;
  const locked = roundActive;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [saved, setSaved] = useState<typeof detail | null>(null);
  const current =
    saved && saved.room.updatedAt >= detail.room.updatedAt ? saved : detail;
  const participants = current.participants;
  const atLimit = participants.length >= MAX_PARTICIPANTS;
  async function run(action: () => Promise<typeof detail>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setSaved(await action());
      reloadRoom();
    } catch (failure) {
      setError(toError(failure));
      if (
        ["round_active", "room_closed"].includes(String(apiErrorCode(failure)))
      )
        reloadRoom();
    } finally {
      setBusy(false);
    }
  }
  return (
    <RegionFrame region={"participants"} title={"讨论成员"}>
      {participants.length === 0 ? (
        <p className={"br-muted"}>{"暂无讨论成员。"}</p>
      ) : (
        <ul className={"br-participants"}>
          {participants.map((participant) => (
            <ParticipantRow
              participant={participant}
              onRemove={
                canEdit
                  ? () =>
                      void run(() =>
                        client.removeParticipant(
                          detail.room.id,
                          participant.agentId,
                        ),
                      )
                  : null
              }
              disabled={locked || busy}
              key={participant.id}
            />
          ))}
        </ul>
      )}
      {canEdit ? (
        <Fragment>
          {roundActive ? (
            <p className={"br-muted br-small"} role={"status"}>
              {"当前轮次进行中，停止或等待结束后才能增减成员。"}
            </p>
          ) : null}
          <AddParticipant
            companyId={companyId}
            activeAgentIds={participants.map((p) => p.agentId)}
            atLimit={atLimit}
            disabled={locked || busy}
            onAdd={(agentId) =>
              void run(() => client.addParticipant(detail.room.id, agentId))
            }
          />
          {error ? <ErrorNotice title={"成员调整失败"} error={error} /> : null}
        </Fragment>
      ) : null}
    </RegionFrame>
  );
}
function AddParticipant({
  companyId,
  activeAgentIds,
  atLimit,
  disabled,
  onAdd,
}: {
  companyId: string;
  activeAgentIds: string[];
  atLimit: boolean;
  disabled: boolean;
  onAdd: (agentId: string) => void;
}) {
  const api = useBoardroomApi();
  const selectId = useId();
  const [choice, setChoice] = useState("");
  const agents = useAsyncResource(async () => {
    const all = await listCompanyAgents(api, companyId);
    return all
      .filter((agent) => agent.status !== "terminated")
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [api, companyId]);
  const eligible = (agents.data ?? []).filter(
    (agent) => !activeAgentIds.includes(agent.id),
  );
  const picked = eligible.some((agent) => agent.id === choice) ? choice : "";
  if (agents.error)
    return (
      <ErrorNotice
        title={"无法加载组织中的 Agent"}
        error={agents.error}
        onRetry={agents.reload}
      />
    );
  return (
    <div className={"br-stack"}>
      <div className={"br-field"}>
        <label className={"br-label"} htmlFor={selectId}>
          {"添加 Agent"}
        </label>
        <div className={"br-row"}>
          <select
            id={selectId}
            className={"br-input br-grow"}
            value={picked}
            onChange={(event) => setChoice(event.target.value)}
            disabled={disabled || atLimit || agents.loading}
          >
            <option value={""}>
              {agents.loading
                ? "正在加载 Agent…"
                : eligible.length === 0
                  ? "没有其他可添加的 Agent"
                  : "选择 Agent"}
            </option>
            {eligible.map((agent) => (
              <option value={agent.id} key={agent.id}>
                {agent.name}
                {agent.role ? ` (${boardroomRoleZh(agent.role ?? "")})` : ""}
              </option>
            ))}
          </select>
          <button
            type={"button"}
            className={"br-btn br-btn-primary"}
            disabled={disabled || atLimit || picked === ""}
            onClick={() => {
              onAdd(picked);
              setChoice("");
            }}
          >
            {"添加"}
          </button>
        </div>
      </div>
      {atLimit ? (
        <p className={"br-error-text br-small"} role={"status"}>
          {"讨论室最多容纳 "}
          {MAX_PARTICIPANTS}
          {" 个 Agent，请先移除成员再添加。"}
        </p>
      ) : null}
    </div>
  );
}
function ParticipantRow({
  participant,
  onRemove,
  disabled,
}: {
  participant: ParticipantView;
  onRemove: (() => void) | null;
  disabled: boolean;
}) {
  const detailText = [
    boardroomRoleZh(participant.role ?? ""),
    participant.title,
  ]
    .filter(Boolean)
    .join(" \xB7 ");
  const label =
    participant.name ?? `已移除的 Agent（${shortId(participant.agentId)}）`;
  return (
    <li>
      <span className={"br-row"}>
        <span className={"br-grow"}>{label}</span>
        {onRemove ? (
          <button
            type={"button"}
            className={"br-btn"}
            onClick={onRemove}
            disabled={disabled}
            aria-label={`移除 ${label}`}
          >
            {"移除"}
          </button>
        ) : null}
      </span>
      {detailText ? (
        <span className={"br-muted br-small"}>{detailText}</span>
      ) : null}
    </li>
  );
}
export { ParticipantsRegion, AddParticipant, ParticipantRow };
