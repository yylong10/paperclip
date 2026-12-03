// Maintained UI source. Build directly; do not patch compiled output.
function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(void 0, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
function shortId(id: string): string {
  return id.slice(0, 8);
}
export { formatTimestamp, shortId };
