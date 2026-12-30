import { AnimatePresence, motion } from "motion/react";
import type { Session, SessionViewMode } from "@/bridge/types";
import { standard } from "@/design/motion";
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
  const enhancedDrafts = useTalaStore((s) => s.enhancedDrafts);
  const generatingSummaryIds = useTalaStore((s) => s.generatingSummaryIds);
  const meetingSummary = useTalaStore((s) => s.meetingSummary);

  const setSessionViewMode = useTalaStore((s) => s.setSessionViewMode);
  const setNotebookTab = useTalaStore((s) => s.setNotebookTab);
  const updateMeetingDraft = useTalaStore((s) => s.updateMeetingDraft);

  if (!session) return null;

  const viewMode: SessionViewMode =
    sessionViewOverrides[session.id] ||
    (session.preferredView as SessionViewMode) ||
    (session.type === "meeting" ? "notes" : "transcript");

  const isEnhancingThis = Boolean(
    generatingSummaryIds[session.id] ||
      (meetingSummary.busy && meetingSummary.sessionId === session.id),
  );
  const enhancedText =
    enhancedDrafts[session.id] !== undefined
      ? enhancedDrafts[session.id]
      : session.meeting?.summary || "";
  const showEnhancedTab = Boolean(enhancedText.trim()) || isEnhancingThis;
  const activeTab: "notes" | "enhanced" =
    showEnhancedTab && notebookTabs[session.id] === "enhanced" ? "enhanced" : "notes";

  const notesValue =
    meetingDrafts[session.id] !== undefined
      ? meetingDrafts[session.id]
      : session.meeting?.notes || "";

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
      {/* Body Layout */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {viewMode === "transcript" ? (
          <div className="h-full overflow-y-auto">
            <div className="max-w-[780px] mx-auto px-[clamp(20px,6vw,64px)] pt-[clamp(20px,3.6vh,36px)] pb-32 flex flex-col min-h-full">
              <SessionHeader
                session={session}
                viewMode={viewMode}
                onViewModeChange={(mode) => setSessionViewMode(session.id, mode)}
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
              <div
                className={
                  viewMode === "split"
                    ? "max-w-[740px] mx-auto px-[clamp(18px,3.6vw,44px)] pt-[clamp(18px,3vh,32px)] pb-32"
                    : "max-w-[780px] mx-auto px-[clamp(20px,6vw,64px)] pt-[clamp(20px,3.6vh,36px)] pb-32"
                }
              >
                <SessionHeader
                  session={session}
                  viewMode={viewMode}
                  onViewModeChange={(mode) => setSessionViewMode(session.id, mode)}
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
