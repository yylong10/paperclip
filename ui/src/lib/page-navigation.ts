import type { Breadcrumb } from "@/context/BreadcrumbContext";
import { getCompanyPathSegments } from "./shell-navigation";

/** Product ownership, independent of the implementation (native page/plugin). */
export const PAGE_SECTIONS = {
  messages: { label: "消息", href: "/chats" },
  tasks: { label: "任务", href: "/issues" },
  inbox: { label: "待办", href: "/decisions" },
  agents: { label: "Agent", href: "/agents/all" },
  projects: { label: "项目", href: "/projects" },
  routines: { label: "例行任务", href: "/routines" },
  goals: { label: "目标", href: "/goals" },
  artifacts: { label: "交付物", href: "/artifacts" },
  skills: { label: "Skill", href: "/skills" },
  apps: { label: "插件", href: "/apps" },
  audit: { label: "审计", href: "/activity" },
  settings: { label: "设置", href: "/company/settings" },
  overview: { label: "概览", href: "/dashboard" },
  search: { label: "搜索", href: "/search" },
  cases: { label: "案例", href: "/cases" },
  status: { label: "状态", href: "/status" },
} as const;
export function pageSection(segments: string[]) {
  const [root, sub] = segments;
  if (["chats", "boardroom", "board-chat"].includes(root)) return PAGE_SECTIONS.messages;
  if (root === "issues") return PAGE_SECTIONS.tasks;
  if (["decisions", "inbox", "approvals", "join-requests"].includes(root)) return PAGE_SECTIONS.inbox;
  if (["activity", "audit", "costs", "budgets", "runs"].includes(root)) return PAGE_SECTIONS.audit;
  if (root === "settings" || root === "company" && ["settings", "import", "export"].includes(sub)) return PAGE_SECTIONS.settings;
  if (["apps", "tools"].includes(root)) return PAGE_SECTIONS.apps;
  if (root === "execution-workspaces") return PAGE_SECTIONS.projects;
  return Object.values(PAGE_SECTIONS).find(section => section.href.split("/")[1] === root) ?? null;
}
export function normalizePageBreadcrumbs(pathname: string, prefix: string | undefined, crumbs: Breadcrumb[]): Breadcrumb[] {
  const segments = getCompanyPathSegments(pathname, prefix);
  const owner = pageSection(segments);
  if (!owner) return crumbs;
  const relative = "/" + segments.join("/");
  const sameRoot = (href?: string) => {
    const path = href?.split(/[?#]/)[0];
    return path === owner.href || owner === PAGE_SECTIONS.agents && path === "/agents";
  };
  // Preserve the page's dynamic entity labels, draft guards and task identifiers.
  const ownerCrumb = crumbs.find(crumb => sameRoot(crumb.href));
  const ancestor: Breadcrumb = { ...ownerCrumb, ...owner };
  let rest = [...crumbs];
  while (rest.length && (rest[0].href === "/dashboard" || sameRoot(rest[0].href) || rest[0].label === owner.label)) rest.shift();
  if (segments[0] === "boardroom") rest = [{ label: segments[1] === "new" ? "新建讨论组" : "讨论组" }];
  if (relative === owner.href || relative === "/agents" || relative === "/settings") return [{ label: owner.label }];
  if (!rest.length) return [ancestor, { label: segments[0] === "chats" ? "私聊" : segments[1] === "export" ? "导出" : segments[1] === "import" ? "导入" : "详情" }];
  // A terminal crumb is the current page, not a link back to itself.
  return [ancestor, ...rest.map((crumb, index) => index === rest.length - 1 ? { ...crumb, href: undefined } : crumb)];
}
export function contextualParent(surface: string, fallback: string) {
  if (surface === "agent") return PAGE_SECTIONS.agents;
  if (surface === "skills") return PAGE_SECTIONS.skills;
  if (surface === "apps") return PAGE_SECTIONS.apps;
  if (surface === "settings") return PAGE_SECTIONS.overview;
  return { label: "上级页面", href: fallback };
}

export function sectionOwnsPath(pathname: string, destination: string): boolean {
  const segments = pathname.split("/").filter(Boolean).slice(1);
  return pageSection(segments)?.href === destination;
}
