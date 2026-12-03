import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UiMessage } from "./ui-message";

describe("Rich Chinese sentences", () => {
  it("reorders code references according to Chinese grammar without changing them", () => {
    const html=renderToStaticMarkup(createElement(UiMessage,{
      source:"To retest the first-use prompt in local dev, remove the {preferenceKey} key from the {settingsTable} JSON row for this instance, or set it back to {prompt}. Unset and {prompt} both mean no default has been chosen yet.",
      values:{preferenceKey:createElement("code",null,"feedbackDataSharingPreference"),settingsTable:createElement("code",null,"instance_settings.general"),prompt:createElement("code",null,'"prompt"')}
    }));
    expect(html).toContain("重新测试首次提示");
    expect(html.indexOf("instance_settings.general")).toBeLessThan(html.indexOf("feedbackDataSharingPreference"));
    expect(html.match(/<code>/g)).toHaveLength(4);
    expect(html).not.toContain("To retest");
  });
  it("escapes user values instead of treating them as HTML or translation keys", () => {
    const html=renderToStaticMarkup(createElement(UiMessage,{source:"Stored in Paperclip file storage for {organization}.",values:{organization:'<script>alert("test")</script>'}}));
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
  it("keeps unreviewed source text and code values available through English fallback", () => {
    const html=renderToStaticMarkup(createElement(UiMessage,{source:"Unreviewed {value}",values:{value:createElement("code",null,"UNCHANGED_ID")}}));
    expect(html).toBe("Unreviewed <code>UNCHANGED_ID</code>");
  });
});
