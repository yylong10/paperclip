import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { localQuotaBoard, quotaObservationSchema } from "./local-quota.js";
const dirs: string[] = [];
const old = process.env.PAPERCLIP_LOCAL_QUOTA_CONFIG;
afterEach(async () => { if (old === undefined) delete process.env.PAPERCLIP_LOCAL_QUOTA_CONFIG; else process.env.PAPERCLIP_LOCAL_QUOTA_CONFIG = old; await Promise.all(dirs.splice(0).map(d => fs.rm(d, { recursive: true, force: true }))); });
const company = "11111111-1111-4111-8111-111111111111";
const agent = "22222222-2222-4222-8222-222222222222";
const observation = { status: "ok", source: "test", note: "verified", checkedAt: "2026-12-02T00:00:00.000Z", windows: [{ label: "weekly", remainingPercent: 0, resetsAt: null, value: null }] };
async function config(script: string) { const dir = await fs.mkdtemp(path.join(os.tmpdir(), "paperclip-quota-")); dirs.push(dir); const file = path.join(dir, "config.json"); await fs.writeFile(file, JSON.stringify({ companyId: company, ownerUserId: "owner", accounts: [{ id: "one", label: "Account", agentIds: [agent], command: process.execPath, args: ["-e", script] }] })); process.env.PAPERCLIP_LOCAL_QUOTA_CONFIG = file; return dir; }
describe("local quota board", () => {
  it("does not execute collectors for another company or user", async () => {
    await config("throw Error('must not execute')");
    expect(await localQuotaBoard(company, "other", [])).toEqual({ accounts: [] });
    expect(await localQuotaBoard(agent, "owner", [])).toEqual({ accounts: [] });
  });
  it("reads and caches official observations without changing zero into unknown", async () => {
    await config(`console.log(${JSON.stringify(JSON.stringify(observation))})`);
    const result = await localQuotaBoard(company, "owner", [{ id: agent, name: "秘书" }]);
    expect(result.accounts[0]).toMatchObject({ status: "ok", roles: ["秘书"], windows: [{ remainingPercent: 0 }] });
    const again = await localQuotaBoard(company, "owner", [{ id: agent, name: "新名称" }]);
    expect(again.accounts[0].checkedAt).toBe(result.accounts[0].checkedAt);
    expect(again.accounts[0].roles).toEqual(["新名称"]);
  });
  it("does not leak child errors and does not report failures as zero balance", async () => {
    await config("process.stderr.write('sensitive-token'); process.exit(1)");
    const result = await localQuotaBoard(company, "owner", []);
    expect(result.accounts[0].status).toBe("error"); expect(result.accounts[0].windows).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("sensitive-token");
  });
  it("rejects invalid percentages and strips unknown credential fields", () => {
    expect(quotaObservationSchema.safeParse({ ...observation, windows: [{ ...observation.windows[0], remainingPercent: 101 }] }).success).toBe(false);
    expect(quotaObservationSchema.parse({ ...observation, token: "secret" })).not.toHaveProperty("token");
  });
});
