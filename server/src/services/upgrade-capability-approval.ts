/** Explicit, exact approval for the capability delta of one admin-requested upgrade. */
export function hasExactCapabilityApproval(added: readonly string[], approved?: readonly string[]): boolean {
  if (!approved || !Array.isArray(approved) || approved.some(v => typeof v !== 'string')) return false;
  return new Set(approved).size === approved.length && added.length === approved.length && added.every(cap => approved.includes(cap));
}
