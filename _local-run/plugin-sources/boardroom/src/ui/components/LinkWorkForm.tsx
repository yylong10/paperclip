import { type FormEvent } from "react";
import { type PickedIssue } from "./IssuePicker.js";

/** "Link existing task": search the company's tasks, pick one, link it. Cancel left, Link right. */
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient } from "../api.js";
import { toError } from "../hooks.js";
import { IssuePicker } from "./IssuePicker.js";
import { ErrorNotice } from "./ErrorNotice.js";
import { useState } from "react";
function LinkWorkForm({
  companyId,
  roomId,
  onLinked,
  onCancel,
}: {
  companyId: string;
  roomId: string;
  onLinked: () => void;
  onCancel: () => void;
}) {
  const client = useBoardroomClient(companyId);
  const [issue, setIssue] = useState<PickedIssue | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting || !issue) return;
    setSubmitting(true);
    setError(null);
    try {
      await client.addWorkLink(roomId, {
        issueId: issue.id,
      });
      onLinked();
    } catch (failure) {
      setError(toError(failure));
      setSubmitting(false);
    }
  }
  return (
    <form
      className={"br-stack"}
      onSubmit={(event) => void submit(event)}
      noValidate={true}
      aria-label={"关联现有任务"}
    >
      <IssuePicker companyId={companyId} value={issue} onChange={setIssue} />
      {error ? <ErrorNotice title={"任务关联失败"} error={error} /> : null}
      <div className={"br-footer"}>
        <button
          type={"button"}
          className={"br-btn"}
          onClick={onCancel}
          disabled={submitting}
        >
          {"取消"}
        </button>
        <button
          type={"submit"}
          className={"br-btn br-btn-primary"}
          disabled={submitting || !issue}
        >
          {submitting ? "正在关联…" : "关联任务"}
        </button>
      </div>
    </form>
  );
}
export { LinkWorkForm };
