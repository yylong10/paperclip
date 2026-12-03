import type { DecisionView, RoomDetail } from "../../api/types.js";
import { type RegionProps } from "./frame.js";

/**
 * The Decision record: what the Room decided and why. Everyone who can read the Room sees it;
 * only the Owner or a company owner or admin (`permissions.canControl`) gets the Edit action.
 * The editor keeps its draft when a save fails, and an empty text clears the record.
 */
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient } from "../api.js";
import { RegionFrame } from "./frame.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import { formatTimestamp, shortId } from "../format.js";
import { useState } from "react";
import {
  MarkdownBlock,
  MarkdownEditor,
  useHostContext,
} from "@paperclipai/plugin-sdk/ui";
function DecisionRecordRegion({ companyId, detail, reloadRoom }: RegionProps) {
  const client = useBoardroomClient(companyId);
  const { userId } = useHostContext();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [saved, setSaved] = useState<RoomDetail | null>(null);
  const canEdit = detail.permissions.canControl;
  const current =
    saved && saved.room.updatedAt >= detail.room.updatedAt ? saved : detail;
  const decision = current.decision;
  function startEditing() {
    setDraft(decision?.markdown ?? "");
    setError(null);
    setEditing(true);
  }
  function cancel() {
    if (saving) return;
    setEditing(false);
    setError(null);
  }
  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const answer = await client.updateDecision(detail.room.id, {
        decisionMd: draft,
      });
      setSaved(answer);
      setEditing(false);
      reloadRoom();
    } catch (failure) {
      setError(failure instanceof Error ? failure : new Error(String(failure)));
    } finally {
      setSaving(false);
    }
  }
  const blank = draft.trim() === "";
  const clearing = blank && decision !== null;
  return (
    <RegionFrame region={"decision-record"} title={"讨论结论"}>
      {editing ? (
        <div className={"br-stack"}>
          <div role={"group"} aria-label={"结论正文"}>
            <MarkdownEditor
              value={draft}
              onChange={setDraft}
              placeholder={"记录讨论结论及理由"}
              bordered={true}
              onSubmit={() => void save()}
            />
          </div>
          {clearing ? (
            <p className={"br-muted br-small"}>
              {"保存空白正文将清除讨论结论。"}
            </p>
          ) : null}
          {error ? (
            <ErrorNotice title={"讨论结论保存失败"} error={error} />
          ) : null}
          <div className={"br-footer"}>
            <button
              type={"button"}
              className={"br-btn"}
              onClick={cancel}
              disabled={saving}
            >
              {"取消"}
            </button>
            <button
              type={"button"}
              className={"br-btn br-btn-primary"}
              onClick={() => void save()}
              disabled={saving || (blank && !decision)}
            >
              {saving ? "正在保存…" : "保存"}
            </button>
          </div>
        </div>
      ) : decision ? (
        <div className={"br-stack"}>
          <MarkdownBlock content={decision.markdown} />
          <p className={"br-muted br-small"}>
            {"记录人："}
            {writerName(decision, userId)}
            {", "}
            <time dateTime={decision.at}>{formatTimestamp(decision.at)}</time>
          </p>
          {canEdit ? (
            <div className={"br-row"}>
              <button
                type={"button"}
                className={"br-btn"}
                onClick={startEditing}
              >
                {"编辑"}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className={"br-stack"}>
          <p className={"br-muted"}>
            {canEdit
              ? "尚未记录结论。请记录已确认的讨论结果与理由，供成员查阅。"
              : "尚未记录结论，讨论室主持人或组织管理员可以记录。"}
          </p>
          {canEdit ? (
            <div className={"br-row"}>
              <button
                type={"button"}
                className={"br-btn"}
                onClick={startEditing}
              >
                {"记录结论"}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </RegionFrame>
  );
}
function writerName(
  decision: DecisionView,
  currentUserId: string | null | undefined,
): string {
  if (decision.writer.userId === currentUserId) return "你";
  return decision.writer.name ?? `管理者 ${shortId(decision.writer.userId)}`;
}
export { DecisionRecordRegion, writerName };
