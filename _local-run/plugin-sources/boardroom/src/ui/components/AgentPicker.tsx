import type { HostAgent } from "../api.js";

/**
 * Pick 1 to 8 of the company's agents, in speaking order (the order they are ticked). The ninth pick
 * is refused and the reason stays visible.
 */
// Maintained UI source. Build directly; do not patch compiled output.
import { MAX_PARTICIPANTS } from "../limits.js";
import { boardroomRoleZh } from "../localization.js";
import { useId } from "react";
function AgentPicker({
  agents,
  selected,
  onChange,
  limit = MAX_PARTICIPANTS,
  invalid,
  describedBy,
}: {
  agents: HostAgent[];
  selected: string[];
  onChange: (agentIds: string[]) => void;
  limit?: number;
  invalid?: boolean;
  describedBy?: string;
}) {
  const limitId = useId();
  const atLimit = selected.length >= limit;
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  function toggle(agentId: string, checked: boolean) {
    if (!checked) {
      onChange(selected.filter((id) => id !== agentId));
    } else if (!selected.includes(agentId) && selected.length < limit) {
      onChange([...selected, agentId]);
    }
  }
  return (
    <fieldset
      className={"br-picked"}
      aria-invalid={invalid ? true : void 0}
      aria-describedby={[limitId, describedBy].filter(Boolean).join(" ")}
    >
      <legend className={"br-label"}>{"Agent"}</legend>
      <p
        id={limitId}
        className={atLimit ? "br-error-text" : "br-muted"}
        role={"status"}
      >
        {selected.length}
        {" / "}
        {limit}
        {" 已选择"}
        {atLimit
          ? `讨论室最多容纳 ${limit} 个 Agent，请先移除成员再添加。`
          : ""}
      </p>
      <ul className={"br-pick-list"}>
        {agents.map((agent) => {
          const checked = selected.includes(agent.id);
          return (
            <li key={agent.id}>
              <label className={"br-pick-item"}>
                <input
                  type={"checkbox"}
                  checked={checked}
                  onChange={(event) => toggle(agent.id, event.target.checked)}
                />
                <span>
                  {agent.name}{" "}
                  <span className={"br-muted"}>
                    {[boardroomRoleZh(agent.role), agent.title]
                      .filter(Boolean)
                      .join(" \xB7 ")}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {selected.length > 0 ? (
        <div>
          <p className={"br-muted br-small"}>{"发言顺序："}</p>
          <ol className={"br-row"} aria-label={"已选 Agent（按顺序）"}>
            {selected.map((agentId, index) => (
              <li className={"br-chip"} key={agentId}>
                <span>
                  {index + 1}
                  {". "}
                  {byId.get(agentId)?.name ?? agentId}
                </span>
                <button
                  type={"button"}
                  onClick={() => toggle(agentId, false)}
                  aria-label={`移除 ${byId.get(agentId)?.name ?? agentId}`}
                >
                  {"\xD7"}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </fieldset>
  );
}
export { AgentPicker };
