import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { root, hostRoot } from "./toolchain.mjs";
import { fingerprint } from "./fingerprint.mjs";

const data = path.resolve(
  process.env.PAPERCLIP_DATA_ROOT ?? path.join(hostRoot, "../paperclip-data"),
);
const base = process.env.PAPERCLIP_URL ?? "http://127.0.0.1:3100";
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname))
  throw Error("部署只允许连接本机服务。");
const cookie = JSON.parse(
  fs.readFileSync(path.join(data, "local-session.json"), "utf8"),
).cookie;
const target = path.join(hostRoot, "_local-run/plugins/boardroom-0.1.1");
const canonical = path.join(hostRoot, "_local-run/plugin-sources/boardroom");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backup = path.join(
  data,
  "maintenance-archive/boardroom-architecture-" + stamp,
);
const report = JSON.parse(
  fs.readFileSync(path.join(root, "verification.json"), "utf8"),
);
if (!report.passed || report.sourceFingerprint !== fingerprint())
  throw Error("请先运行完整 verify；代码已变更或检查未通过。");
const artifacts = [
  "dist/worker.js",
  "dist/worker.js.map",
  "dist/sdk-runtime.mjs",
  "dist/manifest.js",
  "dist/ui/index.js",
  "dist/ui/index.js.map",
];
for (const name of artifacts)
  if (!fs.existsSync(path.join(root, name)))
    throw Error("缺少构建产物：" + name);
const obsolete = [
  "build-memory-ui.mjs",
  "patch-routing-ui.mjs",
  "patch-ui.mjs",
  "ui-before-memory.js",
  "ui-before.js",
  "context-panel.tsx",
  "intervention-panel.tsx",
  "workflow-panel.tsx",
];
function filesIn(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const name = path.join(directory, entry.name);
    return entry.isDirectory()
      ? filesIn(name)
      : [path.relative(canonical, name)];
  });
}
const originalFiles = new Set(filesIn(canonical));
async function request(route, method = "GET", body) {
  const response = await fetch(base + "/api" + route, {
    method,
    headers: { cookie, origin: base, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error(`本机接口 ${route} 返回 ${response.status}`);
  return response.json();
}
async function ready(id) {
  for (let n = 0; n < 15; n++) {
    const plugin = (await request("/plugins")).find((p) => p.id === id);
    if (plugin?.status === "ready") return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw Error("插件未就绪。");
}
const plugin = (await request("/plugins")).find(
  (p) => p.pluginKey === "mdaamirg.boardroom",
);
if (plugin?.status !== "ready") throw Error("当前讨论组插件未就绪。");
const companies = await request("/companies");
for (const company of companies) {
  for (const room of (
    await request(`/plugins/${plugin.id}/api/rooms?companyId=${company.id}`)
  ).rooms) {
    const detail = await request(
      `/plugins/${plugin.id}/api/rooms/${room.id}?companyId=${company.id}`,
    );
    if (detail.activeRound) throw Error("有正在进行的讨论，请结束后再部署。");
  }
}
fs.mkdirSync(backup, { recursive: true });
fs.cpSync(canonical, path.join(backup, "source-before"), { recursive: true });
for (const name of artifacts) {
  const old = path.join(target, name);
  if (fs.existsSync(old)) {
    const dest = path.join(backup, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(old, dest);
  }
}
let disabled = false;
try {
  await request(`/plugins/${plugin.id}/disable`, "POST", {
    reason: "部署讨论组架构重构",
  });
  disabled = true;
  const { runDatabaseBackup } = await import(
    pathToFileURL(path.join(hostRoot, "packages/db/src/backup-lib.ts"))
  );
  const databaseBackup = (
    await runDatabaseBackup({
      connectionString:
        process.env.PAPERCLIP_TEST_DATABASE_URL ??
        "postgres://paperclip:paperclip@127.0.0.1:54339/paperclip",
      backupDir: path.join(data, "backups/boardroom-architecture"),
      filenamePrefix: "before-architecture",
      retention: { dailyDays: 7, weeklyWeeks: 4, monthlyMonths: 1 },
      backupEngine: "javascript",
    })
  ).backupFile;
  if (path.resolve(canonical) !== path.resolve(root)) {
    for (const name of ["src", "scripts", "migrations"])
      fs.cpSync(path.join(root, name), path.join(canonical, name), {
        recursive: true,
      });
    for (const name of fs.readdirSync(root))
      if (
        /\.(mjs|md)$/.test(name) ||
        [
          "package.json",
          "tsconfig.json",
          "manifest.base.json",
          "sdk-prefix.js",
          "LICENSE",
          ".gitignore",
        ].includes(name)
      )
        fs.copyFileSync(path.join(root, name), path.join(canonical, name));
  }

  const replacedUi = [...originalFiles].filter(
    (file) =>
      file.startsWith(path.join("src", "ui") + path.sep) &&
      [".js", ".jsx"].includes(path.extname(file)) &&
      fs.existsSync(
        path.join(root, file.slice(0, -path.extname(file).length) + ".tsx"),
      ),
  );
  for (const name of [...obsolete, ...replacedUi]) {
    const file = path.resolve(canonical, name);
    if (!file.startsWith(path.resolve(canonical) + path.sep))
      throw Error("无效的清理路径");
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }

  for (const name of artifacts) {
    const src = path.join(root, name),
      dst = path.join(target, name);
    fs.copyFileSync(src, dst + ".candidate");
    fs.renameSync(dst + ".candidate", dst);
    if (path.resolve(root) !== path.resolve(canonical)) {
      const dest = path.join(canonical, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
  }
  fs.copyFileSync(
    path.join(root, "verification.json"),
    path.join(backup, "verification.json"),
  );
  await request(`/plugins/${plugin.id}/enable`, "POST", {});
  disabled = false;
  await ready(plugin.id);
  for (const company of companies)
    for (const room of (
      await request(`/plugins/${plugin.id}/api/rooms?companyId=${company.id}`)
    ).rooms) {
      await request(
        `/plugins/${plugin.id}/api/rooms/${room.id}/memory?companyId=${company.id}`,
      );
      await request(
        `/plugins/${plugin.id}/api/rooms/${room.id}/rounds?companyId=${company.id}`,
      );
    }
  const receipt = {
    at: new Date().toISOString(),
    source: canonical,
    backup,
    databaseBackup,
    sourceFingerprint: report.sourceFingerprint,
    files: artifacts.map((file) => ({
      file,
      sha256: createHash("sha256")
        .update(fs.readFileSync(path.join(target, file)))
        .digest("hex"),
    })),
  };
  fs.writeFileSync(
    path.join(backup, "deployed.json"),
    JSON.stringify(receipt, null, 2),
  );
  console.log(JSON.stringify({ deployed: true, source: canonical, backup }));
} catch (error) {
  if (!disabled)
    await request(`/plugins/${plugin.id}/disable`, "POST", {
      reason: "架构部署回滚",
    }).catch(() => {});
  for (const name of artifacts) {
    const file = path.join(backup, name);
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(target, name));
  }
  for (const name of filesIn(canonical))
    if (!originalFiles.has(name)) {
      const file = path.resolve(canonical, name);
      if (!file.startsWith(path.resolve(canonical) + path.sep))
        throw Error("回滚路径超出源码目录");
      fs.unlinkSync(file);
    }
  fs.cpSync(path.join(backup, "source-before"), canonical, { recursive: true });
  await request(`/plugins/${plugin.id}/enable`, "POST", {}).catch(() => {});
  throw error;
}
