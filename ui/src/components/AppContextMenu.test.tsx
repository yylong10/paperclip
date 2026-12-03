import { describe, expect, it } from "vitest";
import { contextLinkInfo } from "./AppContextMenu";

describe("context menu route scope", () => {
  it.each(["/CMP/agents/new", "/CMP/boardroom/new", "/CMP/issues/new", "/CMP/chats", "/CMP/projects", "/CMP/settings"])("keeps creation and collection links native: %s", href => {
    expect(contextLinkInfo(href)).toBeNull();
  });
  it("keeps task identifiers and company scope for task menus", () => {
    expect(contextLinkInfo("/CMP/issues/CMP-49?tab=activity")).toEqual({ base: "/CMP", kind: "issues", id: "CMP-49", label: "打开任务" });
  });
  it("resolves related shortcuts from the entity rather than its subpage", () => {
    expect(contextLinkInfo("/ORG/agents/a/runtime")).toMatchObject({ base: "/ORG", kind: "agents", id: "a", label: "查看 Agent" });
    expect(contextLinkInfo("/ORG/projects/p/budget")).toMatchObject({ base: "/ORG", kind: "projects", id: "p" });
  });
  it("distinguishes direct conversations from discussion groups", () => {
    expect(contextLinkInfo("/CMP/chats/a")?.label).toBe("打开私聊");
    expect(contextLinkInfo("/CMP/boardroom/r")?.label).toBe("打开讨论组");
  });
});
