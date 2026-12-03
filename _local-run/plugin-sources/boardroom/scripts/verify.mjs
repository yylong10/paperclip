import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { root } from "./toolchain.mjs";
import { fingerprint } from "./fingerprint.mjs";

// Fail fast: stale successful reports never authorize deployment.
const report = path.join(root, "verification.json");
fs.writeFileSync(
  report,
  JSON.stringify({ passed: false, startedAt: new Date().toISOString() }),
);
const checks = [
  "scripts/typecheck.mjs",
  "build.mjs",
  "scripts/check-architecture.mjs",
  "check.mjs",
  "task-execution-check.mjs",
  "task-bridge-check.mjs",
  "work-events-check.mjs",
  "routing-database-check.mjs",
  "memory-database-check.mjs",
  "controls-database-check.mjs",
  "workflow-database-check.mjs",
  "host-sql-check.mjs",
  "browser-check.mjs",
  "controls-browser-check.mjs",
  "workflow-browser-check.mjs",
  "task-execution-browser-check.mjs",
];
for (const file of checks) {
  console.log("\n检查：" + file);
  const result = spawnSync(process.execPath, [path.join(root, file)], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const result = {
  passed: true,
  at: new Date().toISOString(),
  sourceFingerprint: fingerprint(),
  checks,
  noModelCalls: true,
};
fs.writeFileSync(report, JSON.stringify(result, null, 2));
console.log("全部检查通过。");
