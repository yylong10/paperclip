import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { LocalQuotaBoard, LocalQuotaAccount } from "@paperclipai/shared";

const run = promisify(execFile);
const configSchema = z.object({ companyId: z.string().uuid(), ownerUserId: z.string().min(1), accounts: z.array(z.object({
  id: z.string().min(1), label: z.string().min(1), agentIds: z.array(z.string().uuid()),
  command: z.string().min(1), args: z.array(z.string()),
})).max(10) });
export const quotaObservationSchema = z.object({
  status: z.enum(["ok", "unknown", "error"]), source: z.string().max(200), note: z.string().max(1000),
  checkedAt: z.string().datetime(), windows: z.array(z.object({
    label: z.string().max(200), remainingPercent: z.number().finite().min(0).max(100).nullable(),
    resetsAt: z.string().datetime().nullable(), value: z.string().max(200).nullable(),
  })).max(50),
});
const cache = new Map<string, { until: number; result: Promise<LocalQuotaAccount> }>();

/** Optional deployment-owned collectors. Never accepts paths/commands from HTTP. */
export async function localQuotaBoard(companyId: string, userId: string, agents: { id: string; name: string }[], refresh = false): Promise<LocalQuotaBoard> {
  const file = process.env.PAPERCLIP_LOCAL_QUOTA_CONFIG;
  if (!file) return { accounts: [] };
  const raw = await fs.readFile(file, "utf8");
  const config = configSchema.parse(JSON.parse(raw));
  if (config.companyId !== companyId || config.ownerUserId !== userId) return { accounts: [] };
  const accounts = await Promise.all(config.accounts.map(async account => {
    const key = JSON.stringify([companyId, userId, raw, account.id]);
    let entry = cache.get(key);
    if (refresh || !entry || entry.until <= Date.now()) {
      // Bound the cache; no timers or background provider polling.
      for (const [k, v] of cache) if (v.until <= Date.now()) cache.delete(k);
      const result = (async (): Promise<LocalQuotaAccount> => {
        const base = { id: account.id, label: account.label, roles: [] as string[] };
        try {
          const { stdout } = await run(account.command, account.args, { timeout: 30000, maxBuffer: 262144, windowsHide: true, shell: false });
          return { ...base, ...quotaObservationSchema.parse(JSON.parse(stdout)) };
        } catch {
          return { ...base, status: "error", source: "本机额度读取器", windows: [], checkedAt: new Date().toISOString(), note: "额度读取失败，请确认官方客户端已登录后重试；不代表额度为零。" };
        }
      })();
      entry = { until: Date.now() + 15 * 60000, result }; cache.set(key, entry);
    }
    const value = await entry.result;
    return { ...value, roles: agents.filter(a => account.agentIds.includes(a.id)).map(a => a.name) };
  }));
  return { accounts };
}
