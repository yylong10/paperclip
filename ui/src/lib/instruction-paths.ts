/** Browser-side shape checks; the server still resolves paths and enforces containment. */
export function isAbsoluteInstructionRoot(value: string): boolean {
  return value.startsWith("/") || /^[a-z]:[\\/]/i.test(value)
    || /^\\\\[^\\/]+[\\/][^\\/]+/.test(value) || /^~(?:[\\/]|$)/.test(value);
}

export function isRelativeInstructionEntry(value: string): boolean {
  return Boolean(value.trim()) && !/^[\\/~]/.test(value) && !/^[a-z]:/i.test(value)
    && !value.split(/[\\/]/).includes("..");
}
