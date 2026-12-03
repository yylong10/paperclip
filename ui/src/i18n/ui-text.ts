import chinese from "./catalogs/zh-CN-ui.json" with { type: "json" };
export type UiLanguage = "zh-CN" | "en";
export const UI_LANGUAGE_KEY = "paperclip.ui.language";
export function readUiLanguage(storage?: Pick<Storage, "getItem">): UiLanguage {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    return target?.getItem(UI_LANGUAGE_KEY) === "en" ? "en" : "zh-CN";
  } catch { return "zh-CN"; }
}
export function translateUiText(source: string, language: UiLanguage, context?: string): string {
  // Explicit context disambiguates labels without changing enum values or data.
  if (language !== "zh-CN") return source;
  const key = context ? context + "|" + source : source;
  const messages = chinese as Record<string, string>;
  if (Object.hasOwn(messages, key)) return messages[key];
  return Object.hasOwn(messages, source) ? messages[source] : source;
}
export const currentUiLanguage = readUiLanguage();
export function uiText(source: string, context?: string): string {
  return translateUiText(source, currentUiLanguage, context);
}
export function setUiLanguage(language: UiLanguage): void {
  window.localStorage.setItem(UI_LANGUAGE_KEY, language);
  window.location.reload();
}


/** Reviewed templates support Chinese word order without rewriting user values. */
export function uiFormat(template: string, values: Record<string, string | number>): string {
  return uiText(template).replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (match, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : match);
}
export function uiCount(count: number, unit: "project" | "task" | "agent" | "file" | "run"): string {
  return uiFormat(`{count} ${unit}${count === 1 ? "" : "s"}`, {count:count.toLocaleString(currentUiLanguage)});
}

/** Translate app-shipped display metadata only; never modify executable skill instructions. */
export function uiSkillDescription(source: string, sourceKind?: string | null): string {
  return sourceKind === "bundled" || sourceKind === "optional"
    ? uiText(source, "skill.description") : source;
}
