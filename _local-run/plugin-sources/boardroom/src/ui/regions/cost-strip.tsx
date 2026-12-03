import type { AgentCost, RoomCostsResponse } from "../../api/types.js";
import { type CapState } from "../cost-format.js";
import { type RegionProps } from "./frame.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { useBoardroomClient } from "../api.js";
import { useAsyncResource } from "../hooks.js";
import { RegionFrame } from "./frame.js";
import { ErrorNotice } from "../components/ErrorNotice.js";
import {
  capState,
  formatSpend,
  formatTokens,
  formatTokensShort,
  formatOutcomes,
  formatCents,
} from "../cost-format.js";
import { shortId } from "../format.js";
import { Spinner } from "@paperclipai/plugin-sdk/ui";
import { Fragment } from "react/jsx-runtime";
var CAP_TEXT: Record<CapState, string | null> = {
  ok: null,
  warning: "已使用至少 80% 的发言次数，达到上限后将停止新轮次。",
  reached: "发言次数已达上限，提高上限后才能开始新轮次。",
};
function CostStripRegion({ companyId, detail, refreshKey }: RegionProps) {
  const roomId = detail.room.id;
  const client = useBoardroomClient(companyId);
  const costs = useAsyncResource(
    () => client.getCosts(roomId),
    [client, roomId],
    refreshKey,
  );
  return (
    <RegionFrame region={"cost"} title={"用量与费用"}>
      {costs.loading ? (
        <p className={"br-row"} aria-live={"polite"}>
          <Spinner size={"sm"} label={"正在加载用量"} />
          <span className={"br-muted"}>{"正在加载用量…"}</span>
        </p>
      ) : costs.data ? (
        <Fragment>
          {costs.error ? (
            <ErrorNotice
              title={"用量刷新失败"}
              error={costs.error}
              onRetry={costs.reload}
            />
          ) : null}
          <CostStrip costs={costs.data} />
          <AgentCostPanel agents={costs.data.agents} />
        </Fragment>
      ) : (
        <ErrorNotice
          title={"用量加载失败"}
          error={costs.error ?? new Error("未能加载用量。")}
          onRetry={costs.reload}
        />
      )}
    </RegionFrame>
  );
}
function CostStrip({ costs }: { costs: RoomCostsResponse }) {
  const state = capState(costs.turnsUsed, costs.maxTotalTurns);
  const message = CAP_TEXT[state];
  return (
    <div
      className={"br-stack"}
      data-testid={"cost-strip"}
      data-cap-state={state}
    >
      <dl className={"br-meta"}>
        <dt>{"费用"}</dt>
        <dd data-cost-field={"spend"}>
          {formatSpend(costs.costCents, costs.subscriptionBilled)}
        </dd>
        <dt>{"Token 用量"}</dt>
        <dd data-cost-field={"tokens"}>{formatTokens(costs)}</dd>
        <dt>{"执行次数"}</dt>
        <dd data-cost-field={"runs"}>{costs.runCount}</dd>
        <dt>{"已用发言次数"}</dt>
        <dd data-cost-field={"turns"}>
          {costs.turnsUsed}
          {" / "}
          {costs.maxTotalTurns}
        </dd>
      </dl>
      {message ? (
        <p
          className={
            state === "reached"
              ? "br-notice br-notice-error"
              : "br-notice br-notice-warn"
          }
          role={"status"}
          data-testid={"cap-notice"}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
function AgentCostPanel({ agents }: { agents: AgentCost[] }) {
  if (agents.length === 0)
    return <p className={"br-muted"}>{"本讨论室尚无 Agent 发言。"}</p>;
  return (
    <table
      className={"br-table br-cost-table"}
      aria-label={"各 Agent 用量与费用"}
    >
      <thead>
        <tr>
          <th scope={"col"}>{"Agent"}</th>
          <th scope={"col"} className={"br-num br-cost-spend"}>
            {"费用"}
          </th>
        </tr>
      </thead>
      <tbody>
        {agents.map((agent) => {
          const name =
            agent.agentName ?? `已移除的 Agent（${shortId(agent.agentId)}）`;
          const zeroSubscription =
            agent.subscriptionBilled && agent.costCents === 0;
          return (
            <tr
              data-agent-id={agent.agentId}
              data-active-participant={
                agent.isActiveParticipant ? "true" : "false"
              }
              key={agent.agentId}
            >
              <td>
                <span
                  className={"br-truncate"}
                  title={
                    agent.isActiveParticipant ? name : `${name}（已退出讨论室）`
                  }
                >
                  {name}
                </span>
                {agent.isActiveParticipant ? null : (
                  <span className={"br-cost-line br-muted br-small"}>
                    {"已退出讨论室"}
                  </span>
                )}
                <span
                  className={"br-cost-line br-muted br-small"}
                  data-cost-field={"tokens"}
                  title={formatTokens(agent)}
                >
                  {formatTokensShort(agent)}
                </span>
                <span
                  className={"br-cost-line br-muted br-small"}
                  data-cost-field={"outcomes"}
                >
                  {formatOutcomes(agent.outcomes)}
                </span>
              </td>
              <td className={"br-num"} data-cost-field={"spend"}>
                {zeroSubscription ? (
                  <Fragment>
                    {"$0 "}
                    <span className={"br-cost-line br-muted br-small"}>
                      {"（订阅）"}
                    </span>
                  </Fragment>
                ) : (
                  formatCents(agent.costCents)
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
export { CAP_TEXT, CostStripRegion, CostStrip, AgentCostPanel };
