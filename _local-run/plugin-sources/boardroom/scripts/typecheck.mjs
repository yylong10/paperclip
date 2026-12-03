import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { root, hostRoot, hostRequire } from "./toolchain.mjs";
const config = JSON.parse(
  fs.readFileSync(path.join(root, "tsconfig.json"), "utf8"),
);
config.compilerOptions.typeRoots = [
  path.join(hostRoot, "node_modules/.pnpm/node_modules/@types"),
  path.join(hostRoot, "ui/node_modules/@types"),
];
config.compilerOptions.paths = {
  "@paperclipai/plugin-sdk": [
    path.join(hostRoot, "packages/plugins/sdk/dist/index.d.ts"),
  ],
  "@paperclipai/plugin-sdk/ui": [
    path.join(hostRoot, "packages/plugins/sdk/dist/ui/index.d.ts"),
  ],
  "@paperclipai/shared": [
    path.join(hostRoot, "packages/shared/dist/index.d.ts"),
  ],
  react: [path.join(hostRoot, "ui/node_modules/@types/react/index.d.ts")],
  "react/*": [path.join(hostRoot, "ui/node_modules/@types/react/*")],
};
config.include = config.include.map((p) => path.join(root, p));
config.exclude = config.exclude.map((p) => path.join(root, p));
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
const file = path.join(root, "dist/tsconfig.check.json");
fs.writeFileSync(
  file,
  JSON.stringify(
    config,
    (_, v) => (typeof v === "string" ? v.replaceAll("\\", "/") : v),
    2,
  ),
);
const result = spawnSync(
  process.execPath,
  [
    path.join(
      path.dirname(hostRequire.resolve("typescript/package.json")),
      "bin/tsc",
    ),
    "-p",
    file,
  ],
  { stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
