import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateCodexCredentialReadiness, resolveManagedCodexHomeDir, seedManagedCodexHome } from "./codex-home.js";

describe("dedicated account homes without Windows symlink privileges", () => {
  let root: string;
  let shared: string;
  let target: string;
  let env: NodeJS.ProcessEnv;
  const account = JSON.stringify({ tokens: { account_id: "synthetic-account", access_token: "synthetic-access", refresh_token: "synthetic-refresh" } });
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "paperclip-dedicated-account-"));
    shared = path.join(root, "shared");
    env = { CODEX_HOME: shared, PAPERCLIP_HOME: path.join(root, "paperclip"), PAPERCLIP_INSTANCE_ID: "default" };
    target = resolveManagedCodexHomeDir(env, "company-test");
    await fs.mkdir(shared, { recursive: true });
    await fs.writeFile(path.join(shared, "auth.json"), account);
    await fs.writeFile(path.join(shared, "config.toml"), '[mcp_servers.personal]\ncommand="private-tool"\n');
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });

  it("does not import host auth or config into a new home", async () => {
    const link = vi.spyOn(fs, "symlink");
    await seedManagedCodexHome(target, env, async () => {});
    expect(link).not.toHaveBeenCalled();
    await expect(fs.access(path.join(target, "auth.json"))).rejects.toThrow();
    await expect(fs.access(path.join(target, "config.toml"))).rejects.toThrow();
  });

  it("does not report a host login as a ready dedicated account", async () => {
    const result = await evaluateCodexCredentialReadiness({ env, companyId: "company-test", configuredCodexHome: null, configuredApiKey: null });
    expect(result.ready).toBe(false);
  });

  it("preserves direct login and reports the dedicated home ready", async () => {
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(target, "auth.json"), account);
    await seedManagedCodexHome(target, env, async () => {});
    expect(await fs.readFile(path.join(target, "auth.json"), "utf8")).toBe(account);
    expect((await fs.lstat(path.join(target, "auth.json"))).isSymbolicLink()).toBe(false);
    const result = await evaluateCodexCredentialReadiness({ env, companyId: "company-test", configuredCodexHome: null, configuredApiKey: null });
    expect(result.ready).toBe(true);
  });

  it("keeps explicit API authentication independent of the host login", async () => {
    await seedManagedCodexHome(target, env, async () => {}, { apiKey: "synthetic-api-key" });
    expect(JSON.parse(await fs.readFile(path.join(target, "auth.json"), "utf8"))).toEqual({ OPENAI_API_KEY: "synthetic-api-key" });
  });

  it("allows configuration import independently of credential inheritance", async () => {
    await seedManagedCodexHome(target, { ...env, PAPERCLIP_CODEX_INHERIT_SHARED_CONFIG: "1" }, async () => {});
    expect(await fs.readFile(path.join(target, "config.toml"), "utf8")).toContain("mcp_servers.personal");
    await expect(fs.access(path.join(target, "auth.json"))).rejects.toThrow();
  });
});
