import fs from "node:fs/promises";
import path from "node:path";
import { dependency, root, hostRoot } from "./scripts/toolchain.mjs";
const { build } = dependency("esbuild");
await fs.mkdir(path.join(root, "dist/ui"), { recursive: true });
const worker = await build({
  metafile: true,
  entryPoints: [path.join(root, "src/worker.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  outfile: path.join(root, "dist/worker.js"),
  sourcemap: "external",
  plugins: [
    {
      name: "preserve-sdk",
      setup(b) {
        b.onResolve({ filter: /^@paperclipai\/plugin-sdk$/ }, () => ({
          path: "./sdk-runtime.mjs",
          external: true,
        }));
      },
    },
  ],
});
await build({stdin:{contents:'export {definePlugin,runWorker} from "'+path.join(hostRoot,'packages/plugins/sdk/src/index.ts').replaceAll('\\','/')+'";',resolveDir:hostRoot,loader:'ts'},bundle:true,platform:'node',format:'esm',target:'node24',outfile:path.join(root,'dist/sdk-runtime.mjs')});
await build({
  stdin: {
    contents:
      "import base from './manifest.base.json'; import {buildApiRoutes} from './src/api/route-table.ts'; export default {...base,apiRoutes:buildApiRoutes()};",
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  outfile: path.join(root, "dist/manifest.js"),
});
const ui = await build({
  metafile: true,
  entryPoints: [path.join(root, "src/ui/index.tsx")],
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  charset: "utf8",
  loader: { ".css": "text" },
  external: ["react", "react/*", "@paperclipai/plugin-sdk/ui"],
  outfile: path.join(root, "dist/ui/index.js"),
  sourcemap: "external",
});
await fs.writeFile(
  path.join(root, "dist/dependencies.json"),
  JSON.stringify({ worker: worker.metafile, ui: ui.metafile }, null, 2),
);
console.log("已从源码构建 worker、manifest 和 UI。");
