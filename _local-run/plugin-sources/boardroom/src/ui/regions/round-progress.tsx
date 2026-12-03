import type { RoundView } from "../../api/types.js";
import { type RegionProps } from "./frame.js";
type Control = "pause" | "resume" | "stop";

/** A run that was still starting when Stop landed (no run id yet), which the page cancels once it has one. */
/** A run that was still starting when Stop landed (no run id yet), which the page cancels once it has one. */
interface AwaitedRun {
  roundId: string;
  turnIds: string[];
}
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomApi, useBoardroomClient, cancelHostRun } from "../api.js";
import { apiErrorCode, toError, useAsyncResource } from "../hooks.js";
import { RegionFrame, Placeholder } from "./frame.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import { turnAgentLabel, turnStatusText, turnSkipText } from "../rounds.js";
import { TurnCost } from "../components/TurnCost.js";
import { useEffect, useState } from "react";
import { Fragment } from "react/jsx-runtime";
var RUN_MAY_BE_RUNNING = "轮次已停止，但 Agent 可能仍在执行";
var RUN_NOT_CANCELLED = "轮次已停止，但 Agent 执行尚未取消";
function RoundProgressRegion({
  companyId,
  detail,
  refreshKey,
  reloadRoom,
  onWaitingForRun,
}: RegionProps) {
  const round = detail.activeRound;
  const api = useBoardroomApi();
  const client = useBoardroomClient(companyId);
  const [busy, setBusy] = useState<Control | null>(null);
  const [confirmingStop, setConfirmingStop] = useState(false);
  const [error, setError] = useState<{
    title: string;
    error: Error;
  } | null>(null);
  const [awaitedRun, setAwaitedRun] = useState<AwaitedRun | null>(null);
  const canControl =
    detail.permissions.canControl && detail.room.status === "open";
  async function run(control: Control) {
    if (!round || busy) return;
    setBusy(control);
    setError(null);
    try {
      if (control === "pause")
        await client.pauseRound(detail.room.id, round.id);
      else if (control === "resume")
        await client.resumeRound(detail.room.id, round.id);
      else {
        const result = await client.stopRound(detail.room.id, round.id);
        setConfirmingStop(false);
        const running = result.round.turns.filter(
          (t) => t.status === "running",
        );
        const ids = [
          ...new Set(
            result.fallbackRunIds ??
              (result.fallbackRunId ? [result.fallbackRunId] : []),
          ),
        ];
        if (result.cancel === "failed" && !result.round.backendStop)
          for (const t of running)
            if (t.runId && !ids.includes(t.runId)) ids.push(t.runId);
        await Promise.all(ids.map((id) => cancelRun(id)));
        const pending = running.filter((t) => !t.runId).map((t) => t.id);
        if (pending.length && !result.round.backendStop)
          setAwaitedRun({
            roundId: result.round.id,
            turnIds: pending,
          });
        if (
          result.cancel === "failed" &&
          !ids.length &&
          !result.round.backendStop
        )
          setError({
            title: RUN_MAY_BE_RUNNING,
            error: new Error("部分执行未能取消，请检查执行详情。"),
          });
      }
      reloadRoom();
    } catch (failure) {
      setError({
        title: `轮次操作失败（${control}）`,
        error: toError(failure),
      });
      if (
        ["round_not_running", "round_not_found"].includes(
          String(apiErrorCode(failure)),
        )
      )
        reloadRoom();
    } finally {
      setBusy(null);
    }
  }
  async function cancelRun(runId: string) {
    try {
      await cancelHostRun(api, runId);
    } catch (failure) {
      const reason = toError(failure).message;
      setError({
        title: RUN_MAY_BE_RUNNING,
        error: new Error(
          `执行未能取消（${reason}）。若仍在运行，请到 Agent 执行详情中取消。`,
        ),
      });
    }
  }
  useEffect(() => {
    if (!canControl) return;
    let current = true;
    void client
      .listRounds(detail.room.id)
      .then(({ rounds }) => {
        const stopped = rounds.find(
          (r) =>
            !r.backendStop &&
            r.status === "stopped" &&
            r.turns.some((t) => t.status === "running"),
        );
        if (current && stopped)
          setAwaitedRun({
            roundId: stopped.id,
            turnIds: stopped.turns
              .filter((t) => t.status === "running")
              .map((t) => t.id),
          });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [client, detail.room.id, canControl]);
  useEffect(() => {
    if (!awaitedRun) return;
    let current = true;
    void (async () => {
      let response;
      try {
        response = await client.listRounds(detail.room.id);
      } catch {
        return;
      }
      if (!current) return;
      const turns =
        response.rounds.find((r) => r.id === awaitedRun.roundId)?.turns ?? [];
      const waiting = [];
      for (const id of awaitedRun.turnIds) {
        const turn = turns.find((t) => t.id === id);
        if (turn?.status !== "running") continue;
        if (!turn.runId) waiting.push(id);
        else await cancelRun(turn.runId);
      }
      if (current) {
        if (!waiting.length) setAwaitedRun(null);
        else if (waiting.length !== awaitedRun.turnIds.length)
          setAwaitedRun({
            ...awaitedRun,
            turnIds: waiting,
          });
      }
    })();
    return () => {
      current = false;
    };
  }, [awaitedRun, refreshKey, client, api, detail.room.id]);
  useEffect(
    () => onWaitingForRun?.(awaitedRun !== null),
    [awaitedRun, onWaitingForRun],
  );
  return (
    <RegionFrame region={"round-progress"} title={"轮次进度"}>
      {round ? (
        <ActiveRound
          round={round}
          controls={
            canControl ? (
              <Controls
                round={round}
                busy={busy}
                confirmingStop={confirmingStop}
                onConfirmStop={setConfirmingStop}
                onRun={(control) => void run(control)}
              />
            ) : null
          }
        />
      ) : (
        <NoActiveRound
          companyId={companyId}
          detail={detail}
          refreshKey={refreshKey}
        />
      )}
      {awaitedRun ? (
        <p className={"br-notice br-small"} role={"status"}>
          {
            "轮次已停止，Agent 尚在启动中。启动后本页会立即尝试取消，请暂时保持页面打开。"
          }
        </p>
      ) : null}
      {error ? <ErrorNotice title={error.title} error={error.error} /> : null}
    </RegionFrame>
  );
}
function Controls({
  round,
  busy,
  confirmingStop,
  onConfirmStop,
  onRun,
}: {
  round: RoundView;
  busy: Control | null;
  confirmingStop: boolean;
  onConfirmStop: (value: boolean) => void;
  onRun: (control: Control) => void;
}) {
  if (confirmingStop) {
    return (
      <div
        role={"alertdialog"}
        aria-label={"停止本轮讨论？"}
        className={"br-notice br-stack"}
      >
        <p>
          <strong>{"停止本轮讨论？"}</strong>
        </p>
        <p>
          {"将尝试取消正在回复的 Agent，并跳过待发言成员。此操作无法撤销。"}
        </p>
        <div className={"br-footer"}>
          <button
            type={"button"}
            className={"br-btn"}
            onClick={() => onConfirmStop(false)}
            disabled={busy !== null}
          >
            {"取消"}
          </button>
          <button
            type={"button"}
            className={"br-btn br-btn-primary"}
            onClick={() => onRun("stop")}
            disabled={busy !== null}
          >
            {busy === "stop" ? "正在停止…" : "停止本轮"}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className={"br-row"}>
      {round.status === "running" ? (
        <button
          type={"button"}
          className={"br-btn"}
          onClick={() => onRun("pause")}
          disabled={busy !== null}
        >
          {busy === "pause" ? "正在暂停…" : "暂停"}
        </button>
      ) : null}
      {round.status === "paused" ? (
        <button
          type={"button"}
          className={"br-btn"}
          onClick={() => onRun("resume")}
          disabled={busy !== null}
        >
          {busy === "resume" ? "正在继续…" : "继续"}
        </button>
      ) : null}
      <button
        type={"button"}
        className={"br-btn"}
        onClick={() => onConfirmStop(true)}
        disabled={busy !== null}
      >
        {"停止"}
      </button>
    </div>
  );
}
function NoActiveRound({
  companyId,
  detail,
  refreshKey,
}: Pick<RegionProps, "companyId" | "detail" | "refreshKey">) {
  const client = useBoardroomClient(companyId);
  const rounds = useAsyncResource(
    () => client.listRounds(detail.room.id),
    [client, detail.room.id, detail.room.updatedAt],
    refreshKey,
  );
  const latest = rounds.data?.rounds[0];
  if (latest && latest.status === "stopped")
    return <TurnList round={latest} note={"已停止"} />;
  return (
    <Fragment>
      <Placeholder>{"当前没有进行中的轮次。"}</Placeholder>
      {rounds.error ? (
        <ErrorNotice
          title={"无法加载最近轮次"}
          error={rounds.error}
          onRetry={rounds.reload}
        />
      ) : null}
    </Fragment>
  );
}
function ActiveRound({
  round,
  controls,
}: {
  round: RoundView;
  controls: React.ReactNode;
}) {
  return (
    <TurnList
      round={round}
      controls={controls}
      note={
        round.status === "paused" ? "已暂停，继续后才会开始下一次发言" : void 0
      }
    />
  );
}
function TurnList({
  round,
  controls,
  note,
}: {
  round: RoundView;
  controls?: React.ReactNode;
  note?: string;
}) {
  const done = round.turns.filter((turn) => turn.status === "finished").length;
  return (
    <div className={"br-stack"} data-round-status={round.status}>
      <p>
        <strong>
          {"轮次 "}
          {round.seq}
        </strong>{" "}
        <span className={"br-muted"}>
          {"\xB7 "}
          {round.mode === "parallel" ? "并行提案" : "轮流讨论"}
          {round.autoHandoff
            ? " · 自动交接 " + round.handoffs.length + "/" + round.maxHandoffs
            : ""}
          {" · "}
          {{
            running: "进行中",
            paused: "已暂停",
            stopped: "已停止",
            completed: "已完成",
          }[round.status] ?? round.status}
        </span>{" "}
        <span className={"br-muted br-small"}>
          {"("}
          {done}
          {" / "}
          {round.turns.length}
          {" 次发言已完成）"}
        </span>
      </p>
      {note ? (
        <p
          className={"br-notice br-small"}
          role={"status"}
        >{`第 ${round.seq} 轮：${note}。`}</p>
      ) : null}
      {controls}
      <ol className={"br-turns"}>
        {round.turns.map((turn) => (
          <li
            className={"br-turn"}
            data-turn-status={turn.status}
            data-turn-outcome={turn.outcome ?? ""}
            key={turn.id}
          >
            <span className={"br-turn-agent"}>{turnAgentLabel(turn)}</span>{" "}
            <span className={"br-muted"}>{turnStatusText(turn)}</span>
            {turn.hostMessage ? (
              <Fragment>
                {" "}
                <span className={"br-muted br-small"}>{turn.hostMessage}</span>
              </Fragment>
            ) : null}
            {turn.outcome === "skipped" ? (
              <Fragment>
                {" "}
                <span className={"br-muted br-small"} data-skip-reason={true}>
                  {turnSkipText(turn)}
                </span>
              </Fragment>
            ) : turn.status === "finished" || turn.cost.events > 0 ? (
              <Fragment>
                {" "}
                <TurnCost cost={turn.cost} />
              </Fragment>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
export {
  RUN_MAY_BE_RUNNING,
  RUN_NOT_CANCELLED,
  RoundProgressRegion,
  Controls,
  NoActiveRound,
  ActiveRound,
  TurnList,
};
