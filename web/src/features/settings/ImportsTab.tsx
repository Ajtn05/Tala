import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  ChevronRight,
  ExternalLink,
  FileKey,
  RefreshCw,
  X,
} from "lucide-react";
import { bridge } from "@/bridge/client";
import type { DependenciesReport, URLAuth } from "@/bridge/types";
import { easeMac } from "@/design/motion";
import { useTalaStore } from "@/store/useTalaStore";

const BROWSERS: [string, string][] = [
  ["", "Off — public links"],
  ["zen", "Zen"],
  ["dia", "Dia (cookies.txt)"],
  ["chrome", "Chrome"],
  ["firefox", "Firefox"],
  ["safari", "Safari"],
  ["edge", "Edge"],
  ["brave", "Brave"],
  ["chromium", "Chromium"],
  ["opera", "Opera"],
  ["vivaldi", "Vivaldi"],
  ["whale", "Whale"],
  ["other", "Other browser (cookies.txt)"],
];

const TOOL_NAMES = ["ffmpeg", "ffprobe", "yt-dlp"] as const;

function usesCookieFile(browser: string): boolean {
  return browser === "dia" || browser === "other";
}

function readCookiesFile(auth?: URLAuth): string {
  if (!auth) return "";
  const extended = auth as URLAuth & { cookiesFile?: string };
  return extended.cookiesFile || extended.cookiesPath || "";
}

