import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  ExternalLink,
  FolderOpen,
  History,
  MoreHorizontal,
  Plus,
  Trash2,
} from "lucide-react";
import { bridge } from "@/bridge/client";
import type { Session, SessionViewMode } from "@/bridge/types";
import { springSnappy } from "@/design/motion";
import { IconButton, Popover } from "@/design/primitives";
import { formatDuration, formatShortDate, sessionTypeLabel } from "@/lib/format";
import { isSessionTranscribing } from "@/lib/sessions";
import { useTalaStore } from "@/store/useTalaStore";

interface SessionHeaderProps {
  session: Session;
  viewMode: SessionViewMode;
  onViewModeChange: (mode: SessionViewMode) => void;
  activeTab: "notes" | "enhanced";
  onTabChange: (tab: "notes" | "enhanced") => void;
}

export function SessionHeader({
  session,
  viewMode,
  onViewModeChange,
  activeTab,
  onTabChange,
}: SessionHeaderProps) {
  const live = useTalaStore((s) => s.live);
  const jobs = useTalaStore((s) => s.jobs);
  const enhancedDrafts = useTalaStore((s) => s.enhancedDrafts);
  const savingNotes = useTalaStore((s) => s.savingNotes);
  const savingEnhanced = useTalaStore((s) => s.savingEnhanced);
  const noteSaveErrors = useTalaStore((s) => s.noteSaveErrors);
  const enhancedSaveErrors = useTalaStore((s) => s.enhancedSaveErrors);
  const renameSession = useTalaStore((s) => s.renameSession);
  const updateSessionMeta = useTalaStore((s) => s.updateSessionMeta);
  const flushMeetingNotes = useTalaStore((s) => s.flushMeetingNotes);
  const flushEnhancedNotes = useTalaStore((s) => s.flushEnhancedNotes);
  const revertSummaryVersion = useTalaStore((s) => s.revertSummaryVersion);
  const deleteSession = useTalaStore((s) => s.deleteSession);
  const enhancedReadyIds = useTalaStore((s) => s.enhancedReadyIds);
  const generatingSummaryIds = useTalaStore((s) => s.generatingSummaryIds);
  const meetingSummary = useTalaStore((s) => s.meetingSummary);

  const [titleDraft, setTitleDraft] = useState(session.title);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const [editingFolder, setEditingFolder] = useState(false);
  const [folderDraft, setFolderDraft] = useState(session.folder || "");
  const folderInputRef = useRef<HTMLInputElement>(null);

  const [notebookMenuOpen, setNotebookMenuOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Sync draft when session switches or external rename arrives
  useEffect(() => {
    setTitleDraft(session.title);
  }, [session.id, session.title]);

  useEffect(() => {
    setFolderDraft(session.folder || "");
    setEditingFolder(false);
    setNotebookMenuOpen(false);
    setMenuOpen(false);
    setHistoryOpen(false);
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
  const isTranscribing = isSessionTranscribing(session, jobs);
  const isEnhancingThis = Boolean(
    generatingSummaryIds[session.id] ||
      (meetingSummary.busy && meetingSummary.sessionId === session.id),
  );
  const enhancedText =
    enhancedDrafts[session.id] !== undefined
      ? enhancedDrafts[session.id]
      : session.meeting?.summary || "";
  const hasEnhanced = Boolean(enhancedText.trim());
  const showEnhancedOption = hasEnhanced || isEnhancingThis;
  const hasEnhancedReady = Boolean(enhancedReadyIds[session.id]);
  const isStale = Boolean(session.meeting?.summaryStale) && !isEnhancingThis;

  useEffect(() => {
    if (!showEnhancedOption || viewMode === "transcript") {
      setNotebookMenuOpen(false);
    }
  }, [showEnhancedOption, viewMode]);

  const isNotesVisible = viewMode !== "transcript";
  const notesTabLabel = !showEnhancedOption
    ? "Notes"
    : activeTab === "enhanced"
      ? "Enhanced"
      : "My notes";

  const statusDot =
    isEnhancingThis || hasEnhancedReady ? (
      <span
        title={isEnhancingThis ? "Enhancing notes…" : "Enhanced notes ready"}
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
      />
    ) : isStale ? (
      <span
        title="Notes or transcript changed — re-enhance to refresh"
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--warning)]"
      />
    ) : null;

  const isSaving = Boolean(savingNotes[session.id] || savingEnhanced[session.id]);
  const saveError = noteSaveErrors[session.id] || enhancedSaveErrors[session.id];
  const versionHistory = session.meeting?.history || [];

  const handleCloseMenu = () => {
    setMenuOpen(false);
    setHistoryOpen(false);
  };

  const handleDelete = () => {
    handleCloseMenu();
    if (window.confirm(`Delete “${session.title}”? This cannot be undone.`)) {
      void deleteSession(session.id);
    }
  };

  const handleNotesTabClick = () => {
    if (viewMode === "transcript") {
      setNotebookMenuOpen(false);
      onViewModeChange("notes");
      return;
    }
    if (showEnhancedOption) {
      setNotebookMenuOpen((v) => !v);
    }
  };

  const handleSelectNotebookTab = (tab: "notes" | "enhanced") => {
    setNotebookMenuOpen(false);
    onTabChange(tab);
    if (viewMode === "transcript") {
      onViewModeChange("notes");
    }
  };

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
          {isTranscribing ? " · Transcribing…" : ""}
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

      {/* Unified controls row: [ Enhanced ▾ | Transcript │ ◫ ] on left, save status + ••• on right */}
      <div className="mt-3.5 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--line)] bg-transparent p-[3px]">
          <div
            role="tablist"
            aria-label="Workspace view"
            className="inline-flex items-center gap-0.5"
          >
            {showEnhancedOption ? (
              <Popover
                open={notebookMenuOpen}
                onOpenChange={setNotebookMenuOpen}
                align="start"
                className="w-[180px]"
                trigger={
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isNotesVisible}
                    aria-haspopup="menu"
                    aria-expanded={notebookMenuOpen}
                    onClick={handleNotesTabClick}
                    className={`relative inline-flex items-center gap-1 rounded-full px-2.5 py-[4.5px] text-[12px] leading-none transition-colors cursor-pointer select-none ${
                      isNotesVisible
                        ? "text-[var(--accent)] font-semibold"
                        : "text-[var(--ink-secondary)] font-medium hover:text-[var(--ink)]"
                    }`}
                  >
                    {isNotesVisible && (
                      <motion.span
                        layoutId={`workspace-view-${session.id}`}
                        transition={springSnappy}
                        className="absolute inset-0 rounded-full bg-[var(--accent-soft)]"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1">
                      <span>{notesTabLabel}</span>
                      {statusDot}
                      <ChevronDown
                        className={`h-3 w-3 opacity-75 transition-transform duration-150 ${
                          notebookMenuOpen ? "rotate-180" : ""
                        }`}
                        strokeWidth={2}
                      />
                    </span>
                  </button>
                }
              >
                <div role="menu" aria-label="Note version" className="flex flex-col">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeTab === "notes"}
                    onClick={() => handleSelectNotebookTab("notes")}
                    className={`w-full flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] transition-colors cursor-pointer ${
                      activeTab === "notes"
                        ? "bg-[var(--accent-soft)] text-[var(--ink)] font-medium"
                        : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span>My notes</span>
                    {activeTab === "notes" && (
                      <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeTab === "enhanced"}
                    onClick={() => handleSelectNotebookTab("enhanced")}
                    className={`w-full flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] transition-colors cursor-pointer ${
                      activeTab === "enhanced"
                        ? "bg-[var(--accent-soft)] text-[var(--ink)] font-medium"
                        : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span>Enhanced</span>
                      {statusDot}
                    </span>
                    {activeTab === "enhanced" && (
                      <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                    )}
                  </button>
                </div>
              </Popover>
            ) : (
              <button
                type="button"
                role="tab"
                aria-selected={isNotesVisible}
                onClick={handleNotesTabClick}
                className={`relative inline-flex items-center gap-1.5 rounded-full px-2.5 py-[4.5px] text-[12px] leading-none transition-colors cursor-pointer select-none ${
                  isNotesVisible
                    ? "text-[var(--accent)] font-semibold"
                    : "text-[var(--ink-secondary)] font-medium hover:text-[var(--ink)]"
                }`}
              >
                {isNotesVisible && (
                  <motion.span
                    layoutId={`workspace-view-${session.id}`}
                    transition={springSnappy}
                    className="absolute inset-0 rounded-full bg-[var(--accent-soft)]"
                  />
                )}
                <span className="relative z-10">Notes</span>
              </button>
            )}

            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "transcript"}
              onClick={() => {
                setNotebookMenuOpen(false);
                onViewModeChange("transcript");
              }}
              className={`relative inline-flex items-center gap-1.5 rounded-full px-2.5 py-[4.5px] text-[12px] leading-none transition-colors cursor-pointer select-none ${
                viewMode === "transcript"
                  ? "text-[var(--accent)] font-semibold"
                  : "text-[var(--ink-secondary)] font-medium hover:text-[var(--ink)]"
              }`}
            >
              {viewMode === "transcript" && (
                <motion.span
                  layoutId={`workspace-view-${session.id}`}
                  transition={springSnappy}
                  className="absolute inset-0 rounded-full bg-[var(--accent-soft)]"
                />
              )}
              <span className="relative z-10">Transcript</span>
            </button>
          </div>

          <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[var(--line)]" />

          <button
            type="button"
            aria-label="Split view"
            aria-pressed={viewMode === "split"}
            title={viewMode === "split" ? "Close split view" : "Split view"}
            onClick={() => {
              setNotebookMenuOpen(false);
              onViewModeChange(viewMode === "split" ? "notes" : "split");
            }}
            className={`inline-flex h-[21px] items-center justify-center rounded-full px-2 transition-colors cursor-pointer select-none ${
              viewMode === "split"
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" strokeWidth={1.85} />
          </button>
        </div>

        {/* Right: quiet save status + ••• session options popover */}
        <div className="flex items-center gap-2 shrink-0 text-[11.5px]">
          {saveError ? (
            <button
              type="button"
              onClick={() => {
                void flushMeetingNotes(session.id);
                void flushEnhancedNotes(session.id);
              }}
              className="inline-flex items-center gap-1.5 text-[var(--danger)] hover:underline cursor-pointer"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
              <span>Retry save</span>
            </button>
          ) : isSaving ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              <span>Saving…</span>
            </span>
          ) : null}

          <Popover
            open={menuOpen}
            onOpenChange={(open) => {
              setMenuOpen(open);
              if (!open) {
                setHistoryOpen(false);
              }
            }}
            align="end"
            className="w-[224px]"
            trigger={
              <IconButton
                size="sm"
                active={menuOpen}
                aria-label="Session options"
                onClick={() => setMenuOpen((v) => !v)}
              >
                <MoreHorizontal className="h-4 w-4" />
              </IconButton>
            }
          >
            {/* Version history submenu */}
            {versionHistory.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setHistoryOpen((v) => !v)}
                  className="w-full flex items-center justify-between rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <History className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                    <span>Version history</span>
                  </span>
                  <ChevronRight
                    className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform ${
                      historyOpen ? "rotate-90" : ""
                    }`}
                  />
                </button>
                {historyOpen && (
                  <div className="my-1 ml-2 border-l border-[var(--line)] pl-2 space-y-0.5 max-h-[160px] overflow-y-auto">
                    {versionHistory.map((ver, idx) => (
                      <button
                        key={`${ver.updated || idx}-${idx}`}
                        type="button"
                        onClick={() => {
                          handleCloseMenu();
                          void revertSummaryVersion(session.id, idx);
                        }}
                        className="w-full flex flex-col items-start rounded-md px-2 py-1 text-left text-[11.5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                      >
                        <span className="font-medium">
                          {ver.updated ? formatShortDate(ver.updated) : `Version ${idx + 1}`}
                        </span>
                        {ver.model && (
                          <span className="text-[10.5px] text-[var(--ink-muted)]">
                            {ver.model}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
                <div className="my-1 border-t border-[var(--line)]" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                handleCloseMenu();
                void bridge.rpc("reveal", session.id);
              }}
              className="w-full flex items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>Open media / source</span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleCloseMenu();
                void bridge.rpc("reveal", "");
              }}
              className="w-full flex items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>Open transcript folder</span>
            </button>

            <div className="my-1 border-t border-[var(--line)]" />

            <button
              type="button"
              onClick={handleDelete}
              className="w-full flex items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete session</span>
            </button>
          </Popover>
        </div>
      </div>
    </header>
  );
}
