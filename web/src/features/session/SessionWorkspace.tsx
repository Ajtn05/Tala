import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ChevronRight,
  ExternalLink,
  FolderOpen,
  History,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import type { Session, SessionViewMode } from "@/bridge/types";
import { bridge } from "@/bridge/client";
import { standard } from "@/design/motion";
import { IconButton, Popover, SegmentedControl } from "@/design/primitives";
import { formatShortDate } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";
import { EnhancedView } from "./EnhancedView";
import { FloatingDock } from "./FloatingDock";
import { NotebookEditor } from "./NotebookEditor";
import { SessionHeader } from "./SessionHeader";
import { TranscriptPane } from "./TranscriptPane";

interface SessionWorkspaceProps {
  session?: Session;
}

export function SessionWorkspace({ session: sessionProp }: SessionWorkspaceProps) {
  const storeSession = useTalaStore((s) => s.selectedSession);
  const session = sessionProp ?? storeSession;
  const sessionViewOverrides = useTalaStore((s) => s.sessionViewOverrides);
  const notebookTabs = useTalaStore((s) => s.notebookTabs);
  const meetingDrafts = useTalaStore((s) => s.meetingDrafts);
  const savingNotes = useTalaStore((s) => s.savingNotes);
  const savingEnhanced = useTalaStore((s) => s.savingEnhanced);
  const noteSaveErrors = useTalaStore((s) => s.noteSaveErrors);
  const enhancedSaveErrors = useTalaStore((s) => s.enhancedSaveErrors);

  const setSessionViewMode = useTalaStore((s) => s.setSessionViewMode);
  const setNotebookTab = useTalaStore((s) => s.setNotebookTab);
  const updateMeetingDraft = useTalaStore((s) => s.updateMeetingDraft);
  const flushMeetingNotes = useTalaStore((s) => s.flushMeetingNotes);
  const flushEnhancedNotes = useTalaStore((s) => s.flushEnhancedNotes);
  const revertSummaryVersion = useTalaStore((s) => s.revertSummaryVersion);
  const deleteSession = useTalaStore((s) => s.deleteSession);

  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  if (!session) return null;

  const viewMode: SessionViewMode =
    sessionViewOverrides[session.id] ||
    (session.preferredView as SessionViewMode) ||
    (session.type === "meeting" ? "notes" : "transcript");

  const activeTab: "notes" | "enhanced" = notebookTabs[session.id] || "notes";

  const notesValue =
    meetingDrafts[session.id] !== undefined
      ? meetingDrafts[session.id]
      : session.meeting?.notes || "";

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

  const notebookContent =
    activeTab === "enhanced" ? (
      <EnhancedView session={session} />
    ) : (
      <NotebookEditor
        sessionId={session.id}
        value={notesValue}
        onChange={(md) => updateMeetingDraft(session.id, md)}
      />
    );

  return (
    <div className="relative flex flex-col h-full min-h-0 overflow-hidden">
      {/* Minimal flat workspace sub-header */}
      <div className="h-12 shrink-0 px-5 flex items-center justify-between">
        {/* Left: quiet save state only when saving or errored */}
        <div className="flex items-center gap-1.5 text-[11.5px]">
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
        </div>

        {/* Right: text-only view switcher + ••• actions popover */}
        <div className="flex items-center gap-1.5">
          <SegmentedControl<SessionViewMode>
            layoutId="session-view-mode"
            size="xs"
            ariaLabel="Workspace view"
            value={viewMode}
            onChange={(mode) => setSessionViewMode(session.id, mode)}
            options={[
              { value: "notes", label: "Notes" },
              { value: "split", label: "Split" },
              { value: "transcript", label: "Transcript" },
            ]}
          />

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

      {/* Body Layout */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {viewMode === "transcript" ? (
          <div className="h-full overflow-y-auto">
            <div className="max-w-[820px] mx-auto px-6 pt-2 pb-28 flex flex-col min-h-full">
              <SessionHeader
                session={session}
                viewMode={viewMode}
                activeTab={activeTab}
                onTabChange={(tab) => setNotebookTab(session.id, tab)}
              />
              <div className="flex-1 min-h-0">
                <TranscriptPane session={session} />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row h-full min-h-0 overflow-hidden">
            {/* Left / main calm paper canvas — no layout prop so TipTap text never stretches */}
            <div className="flex-1 min-w-0 min-h-0 overflow-y-auto">
              <div className="max-w-[760px] mx-auto px-6 pt-2 pb-28">
                <SessionHeader
                  session={session}
                  viewMode={viewMode}
                  activeTab={activeTab}
                  onTabChange={(tab) => setNotebookTab(session.id, tab)}
                />
                {notebookContent}
              </div>
            </div>

            {/* Right crisp slide-in TranscriptPane in Split mode (~52/48 split) */}
            <AnimatePresence initial={false}>
              {viewMode === "split" && (
                <motion.aside
                  key="split-transcript"
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  transition={standard}
                  className="shrink-0 w-full sm:w-[48%] sm:min-w-[280px] h-[42%] sm:h-full border-t sm:border-t-0 sm:border-l border-[var(--line)] bg-[var(--bg)] min-h-0"
                >
                  <TranscriptPane session={session} compact />
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Anchored Morphing Floating Bottom Dock */}
      <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-30 w-full flex justify-center pointer-events-none px-4">
        <FloatingDock session={session} />
      </div>
    </div>
  );
}
