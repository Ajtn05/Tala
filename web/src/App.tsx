import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Upload } from "lucide-react";
import { bridge } from "@/bridge/client";
import { UI_ZOOM_STEP } from "@/bridge/preferences";
import { fadeSlideUp, quick } from "@/design/motion";
import { HomeView } from "@/features/home/HomeView";
import { WalkthroughModal } from "@/features/onboarding/WalkthroughModal";
import { SessionWorkspace } from "@/features/session/SessionWorkspace";
import { SettingsSheet } from "@/features/settings/SettingsSheet";
import { CommandPalette } from "@/features/shell/CommandPalette";
import { ErrorBanner } from "@/features/shell/ErrorBanner";
import { ModelPickerModal } from "@/features/shell/ModelPickerModal";
import { Titlebar } from "@/features/shell/Titlebar";
import { ToastStack } from "@/features/shell/ToastStack";
import { useTalaStore } from "@/store/useTalaStore";

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("input, textarea, select, [contenteditable='true'], .ProseMirror")) {
    return true;
  }
  return false;
}

function isFileDrag(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes("Files");
}

function extractHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

export function App() {
  const init = useTalaStore((s) => s.init);
  const activeView = useTalaStore((s) => s.activeView);
  const selectedSession = useTalaStore((s) => s.selectedSession);

  const [draggingFiles, setDraggingFiles] = useState(false);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    void init();
  }, [init]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = useTalaStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && !e.altKey) {
        if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") {
          e.preventDefault();
          state.adjustUiZoom(UI_ZOOM_STEP);
          return;
        }
        if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") {
          e.preventDefault();
          state.adjustUiZoom(-UI_ZOOM_STEP);
          return;
        }
        if ((e.key === "0" || e.code === "Numpad0") && !e.shiftKey) {
          e.preventDefault();
          state.resetUiZoom();
          return;
        }
      }

      if (mod && key === "k") {
        e.preventDefault();
        if (state.settingsOpen) state.closeSettings();
        state.setCommandPaletteOpen(!state.commandPaletteOpen);
        return;
      }

      if (mod && key === ",") {
        e.preventDefault();
        if (state.settingsOpen) state.closeSettings();
        else state.openSettings();
        return;
      }

      const overlayOpen =
        state.commandPaletteOpen ||
        state.settingsOpen ||
        state.walkthroughOpen ||
        state.modelPickerModalOpen;

      if (mod && key === "n" && !overlayOpen) {
        e.preventDefault();
        void state.createMeetingNote({ autoRecord: false });
        return;
      }

      if (mod && key === "j" && !overlayOpen && state.activeView === "session") {
        e.preventDefault();
        state.setAskDrawerOpen(!state.askDrawerOpen);
        return;
      }

      if (mod && key === "f" && !overlayOpen) {
        e.preventDefault();
        if (state.activeView === "home") {
          window.dispatchEvent(new CustomEvent("tala:focus-search"));
        } else if (state.selectedSession) {
          const sel = state.selectedSession;
          const currentMode =
            state.sessionViewOverrides[sel.id] ||
            sel.preferredView ||
            (sel.type === "meeting" ? "notes" : "transcript");
          if (currentMode === "notes") {
            state.setSessionViewMode(sel.id, "split");
          }
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent("tala:focus-transcript-search"));
          }, 40);
        }
        return;
      }

      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !overlayOpen &&
        state.activeView === "session" &&
        !isEditableElement(e.target) &&
        !(e.target instanceof Element && e.target.closest("[role='dialog']"))
      ) {
        if (state.askDrawerOpen) {
          state.setAskDrawerOpen(false);
        } else {
          state.goHome();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Native file drag-and-drop overlay
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDraggingFiles(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setDraggingFiles(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDraggingFiles(false);
      bridge.fire("droppedFiles");
    };

    document.addEventListener("dragenter", onDragEnter);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("dragleave", onDragLeave);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("dragenter", onDragEnter);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("dragleave", onDragLeave);
      document.removeEventListener("drop", onDrop);
    };
  }, []);

  // Smart URL paste listener on Home
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const state = useTalaStore.getState();
      if (state.activeView !== "home") return;
      if (
        state.settingsOpen ||
        state.commandPaletteOpen ||
        state.walkthroughOpen ||
        state.modelPickerModalOpen
      ) {
        return;
      }
      if (isEditableElement(document.activeElement) || isEditableElement(e.target)) {
        return;
      }
      const text = e.clipboardData?.getData("text/plain") || "";
      const url = extractHttpUrl(text);
      if (!url) return;
      e.preventDefault();
      void state.fetchUrlMeta(url);
    };

    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)] ${
          draggingFiles ? "file-drag-active" : ""
        }`}
      >
        <Titlebar />
        <ErrorBanner />

        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <AnimatePresence mode="popLayout" initial={false}>
            {activeView === "session" && selectedSession ? (
              <motion.div
                key={`session-${selectedSession.id}`}
                variants={fadeSlideUp}
                initial="initial"
                animate="animate"
                exit="exit"
                className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
              >
                <SessionWorkspace />
              </motion.div>
            ) : (
              <motion.div
                key="home"
                variants={fadeSlideUp}
                initial="initial"
                animate="animate"
                exit="exit"
                className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
              >
                <HomeView />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Subtle opaque drag-and-drop overlay */}
        <AnimatePresence>
          {draggingFiles && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={quick}
              className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg)]/88"
            >
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 2 }}
                transition={quick}
                className="tala-panel flex flex-col items-center gap-2.5 rounded-[12px] px-8 py-6 shadow-[var(--shadow-lg)]"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-[var(--surface-soft)] text-[var(--accent)]">
                  <Upload className="h-5 w-5" strokeWidth={1.9} />
                </div>
                <p className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--ink)]">
                  Drop audio or video to transcribe
                </p>
                <p className="text-[12px] text-[var(--ink-secondary)]">
                  Release to add files to your import queue
                </p>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Global overlays */}
        <CommandPalette />
        <SettingsSheet />
        <ModelPickerModal />
        <WalkthroughModal />
        <ToastStack />
      </div>
    </MotionConfig>
  );
}
