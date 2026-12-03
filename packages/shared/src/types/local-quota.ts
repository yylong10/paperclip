export interface LocalQuotaWindow {
  label: string;
  remainingPercent: number | null;
  resetsAt: string | null;
  value: string | null;
}
export interface LocalQuotaAccount {
  id: string;
  label: string;
  roles: string[];
  status: "ok" | "unknown" | "error";
  source: string;
  note: string;
  checkedAt: string;
  windows: LocalQuotaWindow[];
}
export interface LocalQuotaBoard { accounts: LocalQuotaAccount[] }
