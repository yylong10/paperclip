import { describe, expect, it } from "vitest";
import { apiErrorMessage, describeError, errorCopy } from "./errors";

describe("Chinese error display at shared boundaries", () => {
  it.each([
    [{status: 401}, "登录"], [{status: 403}, "权限"], [{status: 404}, "不存在"],
    [{status: 409}, "变化"], [{status: 422}, "输入"], [new TypeError("Failed to fetch"), "暂时不可用"],
  ])("localizes common failure %j", (error, expected) => {
    const result = describeError(error);
    expect(result.title).toMatch(/[\u4e00-\u9fff]/);
    expect(result.body).toContain(expected);
  });
  it("keeps action context, classification and machine codes intact", () => {
    const error = {status: 409, body: {error: "Document is locked", code: "revision_conflict"}};
    expect(describeError(error, {action: "save the document"})).toEqual({title: "无法保存文档", body: "文档已锁定", retryable: false});
    expect(error.body.code).toBe("revision_conflict");
    expect(errorCopy("TIMEOUT").title).toBe("请求超时");
    expect(apiErrorMessage(400, {error: "Title is required"})).toBe("请填写标题");
  });
  it("preserves unknown upstream diagnostics instead of inventing or hiding their meaning", () => {
    expect(describeError({status:400,body:{error:'Vendor diagnostic: D:\\custom\\file.md'}}).body).toBe('Vendor diagnostic: D:\\custom\\file.md');
  });
});
