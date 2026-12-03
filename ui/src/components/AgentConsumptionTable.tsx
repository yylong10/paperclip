import { Fragment, useState } from "react";
import type { CostByAgent, CostByAgentModel } from "@paperclipai/shared";
import { AgentIdentity } from "./AgentIdentity";
import { Link } from "@/lib/router";
import { Button } from "./ui/button";
import { formatTokens, providerDisplayName, billingTypeDisplayName } from "@/lib/utils";

type Sort = "input" | "output" | "cached" | "runs" | "cost";
function amount(row: CostByAgent | CostByAgentModel) {
  const cents = Number(row.costCentsExact ?? row.costCents);
  return `US$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
}
function Charge({ row, subscription = false }: { row: CostByAgent | CostByAgentModel; subscription?: boolean }) {
  const unpriced = row.unpricedEventCount ?? 0;
  const onlyUnknown = row.eventCount > 0 && unpriced === row.eventCount;
  return <div className="space-y-1 text-right">
    <span className="font-mono tabular-nums">{subscription ? "订阅" : onlyUnknown || !row.eventCount ? "未取得" : amount(row)}</span>
    {!subscription && row.estimatedEventCount > 0 && <div className="text-xs text-muted-foreground">{row.estimatedEventCount === row.eventCount ? "估算" : "含估算"}</div>}
    {!subscription && row.eventCount > unpriced && row.estimatedEventCount === 0 && <div className="text-xs text-muted-foreground">已记录费用</div>}
    {!subscription && unpriced > 0 && <div className="text-xs text-muted-foreground">{unpriced} 条费用未取得</div>}
  </div>;
}
export function AgentConsumptionTable({ rows, models }: { rows: CostByAgent[]; models: CostByAgentModel[] }) {
  const [sort, setSort] = useState<Sort>("input");
  const [descending, setDescending] = useState(true);
  const [showTerminated, setShowTerminated] = useState(false);
  const [missingOnly, setMissingOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<string | null>>(new Set());
  const value = (r: CostByAgent) => sort === "input" ? r.inputTokens + r.cachedInputTokens : sort === "output" ? r.outputTokens : sort === "cached" ? r.cachedInputTokens : sort === "runs" ? r.apiRunCount + r.subscriptionRunCount : Number(r.costCentsExact ?? r.costCents);
  const visible = rows.filter(r => (showTerminated || r.agentStatus !== "terminated") && (!missingOnly || r.unpricedEventCount > 0)).sort((a,b) => (descending ? -1 : 1) * (value(a)-value(b)));
  const changeSort = (key: Sort) => { if (sort === key) setDescending(!descending); else { setSort(key); setDescending(true); } };
  const header = (key: Sort, label: string) => <th scope="col" aria-sort={sort === key ? descending ? "descending" : "ascending" : "none"} className="px-3 py-3 text-right font-medium"><button className="whitespace-nowrap hover:text-foreground" onClick={() => changeSort(key)}>{label}{sort === key ? descending ? " ↓" : " ↑" : ""}</button></th>;
  function group(groupRows: CostByAgent[], label: string) {
    if (!groupRows.length) return null;
    return <Fragment key={label}><tr className="bg-muted/30"><th colSpan={7} scope="colgroup" className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">{label}</th></tr>{groupRows.map(row => {
      const detail = models.filter(m => m.agentId === row.agentId);
      const count = new Set(detail.map(m => `${m.provider}:${m.model}`)).size;
      const opened = expanded.has(row.agentId);
      const subscription = detail.length > 0 && detail.every(m => m.billingType === "subscription_included");
      const runs = row.apiRunCount + row.subscriptionRunCount;
      return <Fragment key={row.agentId ?? "services"}>
        <tr className="border-b border-border hover:bg-muted/30">
          <td className="px-3 py-3"><div className="flex items-center gap-2"><button aria-label={`${opened ? "收起" : "展开"}${row.agentName ?? "系统服务"}模型明细`} aria-expanded={opened} disabled={!detail.length} className="w-4 shrink-0 text-muted-foreground disabled:opacity-30" onClick={() => setExpanded(old => { const next = new Set(old); if(next.has(row.agentId)) next.delete(row.agentId); else next.add(row.agentId); return next; })}>{opened ? "⌄" : "›"}</button>{row.agentId ? <AgentIdentity agent={{id:row.agentId,name:row.agentName ?? row.agentId,appearance:row.agentAppearance}} size="sm" /> : <span>Paperclip 服务</span>}{row.agentStatus === "terminated" && <span className="text-xs text-muted-foreground">已终止</span>}</div></td>
          <td className="px-3 py-3 text-xs text-muted-foreground">{count ? `${count} 个模型` : "未取得"}</td>
          <td className="px-3 py-3 text-right font-mono tabular-nums" title="已归类为按量或订阅的运行数；不以费用记录数代替">{runs || "—"}</td>
          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatTokens(row.inputTokens + row.cachedInputTokens)}</td>
          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatTokens(row.cachedInputTokens)}</td>
          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatTokens(row.outputTokens)}</td>
          <td className="px-3 py-3"><Charge row={row} subscription={subscription}/>{row.subscriptionRunCount > 0 && <p className="mt-1 text-right text-xs text-muted-foreground">{row.subscriptionRunCount} 次订阅运行</p>}</td>
        </tr>
        {opened && detail.map(m => <tr key={`${m.provider}:${m.biller}:${m.model}:${m.billingType}`} className="border-b border-border bg-muted/20 text-xs">
          <td className="py-3 pl-9 pr-3"><div className="font-mono break-all">{m.model || "模型未知"}</div><div className="mt-1 text-muted-foreground">{providerDisplayName(m.provider)} · {billingTypeDisplayName(m.billingType)}</div>{row.agentId && <Link to={`/agents/${row.agentId}/runs`} className="mt-1 inline-block text-muted-foreground underline underline-offset-2">查看运行记录</Link>}</td>
          <td className="break-words px-3 py-3 text-muted-foreground">计费方：{providerDisplayName(m.biller)}</td>
          <td className="px-3 py-3 text-right text-muted-foreground" title="费用事件不是运行次数">—<div>{m.eventCount} 条费用记录</div></td>
          <td className="px-3 py-3 text-right font-mono">{formatTokens(m.inputTokens + m.cachedInputTokens)}</td><td className="px-3 py-3 text-right font-mono">{formatTokens(m.cachedInputTokens)}</td><td className="px-3 py-3 text-right font-mono">{formatTokens(m.outputTokens)}</td>
          <td className="px-3 py-3"><Charge row={m} subscription={m.billingType === "subscription_included"}/></td>
        </tr>)}
      </Fragment>;
    })}</Fragment>;
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">缓存已包含于输入；订阅用量不折算金额。</p><div className="flex items-center gap-3"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showTerminated} onChange={e=>setShowTerminated(e.target.checked)}/>显示已终止</label><Button variant={missingOnly ? "secondary" : "ghost"} size="sm" onClick={()=>setMissingOnly(!missingOnly)}>仅看费用缺失</Button></div></div>
    <div className="overflow-x-auto"><table className="w-full min-w-3xl table-fixed text-sm"><colgroup>{[24, 16, 10, 12, 12, 10, 16].map((width, i) => <col key={i} style={{ width: `${width}%` }} />)}</colgroup><thead className="border-b border-border text-xs text-muted-foreground"><tr><th scope="col" className="px-3 py-3 text-left font-medium">Agent / 模型</th><th scope="col" className="px-3 py-3 text-left font-medium">模型 / 计费方</th>{header("runs","运行次数")}{header("input","输入 Token")}{header("cached","缓存 Token")}{header("output","输出 Token")}{header("cost","按量费用")}</tr></thead><tbody>{group(visible.filter(r=>r.agentId),"Agent")}{group(visible.filter(r=>!r.agentId),"系统服务")}{visible.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">当前筛选下没有记录</td></tr>}</tbody></table></div>
  </div>;
}
