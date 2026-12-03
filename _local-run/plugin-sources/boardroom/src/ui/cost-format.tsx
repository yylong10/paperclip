import type { CostFigures, OutcomeCounts } from "../api/types.js";

/** At this share of the turn cap (percent) the cost strip warns. */

export type CapState = "ok" | "warning" | "reached";

/** `reached` at or over the cap, `warning` from 80% of it (32 of 40, not 31 of 40), else `ok`. */
// Maintained UI source. Build directly; do not patch compiled output.
var CAP_WARNING_PERCENT = 80;
function capState(turnsUsed: number, maxTotalTurns: number): CapState {
  if (maxTotalTurns > 0 && turnsUsed >= maxTotalTurns) return "reached";
  if (
    maxTotalTurns > 0 &&
    turnsUsed * 100 >= maxTotalTurns * CAP_WARNING_PERCENT
  )
    return "warning";
  return "ok";
}
function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
function formatSpend(cents: number, subscriptionBilled: boolean): string {
  return subscriptionBilled && cents === 0 ? "$0（订阅）" : formatCents(cents);
}
var formatTokenCount = (n: number): string => n.toLocaleString("en-US");
function formatTokens(
  figures: Pick<
    CostFigures,
    "inputTokens" | "cachedInputTokens" | "outputTokens"
  >,
): string {
  const parts = [`${formatTokenCount(figures.inputTokens)} 输入`];
  if (figures.cachedInputTokens > 0)
    parts.push(`${formatTokenCount(figures.cachedInputTokens)} 缓存`);
  parts.push(`${formatTokenCount(figures.outputTokens)} 输出`);
  return parts.join(" \xB7 ");
}
var shortCount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
var formatTokenCountShort = (n: number): string => shortCount.format(n);
function formatTokensShort(
  figures: Pick<
    CostFigures,
    "inputTokens" | "cachedInputTokens" | "outputTokens"
  >,
): string {
  const parts = [`${formatTokenCountShort(figures.inputTokens)} 输入`];
  if (figures.cachedInputTokens > 0)
    parts.push(`${formatTokenCountShort(figures.cachedInputTokens)} 缓存`);
  parts.push(`${formatTokenCountShort(figures.outputTokens)} 输出`);
  return parts.join(" \xB7 ");
}
var OUTCOME_WORDS: ReadonlyArray<[keyof OutcomeCounts, string]> = [
  ["posted", "已回复"],
  ["silent", "未回复"],
  ["failed", "failed"],
  ["skipped", "skipped"],
];
function formatOutcomes(outcomes: OutcomeCounts): string {
  const parts = OUTCOME_WORDS.filter(([key]) => outcomes[key] > 0).map(
    ([key, word]) => `${outcomes[key]} ${word}`,
  );
  return parts.length > 0 ? parts.join(" \xB7 ") : "暂无发言";
}
export {
  CAP_WARNING_PERCENT,
  capState,
  formatCents,
  formatSpend,
  formatTokenCount,
  formatTokens,
  shortCount,
  formatTokenCountShort,
  formatTokensShort,
  OUTCOME_WORDS,
  formatOutcomes,
};
