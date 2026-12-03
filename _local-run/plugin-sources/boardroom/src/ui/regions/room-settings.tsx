import { type FormEvent } from "react";
import { type RegionProps } from "./frame.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { RegionFrame } from "./frame.js";
import { useBoardroomClient } from "../api.js";
import {
  TITLE_MAX_LENGTH,
  TOPIC_MAX_LENGTH,
  MIN_TURN_CAP,
  MAX_TURN_CAP,
} from "../limits.js";
import { apiErrorCode, toError } from "../hooks.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import { useId, useState } from "react";
var ROUND_ACTIVE_REASON =
  "当前轮次进行中，停止或等待结束后才能修改或关闭讨论室。";
function RoomSettingsRegion({ companyId, detail, reloadRoom }: RegionProps) {
  const { room } = detail;
  if (!detail.permissions.canControl || room.status !== "open") return null;
  return (
    <RegionFrame region={"room-settings"} title={"讨论室设置"}>
      <SettingsForm
        companyId={companyId}
        detail={detail}
        reloadRoom={reloadRoom}
        key={JSON.stringify([
          room.id,
          room.title,
          room.topic,
          room.maxTotalTurns,
        ])}
      />
      <CloseRoom
        companyId={companyId}
        detail={detail}
        reloadRoom={reloadRoom}
      />
    </RegionFrame>
  );
}
function SettingsForm({
  companyId,
  detail,
  reloadRoom,
}: Pick<RegionProps, "companyId" | "detail" | "reloadRoom">) {
  const client = useBoardroomClient(companyId);
  const { room } = detail;
  const locked = detail.activeRound !== null;
  const ids = {
    title: useId(),
    topic: useId(),
    cap: useId(),
    titleError: useId(),
    topicError: useId(),
    capError: useId(),
  };
  const [title, setTitle] = useState(room.title);
  const [topic, setTopic] = useState(room.topic);
  const [cap, setCap] = useState(String(room.maxTotalTurns));
  const [errors, setErrors] = useState<{
    title?: string;
    topic?: string;
    cap?: string;
  }>({});
  const [error, setError] = useState<Error | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const capNumber = Number(cap);
  const changed =
    title.trim() !== room.title ||
    topic.trim() !== room.topic ||
    (cap.trim() !== "" && capNumber !== room.maxTotalTurns);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || locked) return;
    const next: typeof errors = {};
    if (title.trim() === "") next.title = "请输入标题。";
    else if (title.trim().length > TITLE_MAX_LENGTH)
      next.title = `标题最多 ${TITLE_MAX_LENGTH} 个字符。`;
    if (topic.trim() === "") next.topic = "请输入讨论主题。";
    else if (topic.trim().length > TOPIC_MAX_LENGTH)
      next.topic = `主题最多 ${TOPIC_MAX_LENGTH} 个字符。`;
    if (
      !Number.isInteger(capNumber) ||
      cap.trim() === "" ||
      capNumber < MIN_TURN_CAP ||
      capNumber > MAX_TURN_CAP
    ) {
      next.cap = `发言次数上限须为 ${MIN_TURN_CAP} 至 ${MAX_TURN_CAP} 之间的整数。`;
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const patch: {
      title?: string;
      topic?: string;
      maxTotalTurns?: number;
    } = {};
    if (title.trim() !== room.title) patch.title = title.trim();
    if (topic.trim() !== room.topic) patch.topic = topic.trim();
    if (capNumber !== room.maxTotalTurns) patch.maxTotalTurns = capNumber;
    setSaving(true);
    setError(null);
    setDone(false);
    try {
      await client.updateRoom(room.id, patch);
      setDone(true);
      reloadRoom();
    } catch (failure) {
      setError(toError(failure));
      if (
        ["round_active", "room_closed"].includes(String(apiErrorCode(failure)))
      )
        reloadRoom();
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className={"br-stack"}
      onSubmit={(event) => void submit(event)}
      noValidate={true}
      aria-label={"讨论室设置"}
    >
      {locked ? (
        <p className={"br-muted br-small"} role={"status"}>
          {ROUND_ACTIVE_REASON}
        </p>
      ) : null}
      <div className={"br-field"}>
        <label className={"br-label"} htmlFor={ids.title}>
          {"标题"}
        </label>
        <input
          id={ids.title}
          className={"br-input"}
          value={title}
          maxLength={TITLE_MAX_LENGTH}
          disabled={locked}
          aria-invalid={errors.title ? true : void 0}
          aria-describedby={errors.title ? ids.titleError : void 0}
          onChange={(event) => setTitle(event.target.value)}
        />
        {errors.title ? (
          <p id={ids.titleError} className={"br-error-text br-small"}>
            {errors.title}
          </p>
        ) : null}
      </div>
      <div className={"br-field"}>
        <label className={"br-label"} htmlFor={ids.topic}>
          {"讨论主题"}
        </label>
        <textarea
          id={ids.topic}
          className={"br-input"}
          value={topic}
          disabled={locked}
          aria-invalid={errors.topic ? true : void 0}
          aria-describedby={errors.topic ? ids.topicError : void 0}
          onChange={(event) => setTopic(event.target.value)}
        />
        {errors.topic ? (
          <p id={ids.topicError} className={"br-error-text br-small"}>
            {errors.topic}
          </p>
        ) : null}
      </div>
      <div className={"br-field"}>
        <label className={"br-label"} htmlFor={ids.cap}>
          {"发言次数上限"}
        </label>
        <input
          id={ids.cap}
          className={"br-input br-input-narrow"}
          type={"number"}
          min={MIN_TURN_CAP}
          max={MAX_TURN_CAP}
          value={cap}
          disabled={locked}
          aria-invalid={errors.cap ? true : void 0}
          aria-describedby={errors.cap ? ids.capError : void 0}
          onChange={(event) => setCap(event.target.value)}
        />
        {errors.cap ? (
          <p id={ids.capError} className={"br-error-text br-small"}>
            {errors.cap}
          </p>
        ) : (
          <p className={"br-muted br-small"}>
            {"讨论室允许的总发言次数，调低上限只会阻止新轮次。"}
          </p>
        )}
      </div>
      {error ? <ErrorNotice title={"设置保存失败"} error={error} /> : null}
      {done && !error ? (
        <p className={"br-muted br-small"} role={"status"}>
          {"设置已保存。"}
        </p>
      ) : null}
      <div className={"br-row"}>
        <button
          type={"submit"}
          className={"br-btn br-btn-primary"}
          disabled={locked || saving || !changed}
        >
          {saving ? "正在保存…" : "保存设置"}
        </button>
      </div>
    </form>
  );
}
function CloseRoom({
  companyId,
  detail,
  reloadRoom,
}: Pick<RegionProps, "companyId" | "detail" | "reloadRoom">) {
  const client = useBoardroomClient(companyId);
  const locked = detail.activeRound !== null;
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  async function close() {
    if (closing) return;
    setClosing(true);
    setError(null);
    try {
      await client.closeRoom(detail.room.id);
      setConfirming(false);
      reloadRoom();
    } catch (failure) {
      setError(toError(failure));
      if (
        ["round_active", "room_closed"].includes(String(apiErrorCode(failure)))
      )
        reloadRoom();
    } finally {
      setClosing(false);
    }
  }
  return (
    <div className={"br-stack"}>
      {confirming && !locked ? (
        <div
          role={"alertdialog"}
          aria-label={"关闭此讨论室？"}
          className={"br-notice br-stack"}
        >
          <p>
            <strong>{"关闭此讨论室？"}</strong>
          </p>
          <p>
            {
              "关闭后保留历史记录，无法再发送消息、开始轮次或修改设置。此操作无法撤销。"
            }
          </p>
          <div className={"br-footer"}>
            <button
              type={"button"}
              className={"br-btn"}
              onClick={() => setConfirming(false)}
              disabled={closing}
            >
              {"取消"}
            </button>
            <button
              type={"button"}
              className={"br-btn br-btn-primary"}
              onClick={() => void close()}
              disabled={closing}
            >
              {closing ? "正在关闭…" : "关闭讨论室"}
            </button>
          </div>
        </div>
      ) : (
        <div className={"br-row"}>
          <button
            type={"button"}
            className={"br-btn"}
            onClick={() => setConfirming(true)}
            disabled={locked}
          >
            {"关闭讨论室"}
          </button>
        </div>
      )}
      {error ? <ErrorNotice title={"讨论室关闭失败"} error={error} /> : null}
    </div>
  );
}
export { ROUND_ACTIVE_REASON, RoomSettingsRegion, SettingsForm, CloseRoom };
