import { describe, expect, it } from "vitest";
import { normalizePageBreadcrumbs, pageSection, contextualParent, sectionOwnsPath } from "./page-navigation";
describe("page navigation ownership", () => {
  it.each([
    ["chats", "消息"], ["boardroom/id", "消息"], ["issues/id", "任务"],
    ["decisions", "待办"], ["approvals/id", "待办"], ["agents/id/runs", "Agent"],
    ["projects/id", "项目"], ["execution-workspaces/id", "项目"], ["routines/id", "例行任务"],
    ["goals/id", "目标"], ["artifacts", "交付物"], ["skills/id", "Skill"],
    ["apps/id", "插件"], ["tools/profiles", "插件"], ["activity/costs", "审计"],
    ["costs", "审计"], ["company/settings/instance/plugins", "设置"], ["company/import", "设置"],
    ["dashboard/live", "概览"], ["search", "搜索"], ["cases/id", "案例"], ["status/id", "状态"],
  ])("maps %s to %s", (path, label) => expect(pageSection(path.split("/"))?.label).toBe(label));
  it("keeps task metadata and draft guards", () => {
    const guard = () => {};
    const result = normalizePageBreadcrumbs("/CMP/issues/one", "CMP", [{label:"任务",href:"/issues",onClick:guard},{label:"Example",identifier:"CMP-1"}]);
    expect(result[0].onClick).toBe(guard);
    expect(result.at(-1)).toMatchObject({label:"Example",identifier:"CMP-1"});
  });
  it("deduplicates legacy agent ancestors and strips self links", () => {
    expect(normalizePageBreadcrumbs("/CMP/agents/a/overview", "CMP", [{label:"Agent",href:"/agents"},{label:"A",href:"/agents/a/overview"}])).toEqual([{label:"Agent",href:"/agents/all"},{label:"A",href:undefined}]);
  });
  it("does not claim another company or unknown plugin", () => {
    const crumbs=[{label:"External"}];
    expect(normalizePageBreadcrumbs("/OTHER/chats", "CMP",crumbs)).toEqual(crumbs);
    expect(normalizePageBreadcrumbs("/CMP/custom-plugin", "CMP",crumbs)).toEqual(crumbs);
  });
  it("makes discussion ownership independent of plugin breadcrumbs", () => {
    expect(normalizePageBreadcrumbs("/CMP/boardroom/id", "CMP",[{label:"系统插件"},{label:"讨论室"}])).toEqual([{label:"消息",href:"/chats"},{label:"讨论组",href:undefined}]);
  });
  it("uses stable parents without browsing history", () => {
    expect(contextualParent("agent","/dashboard").href).toBe("/agents/all");
    expect(contextualParent("settings","/chats").href).toBe("/dashboard");
  });
  it("highlights Messages for discussion routes without selecting task links", () => {
    expect(sectionOwnsPath("/CMP/boardroom/one", "/chats")).toBe(true);
    expect(sectionOwnsPath("/CMP/boardroom/one", "/issues")).toBe(false);
    expect(sectionOwnsPath("/CMP/agents/one/overview", "/agents/all")).toBe(true);
  });

});
