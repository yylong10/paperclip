/** Pure helpers of the composer's `@` mention picker. */

export interface MentionTrigger {
  /** Index of the `@` in the text. */
  start: number;
  /** What was typed after the `@`, up to the caret. */
  query: string;
}
// Maintained UI source. Build directly; do not patch compiled output.
var MAX_QUERY = 40;
function findMentionTrigger(
  text: string,
  caret: number,
): MentionTrigger | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^@\n]{0,40})$/.exec(before);
  if (!match) return null;
  const query = match[2] ?? "";
  if (query.length > MAX_QUERY) return null;
  return {
    start: before.length - query.length - 1,
    query,
  };
}
function applyMention(
  text: string,
  trigger: MentionTrigger,
  caret: number,
  name: string,
): {
  text: string;
  caret: number;
} {
  const inserted = `@${name} `;
  const after = text.slice(caret);
  const tail = after.startsWith(" ") ? after.slice(1) : after;
  return {
    text: text.slice(0, trigger.start) + inserted + tail,
    caret: trigger.start + inserted.length,
  };
}
var WORD = "\\p{L}\\p{N}_";
function bodyMentions(body: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![${WORD}])@${escaped}(?![${WORD}])`, "u").test(body);
}
export { MAX_QUERY, findMentionTrigger, applyMention, WORD, bodyMentions };
