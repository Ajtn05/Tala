import MarkdownIt from "markdown-it";
import type { TimeRange } from "@/bridge/types";

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return "0:00";
  return formatClock(seconds);
}

export function formatBytes(bytes: number): string {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = n / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(value >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatTimeOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function isFutureCalendarDay(iso: string, now: Date = new Date()): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return startOfTarget > startOfToday;
}

export function formatUpcomingEventTime(
  iso: string,
  opts?: { includeToday?: boolean; now?: Date },
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = opts?.now ?? new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfTarget - startOfToday) / (1000 * 60 * 60 * 24));
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (diffDays <= 0) {
    return opts?.includeToday ? `Today, ${time}` : time;
  }
  if (diffDays === 1) {
    return `Tomorrow, ${time}`;
  }
  if (diffDays < 7) {
    const weekday = d.toLocaleDateString([], { weekday: "short" });
    return `${weekday}, ${time}`;
  }
  const dateLabel = d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });
  return `${dateLabel}, ${time}`;
}

export function dateGroupLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Earlier";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return "This week";
  if (diffDays < 30) return "This month";
  return d.toLocaleDateString([], { month: "long", year: "numeric" });
}

export function sessionTypeLabel(type: string): string {
  switch (type) {
    case "meeting":
      return "Meeting";
    case "live":
      return "Recording";
    case "import":
      return "Media";
    case "url":
      return "Link";
    default:
      return type || "Session";
  }
}

export function formatRangeLabel(range?: TimeRange): string {
  if (!range || (range.start == null && range.end == null)) return "";
  const start = range.start != null ? formatClock(range.start) : "00:00";
  const end = range.end != null ? formatClock(range.end) : "end";
  return `${start} – ${end}`;
}

export function parseTimeInput(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  const parts = trimmed.split(":");
  if (parts.length < 2 || parts.length > 3) return Number.NaN;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return Number.NaN;
  if (nums.length === 2) return nums[0] * 60 + nums[1];
  return nums[0] * 3600 + nums[1] * 60 + nums[2];
}

const mdRenderer = new MarkdownIt({ html: false, breaks: true, linkify: true });
mdRenderer.validateLink = (url: string) => {
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    return !parsed.username && !parsed.password;
  } catch {
    return false;
  }
};

mdRenderer.renderer.rules.table_open = () => '<div class="tala-table-wrap"><table>';
mdRenderer.renderer.rules.table_close = () => "</table></div>";

mdRenderer.core.ruler.after("inline", "tala_task_lists", (state) => {
  const tokens = state.tokens;
  const listStack: { type: string; token: (typeof tokens)[number]; hasTask: boolean }[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type === "bullet_list_open" || tok.type === "ordered_list_open") {
      listStack.push({ type: tok.type, token: tok, hasTask: false });
      continue;
    }
    if (tok.type === "bullet_list_close" || tok.type === "ordered_list_close") {
      const entry = listStack.pop();
      if (entry && entry.type === "bullet_list_open" && entry.hasTask) {
        entry.token.attrJoin("class", "tala-task-list");
      }
      continue;
    }
    if (
      tok.type === "list_item_open" &&
      listStack.length > 0 &&
      listStack[listStack.length - 1].type === "bullet_list_open" &&
      i + 2 < tokens.length &&
      tokens[i + 1].type === "paragraph_open" &&
      tokens[i + 2].type === "inline"
    ) {
      const inline = tokens[i + 2];
      const firstChild = inline.children?.[0];
      if (firstChild && firstChild.type === "text") {
        const match = /^\[([ xX])\](?:\s+)/.exec(firstChild.content);
        if (match) {
          const checked = match[1].toLowerCase() === "x";
          firstChild.content = firstChild.content.slice(match[0].length);
          inline.content = inline.content.replace(/^\[([ xX])\](?:\s+)/, "");
          tok.attrJoin("class", "tala-task-item");
          tok.attrSet("data-checked", checked ? "true" : "false");
          listStack[listStack.length - 1].hasTask = true;
        }
      }
    }
  }
});

function normalizeAgentMarkdown(raw: string): string {
  let normalized = (raw || "").replace(/\r\n?/g, "\n");
  let trimmed = normalized.trim();
  for (let i = 0; i < 3; i++) {
    if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) break;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        Object.keys(parsed).length === 1 &&
        typeof (parsed as { answer?: unknown }).answer === "string" &&
        (parsed as { answer: string }).answer.trim() !== ""
      ) {
        normalized = (parsed as { answer: string }).answer.replace(/\r\n?/g, "\n");
        trimmed = normalized.trim();
        continue;
      }
    } catch {
      // Not a JSON answer wrapper
    }
    break;
  }
  if (
    !trimmed.includes("\n") &&
    /\\n(?:#{1,6}\s|[-*+]\s|\d+\.\s|\||>|```|\*\*|\\n)/.test(normalized)
  ) {
    normalized = normalized.replace(/\\n/g, "\n").replace(/\\t/g, "\t");
    trimmed = normalized.trim();
  }
  const fenceMatch = /^```(?:markdown|md)[ \t]*\n([\s\S]*?)\n```$/.exec(trimmed);
  if (fenceMatch && !/^```/m.test(fenceMatch[1])) {
    return fenceMatch[1];
  }
  return normalized;
}

export function renderMarkdownToHTML(source: string): string {
  return mdRenderer.render(normalizeAgentMarkdown(source));
}
