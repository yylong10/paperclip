import { describe, it, expect } from "vitest";
import { buildCodexExecArgs } from "./codex-args.js";
describe("explicit permission profile", () => {
 it("keeps the selected filesystem/network profile instead of injecting legacy sandbox settings", () => {
  const {args}=buildCodexExecArgs({dangerouslyBypassApprovalsAndSandbox:false,extraArgs:["-c",'default_permissions="paperclip"']});
  expect(args).toContain('default_permissions="paperclip"');
  expect(args.some(arg=>arg.startsWith("sandbox_mode=")||arg.startsWith("sandbox_workspace_write.network_access="))).toBe(false);
  expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
 });
});