export function ImportsTab() {
  const dependencies = useTalaStore((s) => s.dependencies);
  const urlAuth = useTalaStore((s) => s.settings.urlAuth);
  const setError = useTalaStore((s) => s.setError);
  const pushToast = useTalaStore((s) => s.pushToast);

  const missingTools = TOOL_NAMES.filter(
    (tool) => !dependencies.tools?.[tool]?.available,
  );
  const allToolsReady = missingTools.length === 0;

  const [toolsOpen, setToolsOpen] = useState(!allToolsReady);
  const [checkingDeps, setCheckingDeps] = useState(false);
  const [browser, setBrowser] = useState(urlAuth?.browser || "");
  const [profile, setProfile] = useState(urlAuth?.profile || "");
  const [cookiesFile, setCookiesFile] = useState(readCookiesFile(urlAuth));
  const [savingAuth, setSavingAuth] = useState(false);

  useEffect(() => {
    setBrowser(urlAuth?.browser || "");
    setProfile(urlAuth?.profile || "");
    setCookiesFile(readCookiesFile(urlAuth));
  }, [urlAuth]);

  useEffect(() => {
    return bridge.subscribe((evt) => {
      if (evt.type === "cookiesFile" && Array.isArray(evt.data) && evt.data[0]) {
        const picked = String(evt.data[0]);
        setBrowser((prev) => (usesCookieFile(prev) ? prev : "other"));
        setProfile("");
        setCookiesFile(picked);
      }
    });
  }, []);

  const handleRecheckDeps = async () => {
    setCheckingDeps(true);
    try {
      const report = await bridge.rpc<DependenciesReport>("dependencies");
      if (report) {
        useTalaStore.setState({ dependencies: report });
        const hasMissing = TOOL_NAMES.some(
          (tool) => !report.tools?.[tool]?.available,
        );
        if (hasMissing) setToolsOpen(true);
      }
    } catch (err) {
      setError(err);
    } finally {
      setCheckingDeps(false);
    }
  };

  const fileMode = usesCookieFile(browser);
  const profileDisabled = fileMode || !browser || browser === "safari";

  const handleBrowserChange = (next: string) => {
    setBrowser(next);
    if (!next || next === "safari" || usesCookieFile(next)) {
      setProfile("");
    }
    if (!usesCookieFile(next)) {
      setCookiesFile("");
    }
  };

  const handleSaveAuth = async () => {
    if (fileMode && !cookiesFile.trim()) {
      setError("Choose a Netscape cookies.txt export from your signed-in browser first.");
      return;
    }
    setSavingAuth(true);
    const payload: { browser: string; profile: string; cookiesFile?: string } = {
      browser,
      profile: profileDisabled ? "" : profile.trim(),
      ...(fileMode ? { cookiesFile: cookiesFile.trim() } : {}),
    };
    try {
      await bridge.rpc("urlAuth", payload);
      useTalaStore.setState((s) => ({
        settings: {
          ...s.settings,
          urlAuth: payload as URLAuth,
        },
      }));
      pushToast(browser ? "Sign-in settings saved" : "Browser sign-in disabled");
    } catch (err) {
      setError(err);
    } finally {
      setSavingAuth(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Bundled media tools */}
      <div className="flex flex-col gap-2">
        <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          Bundled Media Tools
        </div>

        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)]">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-expanded={toolsOpen}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-medium text-[var(--ink)] cursor-pointer"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform duration-150 ${
                  toolsOpen ? "rotate-90" : ""
                }`}
              />
              <span className="truncate">
                Media tools ·{" "}
                <span
                  className={
                    allToolsReady
                      ? "font-medium text-[var(--success)]"
                      : "font-medium text-[var(--danger)]"
                  }
                >
                  {allToolsReady ? "Ready" : `Missing ${missingTools.join(", ")}`}
                </span>
              </span>
            </button>

            <button
              type="button"
              disabled={checkingDeps}
              onClick={() => void handleRecheckDeps()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
            >
              <RefreshCw
                className={`h-3 w-3 ${checkingDeps ? "animate-spin" : ""}`}
              />
              Recheck
            </button>
          </div>

          <AnimatePresence initial={false}>
            {toolsOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.16, ease: easeMac }}
                className="overflow-hidden border-t border-[var(--line)]"
              >
                <div className="divide-y divide-[var(--line)] bg-[var(--bg)]/60">
                  {TOOL_NAMES.map((tool) => {
                    const check = dependencies.tools?.[tool];
                    const available = Boolean(check?.available);
                    return (
                      <div
                        key={tool}
                        className="flex items-center justify-between gap-3 px-3.5 py-2 text-[12px]"
                      >
                        <div className="flex items-center gap-2 shrink-0">
                          {available ? (
                            <Check className="h-3.5 w-3.5 text-[var(--success)] stroke-[2.5]" />
                          ) : (
                            <X className="h-3.5 w-3.5 text-[var(--danger)]" />
                          )}
                          <span className="font-mono font-medium text-[var(--ink)]">
                            {tool}
                          </span>
                        </div>
                        <span className="truncate font-mono text-[11.5px] text-[var(--ink-muted)]">
                          {check?.path || (available ? "Available" : "Not found")}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* URL sign-in helper */}
      <div className="flex flex-col gap-2">
        <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          URL sign-in helper
        </div>

        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
          <div className="flex flex-col gap-3 p-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="settings-auth-browser"
                  className="text-[12px] font-medium text-[var(--ink-secondary)]"
                >
                  Browser
                </label>
                <select
                  id="settings-auth-browser"
                  value={browser}
                  onChange={(e) => handleBrowserChange(e.target.value)}
                  className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                >
                  {BROWSERS.map(([value, label]) => (
                    <option key={value || "none"} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {!fileMode && (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="settings-auth-profile"
                    className="text-[12px] font-medium text-[var(--ink-secondary)]"
                  >
                    Profile (optional)
                  </label>
                  <input
                    id="settings-auth-profile"
                    value={profile}
                    disabled={profileDisabled}
                    onChange={(e) => setProfile(e.target.value)}
                    placeholder="Default, Profile 1, or path"
                    className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-45"
                  />
                </div>
              )}
            </div>

            {fileMode && (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="settings-cookies-file"
                  className="text-[12px] font-medium text-[var(--ink-secondary)]"
                >
                  cookies.txt file
                </label>
                <div className="flex gap-2">
                  <input
                    id="settings-cookies-file"
                    value={cookiesFile}
                    onChange={(e) => setCookiesFile(e.target.value)}
                    placeholder="Choose a Netscape cookie export"
                    className="min-w-0 flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                  />
                  <button
                    type="button"
                    onClick={() => bridge.fire("pickCookies")}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <FileKey className="h-3.5 w-3.5" />
                    Choose…
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    bridge.fire("openSignIn", {
                      browser: "other",
                      url: "https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp",
                    })
                  }
                  className="inline-flex items-center gap-1 self-start text-[11.5px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  How to export cookies <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 px-3.5 py-2">
            <span className="text-[11.5px] text-[var(--ink-muted)]">
              Cookies stay on this Mac.
            </span>
            <button
              type="button"
              disabled={savingAuth}
              onClick={() => void handleSaveAuth()}
              className="shrink-0 rounded-[7px] bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
            >
              {savingAuth ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
