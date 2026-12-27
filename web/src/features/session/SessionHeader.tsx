import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { Session, SessionViewMode } from "@/bridge/types";
import { formatDuration, formatShortDate, sessionTypeLabel } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";

interface SessionHeaderProps {
  session: Session;
  viewMode: SessionViewMode;
  activeTab: "notes" | "enhanced";
  onTabChange: (tab: "notes" | "enhanced") => void;
}

export function SessionHeader({
  session,
  viewMode,
  activeTab,
  onTabChange,
}: SessionHeaderProps) {
  const live = useTalaStore((s) => s.live);
  const renameSession = useTalaStore((s) => s.renameSession);
  const updateSessionMeta = useTalaStore((s) => s.updateSessionMeta);
  const enhancedReadyIds = useTalaStore((s) => s.enhancedReadyIds);
  const generatingSummaryIds = useTalaStore((s) => s.generatingSummaryIds);
  const meetingSummary = useTalaStore((s) => s.meetingSummary);

  const [titleDraft, setTitleDraft] = useState(session.title);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const [editingFolder, setEditingFolder] = useState(false);
  const [folderDraft, setFolderDraft] = useState(session.folder || "");
  const folderInputRef = useRef<HTMLInputElement>(null);

  // Sync draft when session switches or external rename arrives
  useEffect(() => {
    setTitleDraft(session.title);
  }, [session.id, session.title]);

  useEffect(() => {
    setFolderDraft(session.folder || "");
    setEditingFolder(false);
  }, [session.id, session.folder]);

  // Auto-size title textarea to wrap gracefully like a native H1
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [titleDraft, viewMode]);

  useEffect(() => {
    if (editingFolder) {
      folderInputRef.current?.focus();
      folderInputRef.current?.select();
    }
  }, [editingFolder]);

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(session.title);
      return;
    }
    if (trimmed !== session.title) {
      void renameSession(session.id, trimmed);
    }
  };

  const commitFolder = () => {
    const trimmed = folderDraft.trim().replace(/^#+/, "").trim();
    setEditingFolder(false);
    if (trimmed !== (session.folder || "")) {
      void updateSessionMeta(session.id, { folder: trimmed });
    }
  };

  const isRecordingThis = live.active && live.sessionId === session.id;
  const isEnhancingThis = Boolean(
    generatingSummaryIds[session.id] ||
      (meetingSummary.busy && meetingSummary.sessionId === session.id),
  );
  const hasEnhancedReady = Boolean(enhancedReadyIds[session.id]);
  const isStale = Boolean(session.meeting?.summaryStale) && !isEnhancingThis;

  const attendees = session.attendees || [];
  const visibleAttendees = attendees.slice(0, 4);
  const extraAttendees = Math.max(0, attendees.length - visibleAttendees.length);

  return (
    <header className="mb-5">
      {/* Direct inline editable H1 */}
      <textarea
        ref={titleRef}
        rows={1}
        aria-label="Session title"
        value={titleDraft}
        placeholder="Untitled note"
        onChange={(e) => setTitleDraft(e.target.value)}
        onBlur={commitTitle}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setTitleDraft(session.title);
            e.currentTarget.blur();
          }
        }}
        className="w-full resize-none overflow-hidden bg-transparent border-0 outline-none p-0 text-[23px] font-[650] tracking-[-0.03em] leading-snug text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
      />

      {/* Quiet single-line meta strip */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[var(--ink-secondary)]">
        <span>
          {sessionTypeLabel(session.type)} · {formatShortDate(session.created)}
          {!isRecordingThis && session.duration > 0 ? ` · ${formatDuration(session.duration)}` : ""}
        </span>

        {/* Clickable inline Folder badge */}
        {editingFolder ? (
          <input
            ref={folderInputRef}
            type="text"
            value={folderDraft}
            onChange={(e) => setFolderDraft(e.target.value)}
            onBlur={commitFolder}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitFolder();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setFolderDraft(session.folder || "");
                setEditingFolder(false);
              }
            }}
            placeholder="Folder"
            className="w-[96px] rounded-[5px] border border-[var(--accent-ring)] bg-[var(--bg)] px-[7px] py-[1px] text-[11px] font-semibold text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)]"
          />
        ) : session.folder ? (
          <button
            type="button"
            onClick={() => setEditingFolder(true)}
            className="rounded-[5px] bg-[var(--accent-soft)] px-[7px] py-[1.5px] text-[11px] font-semibold text-[var(--accent)] hover:brightness-95 transition-all cursor-pointer"
          >
            {session.folder}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setEditingFolder(true)}
            className="inline-flex items-center gap-0.5 text-[12px] text-[var(--ink-muted)] opacity-70 hover:opacity-100 hover:text-[var(--ink-secondary)] transition-opacity cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>Folder</span>
          </button>
        )}

        {/* Attendees as clean plain text */}
        {attendees.length > 0 && (
          <span
            className="text-[var(--ink-secondary)]"
            title={attendees.join(", ")}
          >
            with{" "}
            {visibleAttendees.map((name, idx) => {
              const parts = name.trim().split(/\s+/);
              const first = parts[0];
              const rest = parts.slice(1).join(" ");
              return (
                <span key={`${name}-${idx}`}>
                  <span>{first}</span>
                  {rest ? ` ${rest}` : ""}
                  {idx < visibleAttendees.length - 1 ? ", " : ""}
                </span>
              );
            })}
            {extraAttendees > 0 ? ` +${extraAttendees}` : ""}
          </span>
        )}
      </div>

      {/* Lightweight text tabs (hidden in transcript-only mode) */}
      {viewMode !== "transcript" && (
        <div
          role="tablist"
          aria-label="Notebook view"
          className="mt-4 inline-flex items-center gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "notes"}
            onClick={() => onTabChange("notes")}
            className={`px-3 py-1 rounded-full text-[12.5px] transition-colors cursor-pointer ${
              activeTab === "notes"
                ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                : "text-[var(--ink-secondary)] font-medium hover:text-[var(--ink)] hover:bg-[var(--surface-soft)]"
            }`}
          >
            My notes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "enhanced"}
            onClick={() => onTabChange("enhanced")}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12.5px] transition-colors cursor-pointer ${
              activeTab === "enhanced"
                ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                : "text-[var(--ink-secondary)] font-medium hover:text-[var(--ink)] hover:bg-[var(--surface-soft)]"
            }`}
          >
            <span>Enhanced</span>
            {(isEnhancingThis || hasEnhancedReady) && (
              <span
                title={isEnhancingThis ? "Enhancing notes…" : "Enhanced notes ready"}
                className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
              />
            )}
            {!isEnhancingThis && !hasEnhancedReady && isStale && (
              <span
                title="Notes or transcript changed — re-enhance to refresh"
                className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]"
              />
            )}
          </button>
        </div>
      )}
    </header>
  );
}
