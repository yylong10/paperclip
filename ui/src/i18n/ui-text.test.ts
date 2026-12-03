import { describe, expect, it } from "vitest";
import { readUiLanguage, translateUiText } from "./ui-text";
import catalog from "./catalogs/zh-CN-ui.json";
import { localizeSource } from "../../scripts/localize-copy.mjs";

describe("Chinese interface", () => {
  it("defaults to Chinese without requiring browser storage and honors English", () => {
    expect(readUiLanguage({getItem:()=>null})).toBe("zh-CN");
    expect(readUiLanguage({getItem:()=>"en"})).toBe("en");
    expect(readUiLanguage({getItem:()=>{throw Error("blocked");}})).toBe("zh-CN");
  });
  it("keeps English fallback, interpolation, brands and unknown user text unchanged", () => {
    expect(translateUiText("Project", "zh-CN")).toBe("项目");
    expect(translateUiText("Project", "en")).toBe("Project");
    expect(translateUiText("山海拾遗 · My Project", "zh-CN")).toBe("山海拾遗 · My Project");
    expect(translateUiText("gpt-6.2-sol", "zh-CN")).toBe("gpt-6.2-sol");
    expect(translateUiText("Error from my program", "zh-CN")).toBe("Error from my program");
  });
  it("marks visible copy while preserving routes, enum values, CSS and dynamic content", () => {
    const source=`const status = "done"; const data = {id: "Project", label: "Project"}; export const Page=({name})=><div className={status === "done" ? "error" : "active"}><a href="/projects">Projects</a><input placeholder="Search" value="Project"/><span>{name}</span><button>{status === "done" ? "Done" : "Cancel"}</button></div>;`;
    const result=localizeSource(source,"Example.tsx",catalog);
    expect(result.code).toContain('id: "Project"');
    expect(result.code).toContain('const status = "done"');
    expect(result.code).toContain('className={status === "done" ? "error" : "active"}');
    expect(result.code).toContain('href="/projects"');
    expect(result.code).toContain('value="Project"');
    expect(result.code).toContain('{name}');
    expect(result.code).toContain('__uiText("Projects")');
    expect(result.code).toContain('placeholder={__uiText("Search")}');
    expect(result.code).toContain('__uiText("Done")');
    expect(localizeSource(result.code,"Example.tsx",catalog).count).toBe(0);
  });
});

describe("Chinese format quality", () => {
  it("keeps all interpolation fields in reviewed translations", () => {
    const fields=(text:string)=>[...text.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)].map(m=>m[1]).sort();
    for(const [source, translated] of Object.entries(catalog)) expect(fields(translated),source).toEqual(fields(source));
  });
});

describe("Contextual translation accuracy", () => {
  it("distinguishes task counts from dates, actions, and unread state", () => {
    expect(translateUiText("Created", "zh-CN", "profile.stat")).toBe("创建的任务");
    expect(translateUiText("Created", "zh-CN")).toBe("创建时间");
    expect(translateUiText("Open", "zh-CN", "profile.stat")).toBe("未完成任务");
    expect(translateUiText("Open", "zh-CN")).toBe("打开");
    expect(translateUiText("Read", "zh-CN", "permission")).toBe("读取操作");
    expect(translateUiText("Read", "zh-CN")).toBe("已读");
    expect(translateUiText("Read", "en", "permission")).toBe("Read");
    expect(translateUiText("Open", "en", "profile.stat")).toBe("Open");
  });
});

 describe("Built-in skill copy boundary", () => { it("preserves external and user skill descriptions", async () => { const {uiSkillDescription}=await import("./ui-text"); const key=Object.keys(catalog).find(k=>k.startsWith("skill.description|"))!; const source=key.slice("skill.description|".length); expect(uiSkillDescription(source,"bundled")).toBe(catalog[key as keyof typeof catalog]); expect(uiSkillDescription(source,null)).toBe(source); expect(uiSkillDescription("custom text","optional")).toBe("custom text"); }); });
