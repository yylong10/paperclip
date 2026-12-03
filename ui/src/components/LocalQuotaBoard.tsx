import { useEffect, useRef, useState } from "react";
import { Link } from "@/lib/router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import type { LocalQuotaBoard as Board, LocalQuotaAccount } from "@paperclipai/shared";
import { api } from "@/api/client";
import { aiConnectionsApi } from "@/api/ai-connections";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";

import { AdapterMark } from "@/components/AdapterMark";

import { formatDateTime, formatNumber } from "@/lib/utils";

const titles: Record<string, string> = { codex: "Codex", agy: "Antigravity", deepseek: "DeepSeek" };
const money = (n: number) => `US$${formatNumber(n, { maximumFractionDigits: 6 })}`;

function resetLabel(value: string | null, now: number) {
  if (!value || !Number.isFinite(Date.parse(value))) return "重置时间未提供";
  const minutes = Math.ceil((Date.parse(value) - now) / 60000);
  if (minutes <= 0) return "已到重置时间，请刷新";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const rest = minutes % 60;
  return `距重置 ${days ? `${days} 天 ` : ""}${hours ? `${hours} 小时 ` : ""}${!days && rest ? `${rest} 分钟` : ""}`.trim();
}

function QuotaRing({ window: w, now }: { window: LocalQuotaAccount["windows"][number]; now: number }) {
  const percent = Math.min(100, Math.max(0, w.remainingPercent ?? 0));
  const color = percent <= 10 ? "var(--destructive)" : w.label.startsWith("Gemini") ? "var(--quota-gemini)" : w.label.startsWith("Claude") ? "var(--quota-claude)" : "var(--quota-codex)";
  return <div className="flex min-w-0 flex-col items-center gap-2 text-center">
    <div className="relative h-24 w-24 shrink-0" role="meter" aria-label={`${w.label}剩余额度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <svg viewBox="0 0 96 96" className="block h-full w-full overflow-visible" shapeRendering="geometricPrecision" aria-hidden="true">
        <circle cx="48" cy="48" r="42" fill="none" stroke="var(--quota-track)" strokeWidth="3" />
        {percent > 0 && <circle cx="48" cy="48" r="42" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" pathLength="100" strokeDasharray={`${percent} 100`} transform="rotate(-90 48 48)" />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="font-mono text-xl font-medium tracking-tight tabular-nums">{formatNumber(percent, { maximumFractionDigits: 1 })}<span className="text-xs font-normal">%</span></span><span className="text-xs text-muted-foreground">剩余</span></div>
    </div>
    <span className="text-xs font-medium">{w.label.replace(/^(Gemini|Claude \/ 第三方模型) · /, "")}</span>
    <span className="text-xs leading-relaxed text-muted-foreground" title={w.resetsAt ? formatDateTime(w.resetsAt) : undefined}>{resetLabel(w.resetsAt, now)}</span>
  </div>;
}

export function LocalQuotaBoard({ companyId, compact = false }: { companyId: string; compact?: boolean }) {
  const forceRefresh = useRef(false);
  const [now, setNow] = useState(Date.now);
  // Tick only the local countdown; never query a provider on this timer.
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer); }, []);
  const query = useQuery({ queryKey: ["local-quota-board", companyId],
    queryFn: () => { const refresh = forceRefresh.current; forceRefresh.current = false; return api.get<Board>(`/companies/${companyId}/costs/local-quota${refresh ? "?refresh=true" : ""}`); },
    staleTime: 15 * 60000, gcTime: 30 * 60000, retry: false, refetchOnWindowFocus: false,
  });
  const routerQuery = useQuery({ queryKey: ["quota-openrouter", companyId],
    queryFn: async (): Promise<LocalQuotaAccount[]> => {
      const list = await aiConnectionsApi.list(companyId);
      return Promise.all(list.connections.filter(c => c.provider === "openrouter" && !c.routing).map(async (c): Promise<LocalQuotaAccount> => {
        const base = { id: `openrouter-${c.id}`, label: c.name, roles: ["Jev 决策模型"], source: "OpenRouter · API 密钥用量", checkedAt: new Date().toISOString() };
        try {
          const usage = await aiConnectionsApi.probeUsage(companyId, c.id, c.grantId);
          const cap = usage.limits.find(l => l.id === "key_credits");
          const windows: LocalQuotaAccount["windows"] = [];
          if (usage.status === "ok" && cap) {
            windows.push({ label: "密钥剩余额度", remainingPercent: cap.remainingPercent, resetsAt: cap.resetsAt,
              value: cap.remaining !== null ? money(cap.remaining) : cap.limit === null ? "未设消费上限" : "未知" });
            if (cap.used !== null) windows.push({ label: cap.limit === null ? "密钥累计消费" : "额度周期已用", remainingPercent: null, resetsAt: null, value: money(cap.used) });
            const funds = usage.limits.find(l => l.id === "account_balance");
            windows.unshift({ label: "账户余额", remainingPercent: null, resetsAt: null, value: funds?.remaining != null ? money(funds.remaining) : "未读取" });
          }
          return { ...base, checkedAt: usage.checkedAt, status: usage.status === "ok" ? "ok" : "error", windows,
            note: "Jev 与其他调用共用此密钥额度；未设限不代表余额无限。账户余额仅在官方接口允许当前密钥读取时显示。" } as LocalQuotaAccount;
        } catch { return { ...base, status: "error", windows: [], note: "连接额度暂时不可用，请在连接设置检查后重试。" }; }
      }));
    }, staleTime: 15 * 60000, gcTime: 30 * 60000, retry: false, refetchOnWindowFocus: false,
  });
  const accounts = [...(query.data?.accounts ?? []), ...(routerQuery.data ?? [])].flatMap(account => {
    if (account.id !== "agy" || !account.windows.length) return [account];
    const gemini = account.windows.filter(w => w.label.startsWith("Gemini"));
    const claude = account.windows.filter(w => w.label.startsWith("Claude"));
    const other = account.windows.filter(w => !w.label.startsWith("Gemini") && !w.label.startsWith("Claude"));
    return [
      ...(gemini.length ? [{ ...account, id: "agy-gemini", label: "Gemini", windows: gemini }] : []),
      ...(claude.length ? [{ ...account, id: "agy-claude", label: "Claude", windows: claude }] : []),
      ...(other.length ? [{ ...account, windows: other }] : []),
    ];
  });
  const fetching = query.isFetching || routerQuery.isFetching;
  return <section className="space-y-4" aria-label="额度看板">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight">{compact ? "账号额度" : "账号额度看板"}</h2>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" disabled={fetching} onClick={() => { forceRefresh.current = true; void query.refetch(); void routerQuery.refetch(); }}>
          <RefreshCw className={`h-3.5 w-3.5 ${fetching ? "animate-spin" : ""}`} />{fetching ? "读取中" : "刷新"}
        </Button>
        {compact && <Link to="/costs?tab=quota" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">完整看板<ArrowUpRight className="h-3.5 w-3.5" /></Link>}
      </div>
    </div>
    {(query.isError || routerQuery.isError) && <p role="alert" className="text-sm text-destructive">部分额度未能更新。已有数据为上次读取结果，请核对更新时间。</p>}
    {(query.isPending || routerQuery.isPending) && accounts.length === 0 && <p role="status" className="text-sm text-muted-foreground">正在读取账号额度…</p>}
    <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
      {accounts.map(account => {
        const adapter = account.id === "codex" ? "codex_local" : account.id === "agy-gemini" ? "gemini_local" : account.id === "agy-claude" ? "claude_local" : "antigravity_runtime";
        const wallet = account.id === "deepseek" || account.id.startsWith("openrouter-");
        const mainBalance = account.windows.find(w => w.label === (account.id === "deepseek" ? "充值余额" : "账户余额"));
        const balanceValue = mainBalance?.value;
        const numericBalance = balanceValue ? Number(balanceValue.replace(/^(CNY |USD |US\$)/, "").replace(/,/g, "")) : NaN;
        return <Card key={account.id} className={`min-w-0 max-w-xs flex-1 gap-4 rounded-none border-0 border-t bg-transparent py-4 shadow-none ${account.id === "codex" ? "basis-32" : wallet ? "basis-48" : "basis-56"}`}>
          <CardHeader className="gap-1 px-0">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold"><span className="flex h-7 w-7 items-center justify-center rounded-md bg-muted text-muted-foreground">{account.id === "deepseek" ? <img src="/brands/deepseek.ico" alt="" className="h-5 w-5 object-contain" /> : account.id.startsWith("openrouter-") ? <><img src="/brands/apps/openrouter.svg" alt="" className="h-5 w-5 object-contain dark:hidden" /><img src="/brands/apps/openrouter-dark.svg" alt="" className="hidden h-5 w-5 object-contain dark:block" /></> : <AdapterMark type={adapter} className="h-5 w-5" />}</span>{titles[account.id] ?? account.label}</CardTitle>
            <CardDescription className="text-xs">{account.id.startsWith("openrouter-") ? "Jev · 按量计费" : account.id === "deepseek" ? "账户钱包" : account.id.startsWith("agy") ? "Antigravity" : "订阅额度"}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4 px-0">
            <div className="flex-1 space-y-3">
              {account.status !== "ok" && <p role="status" className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{account.status === "error" ? "暂时无法读取，请刷新重试" : "额度未知"}</p>}
              {wallet && mainBalance && <div className="space-y-1 pb-2">
                <p className="text-xs text-muted-foreground">{mainBalance.label}</p>
                <p className="font-mono text-xl font-medium tracking-tight tabular-nums" title={balanceValue ?? undefined}>{Number.isFinite(numericBalance) ? `${balanceValue?.startsWith("CNY") ? "¥" : "$"}${formatNumber(numericBalance, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : balanceValue ?? "未知"}</p>
              </div>}
              {account.windows.some(w => w.remainingPercent !== null) && <div className="flex flex-wrap gap-x-6 gap-y-5">
                {account.windows.filter(w => w.remainingPercent !== null).map((w, i) => <QuotaRing key={`${w.label}-${i}`} window={w} now={now} />)}
              </div>}
              {account.windows.filter(w => w.remainingPercent === null && (!wallet || w !== mainBalance) && (!compact || w.label !== "模型使用额度")).map((w, i) => <div key={`${w.label}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-xs text-muted-foreground">{w.label}</span>
                <span className={w.value?.match(/^(CNY|USD|US\$)/) ? "font-mono text-sm font-medium tracking-tight tabular-nums" : "text-sm font-medium"} title={w.value ?? undefined}>{compact && w.value?.startsWith("CNY ") ? `¥${formatNumber(Number(w.value.slice(4).replace(/,/g, "")), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : w.value ?? "未知"}</span>
                {w.resetsAt && <span className="w-full text-xs text-muted-foreground" title={formatDateTime(w.resetsAt)}>{resetLabel(w.resetsAt, now)}</span>}
              </div>)}
            </div>
            {!compact && <div className="space-y-2 text-xs leading-relaxed text-muted-foreground"><p>使用角色：{account.roles.join("、") || "暂无"}</p><p>{account.note}</p><p>来源：{account.source}</p></div>}
            <p className="text-xs text-muted-foreground" title={formatDateTime(account.checkedAt)}>更新于 <span className="tabular-nums">{formatDateTime(account.checkedAt)}</span></p>
          </CardContent>
        </Card>;
      })}
    </div>
  </section>;
}
