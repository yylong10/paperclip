import type { TurnCost as TurnCostFigures } from "../../api/types.js";
// Maintained UI source. Build directly; do not patch compiled output.
import { formatSpend, formatTokens } from "../cost-format.js";
function TurnCost({ cost }: { cost: TurnCostFigures }) {
  return (
    <span className={"br-turn-cost br-muted br-small"} data-turn-cost={true}>
      {formatSpend(cost.costCents, cost.subscriptionBilled)}
      {cost.events > 0 ? ` \xB7 ${formatTokens(cost)}` : ""}
    </span>
  );
}
export { TurnCost };
