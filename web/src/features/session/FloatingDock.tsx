import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlignLeft,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FileText,
  MessageSquareText,
  Pause,
  Play,
  Send,
  Settings2,
  Share,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type { Session } from "@/bridge/types";
import { bridge } from "@/bridge/client";
import { quick, standard } from "@/design/motion";
import { IconButton, Popover, RingProgress } from "@/design/primitives";
import { formatClock, renderMarkdownToHTML } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";
import { LiveWaveform } from "./LiveWaveform";

interface FloatingDockProps {
  session: Session;
}

export function FloatingDock({ session }: FloatingDockProps) {
  const live = useTalaStore((s) => s.live);
  const meetingSummary = useTalaStore((s) => s.meetingSummary);
  const meetingTemplates = useTalaStore((s) => s.meetingTemplates);
  const askRecipes = useTalaStore((s) => s.askRecipes);
  const meetingAsk = useTalaStore((s) => s.meetingAsk);
  const generatingSummaryIds = useTalaStore((s) => s.generatingSummaryIds);
  const askDrawerOpen = useTalaStore((s) => s.askDrawerOpen);
  const displayMode = useTalaStore((s) => s.displayMode);
  const sessionViewOverrides = useTalaStore((s) => s.sessionViewOverrides);
  const meetingDrafts = useTalaStore((s) => s.meetingDrafts);
  const enhancedDrafts = useTalaStore((s) => s.enhancedDrafts);

  const startRecordingInSession = useTalaStore((s) => s.startRecordingInSession);
  const togglePause = useTalaStore((s) => s.togglePause);
  const stopRecording = useTalaStore((s) => s.stopRecording);
  const enhanceMeeting = useTalaStore((s) => s.enhanceMeeting);
  const cancelEnhance = useTalaStore((s) => s.cancelEnhance);
  const setAskDrawerOpen = useTalaStore((s) => s.setAskDrawerOpen);
  const askMeeting = useTalaStore((s) => s.askMeeting);
  const cancelAsk = useTalaStore((s) => s.cancelAsk);
  const openSettings = useTalaStore((s) => s.openSettings);
  const pushToast = useTalaStore((s) => s.pushToast);
  const setError = useTalaStore((s) => s.setError);

  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState<"notes" | "transcript">("notes");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    session.meeting?.templateId || meetingTemplates[0]?.id || "topic-refined",
  );
  const [askInput, setAskInput] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const askInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelectedTemplateId(
      session.meeting?.templateId || meetingTemplates[0]?.id || "topic-refined",
    );
  }, [session.id, session.meeting?.templateId, meetingTemplates]);

  const isRecordingThis = live.active && live.sessionId === session.id;
  const isRecordingOther = live.active && live.sessionId !== session.id;
  const isEnhancingThis = Boolean(
    generatingSummaryIds[session.id] ||
      (meetingSummary.busy && meetingSummary.sessionId === session.id),
  );
  const askState = meetingAsk[session.id] || { busy: false, text: "", error: "" };

  // Update live clock every 1s while recording this session
  useEffect(() => {
    if (!isRecordingThis) {
      setElapsedSec(0);
      return;
    }
    const computeElapsed = () => {
      if (live.started) {
        const startMs = Date.parse(live.started);
        if (Number.isFinite(startMs)) {
          return Math.max(0, Math.floor((Date.now() - startMs) / 1000));
        }
      }
      return 0;
    };
    setElapsedSec(computeElapsed());
    const id = window.setInterval(() => {
      setElapsedSec(computeElapsed());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecordingThis, live.started]);

  useEffect(() => {
    if (askDrawerOpen) {
      const t = window.setTimeout(() => askInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [askDrawerOpen]);

  const askAnswerHtml = useMemo(
    () => (askState.text ? renderMarkdownToHTML(askState.text) : ""),
    [askState.text],
  );

  const activeTemplate = useMemo(
    () => meetingTemplates.find((t) => t.id === selectedTemplateId),
    [meetingTemplates, selectedTemplateId],
  );

  const activeProviderLabel = meetingSummary.providerName
    ? `${meetingSummary.providerName}${meetingSummary.modelId ? ` · ${meetingSummary.modelId}` : ""}`
    : meetingSummary.ready
      ? "Local model ready"
      : "No model configured";

  const hasAskCapability = Boolean(meetingSummary.provider || meetingSummary.ready);

  const enhancedText =
    enhancedDrafts[session.id] !== undefined
      ? enhancedDrafts[session.id]
      : session.meeting?.summary || "";
  const rawNotesText =
    meetingDrafts[session.id] !== undefined
      ? meetingDrafts[session.id]
      : session.meeting?.notes || "";
  const hasEnhanced = enhancedText.trim().length > 0;
  const hasRawNotes = rawNotesText.trim().length > 0;
  const hasAnyNotes = hasEnhanced || hasRawNotes;
  const segments = session.segments || [];
  const hasTranscript = segments.length > 0;
  const hasTimedSegments = segments.some((seg) => !seg.untimed);
  const hasSubtitleTimings = segments.some(
    (seg) => !seg.untimed && seg.end > seg.start,
  );
  const showNotesSection = session.type === "meeting" || hasAnyNotes;

  const activeViewMode =
    sessionViewOverrides[session.id] ||
    session.preferredView ||
    (session.type === "meeting" ? "notes" : "transcript");

  const effectiveExportTarget: "notes" | "transcript" =
    hasAnyNotes && hasTranscript
      ? exportTarget
      : hasAnyNotes
        ? "notes"
        : "transcript";

  const handleToggleShareMenu = (nextOpen: boolean) => {
    if (nextOpen) {
      if (!hasAnyNotes || (activeViewMode === "transcript" && hasTranscript)) {
        setExportTarget("transcript");
      } else {
        setExportTarget("notes");
      }
    }
    setShareMenuOpen(nextOpen);
  };

  const currentNotesMarkdown = () => {
    if (hasEnhanced) return enhancedText;
    return rawNotesText;
  };

  const handleCopyRich = async () => {
    setShareMenuOpen(false);
    const md = currentNotesMarkdown();
    if (!md.trim()) {
      pushToast("No notes to copy yet");
      return;
    }
    try {
      await bridge.rpc("copyRich", {
        html: renderMarkdownToHTML(md),
        plain: md,
        toast: "Rich notes copied",
      });
    } catch (err) {
      setError(err);
    }
  };

  const handleCopyMode = async (format: string, mode: string) => {
    setShareMenuOpen(false);
    try {
      await bridge.rpc("copy", { id: session.id, format, mode });
    } catch (err) {
      setError(err);
    }
  };

  const handleExport = async (format: "md" | "txt" | "srt" | "vtt") => {
    setShareMenuOpen(false);
    const mode =
      format === "srt" || format === "vtt"
        ? "timestamps"
        : effectiveExportTarget === "notes"
          ? hasEnhanced
            ? "meeting"
            : "meeting-original"
          : displayMode === "continuous" ||
              displayMode === "timestamps" ||
              displayMode === "sources"
            ? displayMode
            : "clean";
    try {
      await bridge.rpc("export", { id: session.id, format, mode });
    } catch (err) {
      setError(err);
    }
  };

  const handleAskSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = askInput.trim();
    if (!q || askState.busy) return;
    setAskInput("");
    void askMeeting(session.id, q);
  };

  const handleCopyAskAnswer = async () => {
    if (!askState.text.trim()) return;
    try {
      await bridge.rpc("copyRich", {
        html: askAnswerHtml,
        plain: askState.text,
        toast: "Answer copied",
      });
    } catch (err) {
      setError(err);
    }
  };

  const dockMode = isRecordingThis
    ? "recording"
    : isEnhancingThis
      ? "enhancing"
      : "idle";

  return (
    <div className="pointer-events-none flex flex-col items-center">
      {/* Ask Tala Drawer — crisp opaque panel directly above the dock */}
      <AnimatePresence>
        {askDrawerOpen && (
          <motion.div
            key="ask-drawer"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={standard}
            className="pointer-events-auto mb-2.5 w-[min(560px,calc(100vw-32px))] tala-panel rounded-[12px] shadow-[var(--shadow-lg)] p-3"
          >
            <div className="flex items-center justify-between mb-2">
              <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Ask Tala</span>
              </div>
              <IconButton
                size="sm"
                aria-label="Close Ask Tala"
                onClick={() => setAskDrawerOpen(false)}
              >
                <X className="h-3.5 w-3.5" />
              </IconButton>
            </div>

            {/* Borderless soft recipe chips */}
            {askRecipes.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-1.5">
                {askRecipes.map((recipe) => (
                  <button
                    key={recipe.id}
                    type="button"
                    disabled={askState.busy}
                    title={recipe.description}
                    onClick={() => void askMeeting(session.id, recipe.label, recipe.id)}
                    className="shrink-0 rounded-[7px] bg-[var(--surface-soft)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors cursor-pointer disabled:opacity-45"
                  >
                    {recipe.label}
                  </button>
                ))}
              </div>
            )}

            {/* Input row */}
            <form onSubmit={handleAskSubmit} className="flex items-center gap-2">
              <input
                ref={askInputRef}
                type="text"
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
                placeholder="Ask about this meeting"
                className="flex-1 h-9 rounded-[7px] bg-[var(--surface-soft)] px-3 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none focus:ring-1 focus:ring-[var(--accent-ring)] transition-shadow"
              />
              {askState.busy ? (
                <button
                  type="button"
                  onClick={() => void cancelAsk(session.id)}
                  className="inline-flex h-9 items-center gap-1 rounded-[7px] bg-[var(--surface-soft)] border border-[var(--line)] px-3 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                >
                  <Square className="h-3 w-3" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!askInput.trim()}
                  aria-label="Send question"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[7px] bg-[var(--primary)] text-[var(--primary-ink)] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            {/* Streaming Markdown answer area below a single hairline */}
            {(askState.text || askState.error || askState.busy) && (
              <div className="mt-3 pt-2.5 border-t border-[var(--line)] max-h-[260px] overflow-y-auto">
                {askState.error ? (
                  <p className="text-[12.5px] text-[var(--danger)]">{askState.error}</p>
                ) : askState.text ? (
                  <>
                    <div
                      className="tala-prose selectable text-[13px] leading-[1.6]"
                      dangerouslySetInnerHTML={{ __html: askAnswerHtml }}
                    />
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {askState.busy ? "Thinking…" : "Grounded in this session"}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyAskAnswer()}
                        className="inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[12px] text-[var(--ink-muted)]">Thinking…</p>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Crisp opaque floating bottom dock */}
      <div className="pointer-events-auto tala-panel rounded-[12px] border-[var(--line-strong)] shadow-[var(--shadow-dock)] px-2 py-1.5 flex items-center gap-1">
        {dockMode === "recording" ? (
          <motion.div
            key="dock-recording"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={quick}
            className="flex items-center gap-2 px-1"
          >
              <LiveWaveform paused={live.paused} barCount={14} />
              <span className="text-[13px] font-semibold tabular-nums text-[var(--ink)] min-w-[44px]">
                {formatClock(elapsedSec)}
              </span>

              <div className="h-4 w-px bg-[var(--line)] mx-0.5" />

              <button
                type="button"
                aria-label={live.paused ? "Resume recording" : "Pause recording"}
                title={live.paused ? "Resume" : "Pause"}
                onClick={() => void togglePause()}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] border border-[var(--line)] text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
              >
                {live.paused ? (
                  <Play className="h-3.5 w-3.5" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void stopRecording()}
                aria-label="Stop recording"
                className="inline-flex h-7 items-center gap-1.5 rounded-[7px] border border-[var(--danger)]/40 px-2.5 text-[12px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Stop</span>
              </button>

              {hasAskCapability && (
                <IconButton
                  size="sm"
                  active={askDrawerOpen}
                  aria-label="Ask Tala"
                  tooltip="Ask Tala (⌘J)"
                  onClick={() => setAskDrawerOpen(!askDrawerOpen)}
                >
                  <MessageSquareText className="h-3.5 w-3.5" />
                </IconButton>
              )}
          </motion.div>
        ) : dockMode === "enhancing" ? (
          <motion.div
            key="dock-enhancing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={quick}
            className="flex items-center gap-2 px-2 py-0.5"
          >
              <RingProgress progress={0.3} size={15} strokeWidth={2} indeterminate />
              <span className="text-[12.5px] font-medium text-[var(--ink)] leading-none">
                Enhancing…
              </span>
              <IconButton
                size="sm"
                aria-label="Cancel enhancement"
                tooltip="Cancel"
                onClick={() => void cancelEnhance(session.id)}
              >
                <X className="h-3.5 w-3.5" />
              </IconButton>
          </motion.div>
        ) : (
          <motion.div
            key="dock-idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={quick}
            className="flex items-center gap-1.5"
          >
              {/* Record */}
              <button
                type="button"
                disabled={isRecordingOther}
                title={
                  isRecordingOther
                    ? "Stop the active recording before starting another"
                    : "Record into this session"
                }
                onClick={() => void startRecordingInSession(session.id)}
                className="inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none"
              >
                <span className="h-[7px] w-[7px] rounded-full bg-[var(--danger)]" />
                <span>Record</span>
              </button>

              <div className="h-4 w-px bg-[var(--line)]" />

              {/* Enhance (the ONLY filled button) */}
              <div className="inline-flex items-center rounded-[7px] bg-[var(--primary)] text-[var(--primary-ink)]">
                <button
                  type="button"
                  title={
                    activeTemplate
                      ? `Enhance with ${activeTemplate.name}`
                      : "Enhance notes"
                  }
                  onClick={() => void enhanceMeeting(session.id, selectedTemplateId)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-l-[7px] pl-3 pr-2 text-[12.5px] font-semibold hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Enhance</span>
                </button>
                <span className="h-4 w-px bg-[var(--primary-ink)]/25" />
                <Popover
                  open={templateMenuOpen}
                  onOpenChange={setTemplateMenuOpen}
                  side="top"
                  align="center"
                  className="w-[240px]"
                  trigger={
                    <button
                      type="button"
                      aria-label="Choose enhancement template"
                      onClick={() => setTemplateMenuOpen((v) => !v)}
                      className="inline-flex h-8 w-7 items-center justify-center rounded-r-[7px] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  }
                >
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)]">
                    Template
                  </div>
                  <div className="flex flex-col">
                    {meetingTemplates.map((tpl) => {
                      const active = tpl.id === selectedTemplateId;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setSelectedTemplateId(tpl.id);
                            setTemplateMenuOpen(false);
                          }}
                          className={`flex items-start justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                            active
                              ? "bg-[var(--accent-soft)] text-[var(--ink)]"
                              : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                          }`}
                        >
                          <span className="flex flex-col leading-tight">
                            <span className="text-[12.5px] font-medium">{tpl.name}</span>
                            {tpl.description && (
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                {tpl.description}
                              </span>
                            )}
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 mt-0.5 text-[var(--accent)] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1 pt-1.5 border-t border-[var(--line)] px-2.5 pb-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)] truncate">
                      {activeProviderLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateMenuOpen(false);
                        openSettings("notes");
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline shrink-0 cursor-pointer"
                    >
                      <Settings2 className="h-3 w-3" />
                      <span>AI</span>
                    </button>
                  </div>
                </Popover>
              </div>

              <div className="h-4 w-px bg-[var(--line)]" />

              {/* Ask button */}
              <button
                type="button"
                title="Ask Tala (⌘J)"
                onClick={() => setAskDrawerOpen(!askDrawerOpen)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                  askDrawerOpen
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)]"
                }`}
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span>Ask</span>
              </button>

              {/* Copy & Export Popover */}
              <Popover
                open={shareMenuOpen}
                onOpenChange={handleToggleShareMenu}
                side="top"
                align="end"
                className="w-[260px]"
                trigger={
                  <IconButton
                    active={shareMenuOpen}
                    aria-label="Copy or export"
                    tooltip="Copy & Export"
                    onClick={() => handleToggleShareMenu(!shareMenuOpen)}
                    className="h-8 w-8 rounded-[7px]"
                  >
                    <Share className="h-3.5 w-3.5" />
                  </IconButton>
                }
              >
                <div className="px-2.5 pt-1 pb-1 text-[11px] font-medium text-[var(--ink-muted)]">
                  Copy to clipboard
                </div>

                {showNotesSection && (
                  <>
                    <button
                      type="button"
                      disabled={!hasAnyNotes}
                      onClick={() => void handleCopyRich()}
                      className="w-full flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                        <span className="truncate">Rich text</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                        {hasEnhanced ? "Enhanced" : "Notes"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!hasEnhanced}
                      onClick={() => void handleCopyMode("md", "meeting")}
                      className="w-full flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                        <span className="truncate">Enhanced notes</span>
                      </span>
                      <span className="shrink-0 text-[11px] font-mono text-[var(--ink-muted)]">
                        .md
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!hasRawNotes}
                      onClick={() => void handleCopyMode("md", "meeting-original")}
                      className="w-full flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                        <span className="truncate">My notes</span>
                      </span>
                      <span className="shrink-0 text-[11px] font-mono text-[var(--ink-muted)]">
                        .md
                      </span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={!hasTranscript}
                  onClick={() => void handleCopyMode("txt", "clean")}
                  className="w-full flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <AlignLeft className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                    <span className="truncate">Clean transcript</span>
                  </span>
                  <span className="shrink-0 text-[11px] font-mono text-[var(--ink-muted)]">
                    .txt
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!hasTranscript || !hasTimedSegments}
                  onClick={() => void handleCopyMode("txt", "timestamps")}
                  className="w-full flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                    <span className="truncate">Timestamped transcript</span>
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--ink-muted)]">
                    00:00
                  </span>
                </button>

                <div className="my-1.5 border-t border-[var(--line)]" />

                <div className="flex items-center justify-between gap-2 px-2 pb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    <Download className="h-3 w-3" />
                    <span>Export file</span>
                  </span>
                  {hasAnyNotes && hasTranscript && (
                    <div
                      role="tablist"
                      aria-label="Export content"
                      className="inline-flex items-center rounded-[6px] border border-[var(--line)] bg-[var(--surface-soft)] p-[2px]"
                    >
                      {(
                        [
                          { id: "notes", label: "Notes" },
                          { id: "transcript", label: "Transcript" },
                        ] as const
                      ).map((opt) => {
                        const active = effectiveExportTarget === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setExportTarget(opt.id)}
                            className={`rounded-[4px] px-1.5 py-[2px] text-[10.5px] leading-none transition-colors cursor-pointer ${
                              active
                                ? "bg-[var(--bg)] text-[var(--ink)] font-semibold"
                                : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {effectiveExportTarget === "notes" ? (
                  <div className="grid grid-cols-2 gap-1 px-1 pb-0.5">
                    {(
                      [
                        { id: "md", label: "Markdown", ext: ".md" },
                        { id: "txt", label: "Plain text", ext: ".txt" },
                      ] as const
                    ).map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        disabled={!hasAnyNotes}
                        onClick={() => void handleExport(fmt.id)}
                        className="flex items-center justify-between rounded-[6px] bg-[var(--surface-soft)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                      >
                        <span>{fmt.label}</span>
                        <span className="font-mono text-[10.5px] text-[var(--ink-muted)]">
                          {fmt.ext}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-1 px-1 pb-0.5">
                    {(
                      [
                        { id: "md", label: ".md", timedOnly: false },
                        { id: "txt", label: ".txt", timedOnly: false },
                        { id: "srt", label: ".srt", timedOnly: true },
                        { id: "vtt", label: ".vtt", timedOnly: true },
                      ] as const
                    ).map((fmt) => {
                      const disabled =
                        !hasTranscript || (fmt.timedOnly && !hasSubtitleTimings);
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          disabled={disabled}
                          title={
                            fmt.timedOnly && !hasSubtitleTimings
                              ? "Requires timed transcript segments"
                              : `Export transcript as ${fmt.label}`
                          }
                          onClick={() => void handleExport(fmt.id)}
                          className="rounded-[6px] bg-[var(--surface-soft)] py-1.5 font-mono text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                        >
                          {fmt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Popover>
          </motion.div>
        )}
      </div>
    </div>
  );
}
