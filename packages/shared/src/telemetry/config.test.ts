import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveTelemetryConfig } from "./config.js";

describe("local hardened telemetry defaults", () => {
  beforeEach(() => {
    for (const name of ["PAPERCLIP_TELEMETRY_DISABLED", "DO_NOT_TRACK", "CI", "CONTINUOUS_INTEGRATION", "BUILD_NUMBER", "GITHUB_ACTIONS", "GITLAB_CI"]) {
      vi.stubEnv(name, "");
    }
  });
  afterEach(() => vi.unstubAllEnvs());

  it("requires an explicit opt-in", () => {
    expect(resolveTelemetryConfig().enabled).toBe(false);
    expect(resolveTelemetryConfig({ enabled: false }).enabled).toBe(false);
    expect(resolveTelemetryConfig({ enabled: true }).enabled).toBe(true);
  });

  it.each(["PAPERCLIP_TELEMETRY_DISABLED", "DO_NOT_TRACK", "CI"])("keeps %s authoritative over an opt-in", (name) => {
    vi.stubEnv(name, "1");
    expect(resolveTelemetryConfig({ enabled: true }).enabled).toBe(false);
  });
});
