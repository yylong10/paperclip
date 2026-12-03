import { describe, expect, it } from "vitest";
import { isAbsoluteInstructionRoot, isRelativeInstructionEntry } from "./instruction-paths";

describe("instruction path validation across hosts", () => {
  it.each(["D:\\Project\\shanhai\\wiki\\.agent-work\\technical-artist", "C:/prompts", "\\\\server\\share\\prompts", "/home/user/prompts", "~/prompts"])("accepts absolute root %s", root => {
    expect(isAbsoluteInstructionRoot(root)).toBe(true);
  });
  it.each(["", "prompts", "D:prompts", "~another-user"])("rejects ambiguous root %s", root => {
    expect(isAbsoluteInstructionRoot(root)).toBe(false);
  });
  it.each(["instructions.md", "docs/instructions.md", "docs\\instructions.md", "notes..md"])("accepts relative entry %s", entry => {
    expect(isRelativeInstructionEntry(entry)).toBe(true);
  });
  it.each(["", "../instructions.md", "docs\\..\\instructions.md", "C:\\elsewhere\\instructions.md", "C:instructions.md", "\\elsewhere\\instructions.md", "/etc/instructions.md", "~/instructions.md"])("rejects entry outside the root %s", entry => {
    expect(isRelativeInstructionEntry(entry)).toBe(false);
  });
});
