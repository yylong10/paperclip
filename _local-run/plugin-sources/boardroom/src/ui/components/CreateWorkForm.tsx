import { type FormEvent } from "react";
import type { CreateWorkResponse } from "../../api/types.js";
import { type PickedIssue } from "./IssuePicker.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient } from "../api.js";
import { toError } from "../hooks.js";
import { IssuePicker } from "./IssuePicker.js";
import { ErrorNotice } from "./ErrorNotice.js";
import { useId, useState } from "react";
import {
  AssigneePicker,
  MarkdownEditor,
  ProjectPicker,
} from "@paperclipai/plugin-sdk/ui";
var TITLE_MAX = 500;
var projectFor = (parent: PickedIssue | null, roomProjectId: string | null) =>
  parent ? (parent.projectId ?? "") : (roomProjectId ?? "");
function CreateWorkForm({
  companyId,
  roomId,
  roomProjectId,
  defaultParent: defaultParent2 = null,
  onCreated,
  onCancel,
}: {
  companyId: string;
  roomId: string;
  roomProjectId: string | null;
  /** The parent offered when the form opens; the user can remove it or search for another. */
  defaultParent?: PickedIssue | null;
  onCreated: (response: CreateWorkResponse) => void;
  onCancel: () => void;
}) {
  const client = useBoardroomClient(companyId);
  const [requestId] = useState(() => crypto.randomUUID());
  const ids = {
    title: useId(),
    description: useId(),
    project: useId(),
    assignee: useId(),
    parent: useId(),
    plan: useId(),
    titleError: useId(),
  };
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState(() =>
    projectFor(defaultParent2, roomProjectId),
  );
  const [assignee, setAssignee] = useState("");
  const [parent, setParent] = useState<PickedIssue | null>(defaultParent2);
  function changeParent(next: PickedIssue | null) {
    setParent(next);
    setProjectId(projectFor(next, roomProjectId));
  }
  const [plan, setPlan] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<Error | null>(null);
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!title.trim()) {
      setTitleError("请输入任务标题。");
      return;
    }
    setTitleError(null);
    setSubmitting(true);
    setSubmitError(null);
    try {
      const [kind, id] = assignee.split(":");
      const response = await client.createWork(roomId, {
        requestId,
        title: title.trim(),
        ...(description.trim()
          ? {
              description: description.trim(),
            }
          : {}),
        projectId: projectId || null,
        ...(kind === "agent" && id
          ? {
              assigneeAgentId: id,
            }
          : {}),
        ...(kind === "user" && id
          ? {
              assigneeUserId: id,
            }
          : {}),
        ...(parent
          ? {
              parentId: parent.id,
            }
          : {}),
        ...(plan.trim()
          ? {
              plan,
            }
          : {}),
      });
      onCreated(response);
    } catch (failure) {
      setSubmitError(toError(failure));
      setSubmitting(false);
    }
  }
  return (
    <form
      className={"br-stack"}
      onSubmit={(event) => void submit(event)}
      noValidate={true}
      aria-label={"创建后续任务"}
    >
      <div className={"br-field"}>
        <label htmlFor={ids.title} className={"br-label"}>
          {"标题"}
        </label>
        <input
          id={ids.title}
          className={"br-input"}
          value={title}
          maxLength={TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
          aria-invalid={titleError ? true : void 0}
          aria-describedby={titleError ? ids.titleError : void 0}
        />
        {titleError ? (
          <p id={ids.titleError} className={"br-error-text"} role={"alert"}>
            {titleError}
          </p>
        ) : null}
      </div>
      <div className={"br-field"}>
        <label htmlFor={ids.description} className={"br-label"}>
          {"说明（选填）"}
        </label>
        <textarea
          id={ids.description}
          className={"br-input"}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <div className={"br-field"} role={"group"} aria-labelledby={ids.project}>
        <span id={ids.project} className={"br-label"}>
          {"项目"}
        </span>
        <ProjectPicker
          companyId={companyId}
          value={projectId}
          onChange={setProjectId}
          placeholder={"项目"}
          noneLabel={parent ? "与父任务相同" : "未关联项目"}
        />
      </div>
      <div className={"br-field"} role={"group"} aria-labelledby={ids.assignee}>
        <span id={ids.assignee} className={"br-label"}>
          {"执行者"}
        </span>
        <AssigneePicker
          companyId={companyId}
          value={assignee}
          onChange={(value) => setAssignee(value)}
          placeholder={"执行者"}
          noneLabel={"未分配"}
        />
      </div>
      <div className={"br-field"} role={"group"} aria-labelledby={ids.parent}>
        <span id={ids.parent} className={"br-label"}>
          {"父任务（选填）"}
        </span>
        <IssuePicker
          companyId={companyId}
          value={parent}
          onChange={changeParent}
          removeLabel={"移除父任务"}
          searchLabel={"搜索父任务"}
        />
      </div>
      <div className={"br-field"} role={"group"} aria-labelledby={ids.plan}>
        <span id={ids.plan} className={"br-label"}>
          {"计划（选填）"}
        </span>
        <MarkdownEditor
          value={plan}
          onChange={setPlan}
          placeholder={"使用 Markdown 编写计划"}
          bordered={true}
        />
      </div>
      {submitError ? (
        <ErrorNotice title={"任务创建失败"} error={submitError} />
      ) : null}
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
          disabled={submitting}
        >
          {submitting ? "正在创建…" : "创建"}
        </button>
      </div>
    </form>
  );
}
export { TITLE_MAX, projectFor, CreateWorkForm };
