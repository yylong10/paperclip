import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
export const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const hostRoot = path.resolve(
  process.env.PAPERCLIP_ROOT ?? path.join(root, "../../.."),
);
export const hostRequire = createRequire(path.join(hostRoot, "package.json"));
export function dependency(name) {
  let cause;
  for (const workspace of [
    "",
    "server",
    "ui",
    "packages/db",
    "node_modules/.pnpm",
  ]) {
    try {
      return createRequire(path.join(hostRoot, workspace, "package.json"))(
        name,
      );
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
      cause = error;
    }
  }
  throw new Error(
    `无法加载 ${name}；请设置 PAPERCLIP_ROOT 为 Paperclip 安装目录。`,
    { cause },
  );
}
