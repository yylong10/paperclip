import { type FormEvent } from "react";
import { type PickedIssue } from "./IssuePicker.js";
interface FieldErrors {
  title?: string;
  topic?: string;
  agents?: string;
}

/**
 * `/boardroom/new`: title, topic, agents (in pick order), optional project, optional linked task and
 * the turn cap. A refused submit (any non-2xx) shows the server's message beside the form and keeps
 * every value. Cancel on the left, Create on the right, in one row.
 */
// Maintained UI source. Build directly; do not patch compiled output.
import {
  useBoardroomApi,
  useBoardroomClient,
  listCompanyAgents,
} from "../api.js";
import { useAsyncResource, toError } from "../hooks.js";
import {
  DEFAULT_TURN_CAP,
  TITLE_MAX_LENGTH,
  TOPIC_MAX_LENGTH,
  MIN_TURN_CAP,
  MAX_TURN_CAP,
} from "../limits.js";
import { boardroomPaths } from "../route.js";
import { ErrorNotice } from "./ErrorNotice.js";
import { AgentPicker } from "./AgentPicker.js";
import { IssuePicker } from "./IssuePicker.js";
import { useId, useState } from "react";
import {
  ProjectPicker,
  Spinner,
  useHostNavigation,
} from "@paperclipai/plugin-sdk/ui";
import { Fragment } from "react/jsx-runtime";
function CreateRoomPage({ companyId }: { companyId: string }) {
  const api = useBoardroomApi();
  const client = useBoardroomClient(companyId);
  const navigation = useHostNavigation();
  const ids = {
    title: useId(),
    topic: useId(),
    cap: useId(),
    project: useId(),
    issue: useId(),
    titleError: useId(),
    topicError: useId(),
    agentsError: useId(),
  };
  const agents = useAsyncResource(async () => {
    const all = await listCompanyAgents(api, companyId);
    return all
      .filter((agent) => agent.status !== "terminated")
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [api, companyId]);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [agentIds, setAgentIds] = useState<string[]>([]);
  const [projectId, setProjectId] = useState("");
  const [issue, setIssue] = useState<PickedIssue | null>(null);
  const [cap, setCap] = useState(String(DEFAULT_TURN_CAP));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<Error | null>(null);
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const errors: FieldErrors = {};
    if (!title.trim()) errors.title = "请输入标题。";
    if (!topic.trim()) errors.topic = "请输入讨论主题。";
    if (agentIds.length === 0) errors.agents = "请至少选择一个 Agent。";
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const detail = await client.createRoom({
        title: title.trim(),
        topic: topic.trim(),
        agentIds,
        projectId: projectId || null,
        linkedIssueId: issue?.id ?? null,
        maxTotalTurns: cap.trim() === "" ? null : Number(cap),
      });
      navigation.navigate(boardroomPaths.room(detail.room.id));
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
      aria-labelledby={"boardroom-new-title"}
    >
      <h1 id={"boardroom-new-title"} className={"br-title"}>
        {"新建讨论室"}
      </h1>
      <div className={"br-field"}>
        <label htmlFor={ids.title} className={"br-label"}>
          {"标题"}
        </label>
        <input
          id={ids.title}
          className={"br-input"}
          value={title}
          maxLength={TITLE_MAX_LENGTH}
          onChange={(event) => setTitle(event.target.value)}
          aria-invalid={fieldErrors.title ? true : void 0}
          aria-describedby={fieldErrors.title ? ids.titleError : void 0}
        />
        {fieldErrors.title ? (
          <p id={ids.titleError} className={"br-error-text"} role={"alert"}>
            {fieldErrors.title}
          </p>
        ) : null}
      </div>
      <div className={"br-field"}>
        <label htmlFor={ids.topic} className={"br-label"}>
          {"讨论主题"}
        </label>
        <textarea
          id={ids.topic}
          className={"br-input"}
          value={topic}
          maxLength={TOPIC_MAX_LENGTH}
          onChange={(event) => setTopic(event.target.value)}
          aria-invalid={fieldErrors.topic ? true : void 0}
          aria-describedby={fieldErrors.topic ? ids.topicError : void 0}
        />
        {fieldErrors.topic ? (
          <p id={ids.topicError} className={"br-error-text"} role={"alert"}>
            {fieldErrors.topic}
          </p>
        ) : null}
      </div>
      {agents.loading ? (
        <p className={"br-row"} aria-live={"polite"}>
          <Spinner size={"sm"} label={"正在加载 Agent"} />
          <span className={"br-muted"}>{"正在加载 Agent…"}</span>
        </p>
      ) : null}
      {agents.error ? (
        <ErrorNotice
          title={"无法加载组织中的 Agent"}
          error={agents.error}
          onRetry={agents.reload}
        />
      ) : null}
      {agents.data && agents.data.length === 0 ? (
        <p className={"br-notice br-notice-warn"}>
          {"当前组织没有可邀请的 Agent，请先创建 Agent。"}
        </p>
      ) : null}
      {agents.data && agents.data.length > 0 ? (
        <Fragment>
          <AgentPicker
            agents={agents.data}
            selected={agentIds}
            onChange={setAgentIds}
            invalid={Boolean(fieldErrors.agents)}
            describedBy={fieldErrors.agents ? ids.agentsError : void 0}
          />
          {fieldErrors.agents ? (
            <p id={ids.agentsError} className={"br-error-text"} role={"alert"}>
              {fieldErrors.agents}
            </p>
          ) : null}
        </Fragment>
      ) : null}
      <div className={"br-field"} role={"group"} aria-labelledby={ids.project}>
        <span id={ids.project} className={"br-label"}>
          {"项目 "}
          <span className={"br-muted"}>{"（选填）"}</span>
        </span>
        <ProjectPicker
          companyId={companyId}
          value={projectId}
          onChange={setProjectId}
          placeholder={"未关联项目"}
          noneLabel={"未关联项目"}
        />
      </div>
      <div className={"br-field"} role={"group"} aria-labelledby={ids.issue}>
        <span id={ids.issue} className={"br-label"}>
          {"关联任务 "}
          <span className={"br-muted"}>{"（选填）"}</span>
        </span>
        <IssuePicker companyId={companyId} value={issue} onChange={setIssue} />
      </div>
      <div className={"br-field"}>
        <label htmlFor={ids.cap} className={"br-label"}>
          {"发言次数上限"}
        </label>
        <input
          id={ids.cap}
          type={"number"}
          inputMode={"numeric"}
          className={"br-input br-input-narrow"}
          value={cap}
          min={MIN_TURN_CAP}
          max={MAX_TURN_CAP}
          onChange={(event) => setCap(event.target.value)}
        />
        <p className={"br-muted br-small"}>
          {"讨论室中 Agent 的总发言次数上限，范围为 "}
          {MIN_TURN_CAP}
          {" 至 "}
          {MAX_TURN_CAP}
          {"，默认 "}
          {DEFAULT_TURN_CAP}
          {"."}
        </p>
      </div>
      {submitError ? (
        <ErrorNotice title={"讨论室创建失败"} error={submitError} />
      ) : null}
      <div className={"br-footer"}>
        <a
          {...navigation.linkProps(boardroomPaths.list())}
          className={"br-btn"}
        >
          {"取消"}
        </a>
        <button
          type={"submit"}
          className={"br-btn br-btn-primary"}
          disabled={submitting}
          aria-busy={submitting || void 0}
        >
          {submitting ? "正在创建…" : "创建讨论室"}
        </button>
      </div>
    </form>
  );
}
export { CreateRoomPage };
