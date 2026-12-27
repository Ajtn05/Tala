import type { MouseEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Pin, Search, Settings } from "lucide-react";
import { bridge } from "@/bridge/client";
import { quick } from "@/design/motion";
import { IconButton } from "@/design/primitives";
import { useTalaStore } from "@/store/useTalaStore";

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("button, a, input, textarea, select, [role='button'], [data-no-drag]"),
  );
}

export function Titlebar() {
  const activeView = useTalaStore((s) => s.activeView);
  const selectedSessionId = useTalaStore((s) => s.selectedSession?.id ?? "");
  const live = useTalaStore((s) => s.live);
  const activity = useTalaStore((s) => s.activity);
  const pinned = useTalaStore((s) => s.pinned);
  const goHome = useTalaStore((s) => s.goHome);
  const openSession = useTalaStore((s) => s.openSession);
  const setCommandPaletteOpen = useTalaStore((s) => s.setCommandPaletteOpen);
  const openSettings = useTalaStore((s) => s.openSettings);
  const togglePin = useTalaStore((s) => s.togglePin);

  const showLiveBadge =
    live.active &&
    Boolean(live.sessionId) &&
    (activeView !== "session" || selectedSessionId !== live.sessionId);

  const handleMouseDown = (e: MouseEvent<HTMLElement>) => {
    if (e.button !== 0 || isInteractiveTarget(e.target)) return;
    bridge.fire("windowDrag");
  };

  const handleDoubleClick = (e: MouseEvent<HTMLElement>) => {
    if (isInteractiveTarget(e.target)) return;
    bridge.fire("windowZoom");
  };

  return (
    <header
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      className="relative z-30 flex h-[40px] w-full shrink-0 items-center justify-between border-b border-[var(--line)] bg-[var(--bg)] pl-[78px] pr-3 select-none"
    >
      {/* Left slot: Empty on Home, quiet Back button in Session */}
      <div className="flex min-w-0 items-center">
        <AnimatePresence initial={false}>
          {activeView === "session" && (
            <motion.button
              key="back"
              type="button"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -4 }}
              transition={quick}
              onClick={goHome}
              aria-label="Back to Home"
              title="Home · Esc"
              className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2 text-[12px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
            >
              <ArrowLeft className="h-[14px] w-[14px]" strokeWidth={1.85} />
              <span>Back</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Centered classic Tala 5-bar waveform SVG + wordmark across every view */}
      <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 flex items-center gap-[7px] select-none">
        <svg
          viewBox="0 0 32 32"
          className="h-[20px] w-[20px] text-[var(--accent)]"
          aria-hidden="true"
        >
          <path
            d="M4 11v10M10 6v20M16 2v28M22 6v20M28 11v10"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
        <span className="text-[16.5px] font-[680] tracking-[-0.4px] text-[var(--ink)]">
          Tala
        </span>
      </div>

      {/* Right slot: Recording / activity indicator + minimal icon actions */}
      <div className="flex items-center gap-1">
        {showLiveBadge ? (
          <button
            type="button"
            onClick={() => void openSession(live.sessionId)}
            className="inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[12px] font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer whitespace-nowrap"
            title="Return to active recording"
          >
            <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-[var(--danger)]" />
            <span>{live.paused ? "Paused · Open" : "Recording · Open"}</span>
          </button>
        ) : activity ? (
          <span className="pointer-events-none mr-1 max-w-[180px] truncate text-[11.5px] text-[var(--ink-secondary)]">
            {activity}
          </span>
        ) : null}

        <div className="flex items-center gap-0.5">
          <IconButton
            size="sm"
            aria-label="Command palette"
            tooltip="Search & commands · ⌘K"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Search className="h-[14.5px] w-[14.5px]" strokeWidth={1.85} />
          </IconButton>
          <IconButton
            size="sm"
            aria-label="Settings"
            tooltip="Settings · ⌘,"
            onClick={() => openSettings()}
          >
            <Settings className="h-[14.5px] w-[14.5px]" strokeWidth={1.85} />
          </IconButton>
          <IconButton
            size="sm"
            active={pinned}
            aria-label="Always on top"
            aria-pressed={pinned}
            tooltip={pinned ? "Unpin window" : "Always on top"}
            onClick={() => void togglePin()}
          >
            <Pin
              className={`h-[14px] w-[14px] transition-transform duration-150 ${
                pinned ? "rotate-0" : "rotate-45"
              }`}
              strokeWidth={1.85}
            />
          </IconButton>
        </div>
      </div>
    </header>
  );
}
