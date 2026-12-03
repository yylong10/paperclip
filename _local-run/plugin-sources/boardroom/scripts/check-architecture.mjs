import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { dependency, root } from "./toolchain.mjs";

const config = JSON.parse(
  fs.readFileSync(path.join(root, "tsconfig.json"), "utf8"),
);
assert.equal(config.compilerOptions.strict, true);
assert.equal(config.compilerOptions.allowJs, false);
assert.equal(config.compilerOptions.noUnusedLocals, true);
assert.equal(config.compilerOptions.noUnusedParameters, true);
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.base.json"), "utf8"));
for (const cap of ["issue.documents.read", "issue.documents.write"]) assert(manifest.capabilities.includes(cap), "计划保护缺少权限声明：" + cap);
const { parse } = dependency("@babel/parser");
function files(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : [file];
  });
}
let typedFiles = 0;
const maintenanceScripts = [
  ...files(path.join(root, "scripts")),
  ...fs
    .readdirSync(root)
    .filter((name) => name.endsWith(".mjs"))
    .map((name) => path.join(root, name)),
].filter((file) => file.endsWith(".mjs"));
for (const file of maintenanceScripts)
  parse(fs.readFileSync(file, "utf8"), { sourceType: "module" });
for (const file of files(path.join(root, "src/ui"))) {
  assert(!/\.(jsx|js)$/.test(file), "界面目录不能重新混入未检查的 JS：" + file);
  if (!/\.tsx?$/.test(file)) continue;
  const source = fs.readFileSync(file, "utf8");
  assert(
    !/@ts-(ignore|nocheck|expect-error)/.test(source),
    "禁止跳过类型检查：" + file,
  );
  const ast = parse(source, {
    sourceType: "module",
    plugins: ["typescript", "jsx"],
  });
  function visit(value) {
    if (!value || typeof value !== "object") return;
    assert(value.type !== "TSAnyKeyword", "禁止使用 any 绕过界面契约：" + file);
    for (const child of Object.values(value)) {
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child === "object") visit(child);
    }
  }
  visit(ast);
  typedFiles++;
}
const metadata = JSON.parse(
  fs.readFileSync(path.join(root, "dist/dependencies.json"), "utf8"),
);
for (const [bundle, { inputs }] of Object.entries(metadata)) {
  const visited = new Set(),
    stack = [];
  function visit(file) {
    const index = stack.indexOf(file);
    assert(
      index < 0,
      "运行时循环依赖：" +
        bundle +
        " " +
        stack.slice(index).concat(file).join(" -> "),
    );
    if (visited.has(file)) return;
    stack.push(file);
    for (const dependency of inputs[file]?.imports ?? [])
      if (!dependency.external) visit(dependency.path);
    stack.pop();
    visited.add(file);
  }
  for (const file of Object.keys(inputs)) visit(file);
}
const result = {
  passed: true,
  typedUiFiles: typedFiles,
  noTypeSuppression: true,
  noExplicitAny: true,
  noRuntimeCycles: true,
  maintenanceScriptsParsed: maintenanceScripts.length,
};
fs.writeFileSync(
  path.join(root, "architecture-results.json"),
  JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result));
