import { uiText as __uiText } from "@/i18n/ui-text";
import { useState } from "react";
import { Card } from "./ui/card";
import { currentUiLanguage, setUiLanguage, uiText, type UiLanguage } from "@/i18n/ui-text";

export function LanguageSettings() {
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="space-y-3 p-5">
      <label htmlFor="paperclip-interface-language" className="block text-sm font-medium">
        {uiText("Language")}
      </label>
      <p className="text-sm text-muted-foreground">
        {currentUiLanguage === "zh-CN"
          ? "切换后会刷新界面。请先保存尚未提交的内容。此设置仅影响当前浏览器。"
          : "Changing the interface language reloads this page. Save unfinished edits first. This setting applies to this browser only."}
      </p>
      <select
        id="paperclip-interface-language"
        aria-label={uiText("Language")}
        value={currentUiLanguage}
        className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
        onChange={(event) => {
          try { setUiLanguage(event.target.value as UiLanguage); }
          catch { setError(currentUiLanguage === "zh-CN" ? "无法保存语言偏好，请检查浏览器的本地存储设置。" : "Could not save the language preference. Check browser storage settings."); }
        }}
      >
        <option value="zh-CN">简体中文</option>
        <option value="en">{__uiText("English")}</option>
      </select>
      {error ? <p role="alert" className="text-sm text-destructive">{__uiText(error)}</p> : null}
    </Card>
  );
}
