import { currentUiLanguage } from "@/i18n/ui-text";
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;

export function timeAgo(date: Date | string): string {
  const now = Date.now();
  const then = new Date(date).getTime();
  const seconds = Math.round((now - then) / 1000);

  if (currentUiLanguage === "zh-CN") {
    if (seconds < MINUTE) return "刚刚";
    if (seconds < HOUR) return `${Math.floor(seconds / MINUTE)} 分钟前`;
    if (seconds < DAY) return `${Math.floor(seconds / HOUR)} 小时前`;
    if (seconds < WEEK) return `${Math.floor(seconds / DAY)} 天前`;
    if (seconds < MONTH) return `${Math.floor(seconds / WEEK)} 周前`;
    return `${Math.floor(seconds / MONTH)} 个月前`;
  }
  if (seconds < MINUTE) return "just now";
  if (seconds < HOUR) {
    const m = Math.floor(seconds / MINUTE);
    return `${m}m ago`;
  }
  if (seconds < DAY) {
    const h = Math.floor(seconds / HOUR);
    return `${h}h ago`;
  }
  if (seconds < WEEK) {
    const d = Math.floor(seconds / DAY);
    return `${d}d ago`;
  }
  if (seconds < MONTH) {
    const w = Math.floor(seconds / WEEK);
    return `${w}w ago`;
  }
  const mo = Math.floor(seconds / MONTH);
  return `${mo}mo ago`;
}
