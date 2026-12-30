import React, { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Calendar, Mic, Users, X } from "lucide-react";
import { useTalaStore } from "@/store/useTalaStore";
import { formatUpcomingEventTime, isFutureCalendarDay } from "@/lib/format";
import { resolveActiveWhisperModelId } from "@/lib/models";
import { springGentle } from "@/design/motion";

export function ComingUpStrip() {
  const calendarEnabled = useTalaStore((s) => s.calendarEnabled);
  const calendarStatus = useTalaStore((s) => s.calendarStatus);
  const calendarEvents = useTalaStore((s) => s.calendarEvents);
  const setCalendarEnabled = useTalaStore((s) => s.setCalendarEnabled);
  const createMeetingNote = useTalaStore((s) => s.createMeetingNote);
  const liveActive = useTalaStore((s) => s.live.active);
  const model = useTalaStore((s) => s.model);
  const modelCatalog = useTalaStore((s) => s.modelCatalog);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const defaultModelId = useTalaStore((s) => s.defaultModelId);
  const settingsDefaultModel = useTalaStore((s) => s.settings.defaultModel);
  const recordingModelChoice = useTalaStore((s) => s.recordingModelChoice);
  const [expanded, setExpanded] = useState(false);

  const activeModelId = resolveActiveWhisperModelId({
    choice: recordingModelChoice,
    model,
    settingsDefault: settingsDefaultModel,
    defaultModelId,
    catalog: modelCatalog,
    inventory: modelInventory,
  });

  if (
    !calendarEnabled ||
    calendarStatus === "denied" ||
    calendarStatus === "restricted" ||
    calendarStatus === "unavailable"
  ) {
    return null;
  }

  if (calendarStatus === "notDetermined") {
    return (
      <div className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
        <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
        <button
          type="button"
          onClick={() => void setCalendarEnabled(true)}
          className="hover:text-[var(--ink)] transition-colors cursor-pointer"
        >
          Connect Calendar
        </button>
        <button
          type="button"
          onClick={() => void setCalendarEnabled(false)}
          aria-label="Hide calendar suggestion"
          title="Hide"
          className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    );
  }

  if (calendarStatus !== "authorized" || calendarEvents.length === 0) {
    return null;
  }

  const visibleEvents = expanded ? calendarEvents : calendarEvents.slice(0, 3);
  const hasFutureDay = visibleEvents.some((evt) => isFutureCalendarDay(evt.start));

  return (
    <AnimatePresence initial={false}>
      <motion.section
        aria-label="Upcoming calendar events"
        initial={{ opacity: 0, y: -3 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -3 }}
        transition={springGentle}
        className="flex flex-col gap-1"
      >
        <div className="flex items-center gap-3 pb-0.5">
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
            Coming up
          </span>
          <span className="h-px flex-1 bg-[var(--line)]/70" aria-hidden="true" />
          {calendarEvents.length > 3 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="shrink-0 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              {expanded ? "Show less" : `+${calendarEvents.length - 3} more`}
            </button>
          )}
        </div>
        <div className="flex flex-col">
          {visibleEvents.map((evt) => {
            const attendeeCount = evt.attendees?.length ?? 0;
            const dotColor = evt.calendarColor || "var(--accent)";
            return (
              <div
                key={evt.id}
                role="button"
                tabIndex={0}
                onClick={() =>
                  void createMeetingNote({
                    title: evt.title,
                    attendees: evt.attendees,
                    autoRecord: false,
                  })
                }
                onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void createMeetingNote({
                      title: evt.title,
                      attendees: evt.attendees,
                      autoRecord: false,
                    });
                  }
                }}
                className={`group relative -mx-2 flex h-10 items-center gap-3 rounded-[7px] px-2.5 transition-colors hover:bg-[var(--surface-soft)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-ring)] after:content-[''] after:pointer-events-none after:absolute after:bottom-0 ${
                  hasFutureDay ? "after:left-[148px]" : "after:left-[78px]"
                } after:right-2.5 after:h-px after:bg-[var(--line)]/45 last:after:hidden hover:after:opacity-0`}
              >
                <span
                  className={`${
                    hasFutureDay ? "w-[126px]" : "w-[56px]"
                  } shrink-0 whitespace-nowrap text-[12px] tabular-nums text-[var(--ink-secondary)]`}
                >
                  {formatUpcomingEventTime(evt.start, { includeToday: hasFutureDay })}
                </span>
                <span
                  className="h-[6px] w-[6px] shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--ink)]">
                  {evt.title}
                </span>
                {attendeeCount > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                    <Users className="h-3 w-3 text-[var(--ink-muted)]" />
                    <span>{attendeeCount}</span>
                  </span>
                )}
                <button
                  type="button"
                  disabled={liveActive || !activeModelId}
                  onClick={(e) => {
                    e.stopPropagation();
                    void createMeetingNote({
                      title: evt.title,
                      attendees: evt.attendees,
                      autoRecord: true,
                    });
                  }}
                  aria-label={`Start and record ${evt.title}`}
                  title={
                    liveActive
                      ? "Recording already active"
                      : !activeModelId
                        ? "Download or select a Whisper model first"
                        : "Open & start recording"
                  }
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--ink-secondary)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                >
                  <Mic className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </motion.section>
    </AnimatePresence>
  );
}
