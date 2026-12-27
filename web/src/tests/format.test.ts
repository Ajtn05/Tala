import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dateGroupLabel,
  formatBytes,
  formatClock,
  formatDuration,
  parseTimeInput,
  renderMarkdownToHTML,
} from "@/lib/format";

describe("format utilities", () => {
  describe("formatClock", () => {
    it("formats seconds under one hour as MM:SS", () => {
      expect(formatClock(0)).toBe("00:00");
      expect(formatClock(5)).toBe("00:05");
      expect(formatClock(65)).toBe("01:05");
      expect(formatClock(3599)).toBe("59:59");
    });

    it("formats durations of one hour or more as H:MM:SS", () => {
      expect(formatClock(3600)).toBe("1:00:00");
      expect(formatClock(3661)).toBe("1:01:01");
      expect(formatClock(37230)).toBe("10:20:30");
    });

    it("clamps negative, fractional, and non-numeric values safely", () => {
      expect(formatClock(-10)).toBe("00:00");
      expect(formatClock(42.9)).toBe("00:42");
      expect(formatClock(Number.NaN)).toBe("00:00");
    });
  });

  describe("formatDuration", () => {
    it("returns 0:00 for empty or non-positive values", () => {
      expect(formatDuration(0)).toBe("0:00");
      expect(formatDuration(-5)).toBe("0:00");
    });

    it("delegates positive values to formatClock", () => {
      expect(formatDuration(95)).toBe("01:35");
      expect(formatDuration(3665)).toBe("1:01:05");
    });
  });

  describe("formatBytes", () => {
    it("formats bytes under 1 KiB directly", () => {
      expect(formatBytes(0)).toBe("0 B");
      expect(formatBytes(512)).toBe("512 B");
      expect(formatBytes(1023)).toBe("1023 B");
    });

    it("formats KiB, MiB, GiB, and TiB with expected precision", () => {
      expect(formatBytes(1024)).toBe("1.00 KiB");
      expect(formatBytes(1536)).toBe("1.50 KiB");
      expect(formatBytes(15 * 1024)).toBe("15.0 KiB");
      expect(formatBytes(250 * 1024)).toBe("250 KiB");
      expect(formatBytes(1024 * 1024)).toBe("1.00 MiB");
      expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe("2.50 GiB");
      expect(formatBytes(1.25 * 1024 ** 4)).toBe("1.25 TiB");
    });

    it("clamps negative and NaN values to 0 B", () => {
      expect(formatBytes(-100)).toBe("0 B");
      expect(formatBytes(Number.NaN)).toBe("0 B");
    });
  });

  describe("parseTimeInput", () => {
    it("returns undefined for blank input", () => {
      expect(parseTimeInput("")).toBeUndefined();
      expect(parseTimeInput("   ")).toBeUndefined();
    });

    it("parses raw seconds and fractional seconds", () => {
      expect(parseTimeInput("0")).toBe(0);
      expect(parseTimeInput("90")).toBe(90);
      expect(parseTimeInput(" 42.5 ")).toBe(42.5);
    });

    it("parses MM:SS including fractional milliseconds", () => {
      expect(parseTimeInput("1:30")).toBe(90);
      expect(parseTimeInput("02:05")).toBe(125);
      expect(parseTimeInput("01:02.500")).toBe(62.5);
    });

    it("parses HH:MM:SS including fractional milliseconds", () => {
      expect(parseTimeInput("01:02:30")).toBe(3750);
      expect(parseTimeInput("1:00:05.250")).toBe(3605.25);
    });

    it("returns NaN for invalid inputs", () => {
      expect(parseTimeInput("abc")).toBeNaN();
      expect(parseTimeInput("120ms")).toBeNaN();
      expect(parseTimeInput("1:2:3:4")).toBeNaN();
      expect(parseTimeInput("-5")).toBeNaN();
      expect(parseTimeInput("01:-02")).toBeNaN();
      expect(parseTimeInput("01:xx")).toBeNaN();
    });
  });

  describe("dateGroupLabel", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("groups dates into Today, Yesterday, This week, This month, and Month Year", () => {
      expect(dateGroupLabel("2026-12-25T09:00:00Z")).toBe("Today");
      expect(dateGroupLabel("2026-12-24T15:00:00Z")).toBe("Yesterday");
      expect(dateGroupLabel("2026-12-20T12:00:00Z")).toBe("This week");
      expect(dateGroupLabel("2026-12-05T12:00:00Z")).toBe("This month");
      expect(dateGroupLabel("2026-10-10T12:00:00Z")).toMatch(/October.*2026/);
    });

    it("returns Earlier for invalid timestamps", () => {
      expect(dateGroupLabel("not-a-date")).toBe("Earlier");
      expect(dateGroupLabel("")).toBe("Earlier");
    });
  });

  describe("renderMarkdownToHTML", () => {
    it("renders standard markdown formatting and safe https links", () => {
      const html = renderMarkdownToHTML(
        "## Summary\n- **Bold** item with [Docs](https://example.com/docs)",
      );
      expect(html).toContain("<h2>Summary</h2>");
      expect(html).toContain("<strong>Bold</strong>");
      expect(html).toContain('href="https://example.com/docs"');
    });

    it("escapes raw HTML tags instead of rendering executable markup", () => {
      const html = renderMarkdownToHTML(
        '<script>alert("xss")</script><img src=x onerror="alert(1)">',
      );
      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;script&gt;");
      expect(html).toContain("&lt;img");
    });

    it("rejects javascript:, data:, and credentialed URLs", () => {
      const jsLink = renderMarkdownToHTML("[Click](javascript:alert(1))");
      expect(jsLink).not.toContain("href=");

      const dataLink = renderMarkdownToHTML("[Data](data:text/html,<script>alert(1)</script>)");
      expect(dataLink).not.toContain("href=");

      const credLink = renderMarkdownToHTML("[Cred](https://user:pass@example.com)");
      expect(credLink).not.toContain("href=");
    });
  });
});
