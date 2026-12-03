import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { root, hostRoot } from "./toolchain.mjs";

export function fingerprint() {
  const files = [];
  function walk(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name);
      if (fs.statSync(file).isDirectory()) walk(file);
      else files.push(file);
    }
  }
  for (const dir of ["src", "scripts", "migrations"])
    walk(path.join(root, dir));
  for (const name of fs.readdirSync(root).sort())
    if (
      /\.(mjs|json)$/.test(name) &&
      !/(results|statements|verification)\.json$/.test(name)
    )
      files.push(path.join(root, name));
  const nativeFiles = ["packages/plugins/sdk/src/worker-rpc-host.ts", "packages/plugins/sdk/src/types.ts", "packages/plugins/sdk/src/protocol.ts", "packages/shared/src/validators/issue.ts", "server/src/services/collaboration-plan-contract.ts", "server/src/services/issues.ts", "server/src/routes/issues.ts", "server/src/services/plugin-host-services.ts", "server/src/services/heartbeat/environment-selection.ts"];
  const hash = createHash("sha256");
  if (fs.existsSync(path.join(root, "task-bridge-check.mjs"))) {
    hash.update("native-task-bridge\0");
    hash.update(fs.readFileSync(path.join(hostRoot, "_local-run/task-bridge.mjs")));
  }
  for (const name of nativeFiles) { hash.update(name); hash.update(fs.readFileSync(path.join(hostRoot, name))); }
  for (const file of files.sort()) {
    hash.update(path.relative(root, file).replaceAll("\\", "/"));
    hash.update("\0");
    hash.update(fs.readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}
