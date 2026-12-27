import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { Session } from "@/bridge/types";
import { bridge } from "@/bridge/client";
import { formatClock, formatShortDate, renderMarkdownToHTML } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";
import { NotebookEditor } from "./NotebookEditor";

interface EnhancedViewProps {
  session: Session;
}

export function EnhancedView({ session }: EnhancedViewProps) {
  const meetingSummary = useTalaStore((s) => s.meetingSummary);
  const meetingTemplates = useTalaStore((s) => s.meetingTemplates);
  const generatingSummaryIds = useTalaStore((s) => s.generatingSummaryIds);
  const enhancedDrafts = useTalaStore((s) => s.enhancedDrafts);
  const enhancedSaveErrors = useTalaStore((s) => s.enhancedSaveErrors);
  const summaryNotices = useTalaStore((s) => s.summaryNotices);
  const cleanupModel = useTalaStore((s) => s.cleanupModel);
  const updateEnhancedDraft = useTalaStore((s) => s.updateEnhancedDraft);
  const discardEnhancedDraft = useTalaStore((s) => s.discardEnhancedDraft);
  const flushEnhancedNotes = useTalaStore((s) => s.flushEnhancedNotes);
  const enhanceMeeting = useTalaStore((s) => s.enhanceMeeting);
  const jumpToCitation = useTalaStore((s) => s.jumpToCitation);
  const openSettings = useTalaStore((s) => s.openSettings);
  const pushToast = useTalaStore((s) => s.pushToast);

  const [citationsExpanded, setCitationsExpanded] = useState(true);
  const [downloadingModel, setDownloadingModel] = useState(false);

  const isStreaming = Boolean(
    meetingSummary.busy && meetingSummary.sessionId === session.id,
  );
  const isGenerating = Boolean(generatingSummaryIds[session.id] || isStreaming);

  const savedSummary = session.meeting?.summary || "";
  const draftText = enhancedDrafts[session.id];
  const enhancedText = draftText !== undefined ? draftText : savedSummary;
  const isDirty = draftText !== undefined && draftText !== savedSummary;
  const saveError = enhancedSaveErrors[session.id];
  const notice = summaryNotices[session.id];
  const isStale = Boolean(session.meeting?.summaryStale) && !isGenerating;
  const evidence = session.meeting?.evidence || [];
  const defaultTemplateId =
    session.meeting?.templateId || meetingTemplates[0]?.id || "topic-refined";

  const streamingHtml = useMemo(() => {
    if (!isStreaming || !meetingSummary.preview) return "";
    return renderMarkdownToHTML(meetingSummary.preview);
  }, [isStreaming, meetingSummary.preview]);

  const handleDownloadModel = async () => {
    if (!cleanupModel) return;
    setDownloadingModel(true);
    try {
      await bridge.rpc("downloadModel", cleanupModel.id);
      pushToast(`Downloading ${cleanupModel.name}`);
    } catch {
      openSettings("models");
    } finally {
      setDownloadingModel(false);
    }
  };

  // State 1: Live streaming enhancement preview
  if (isStreaming || (isGenerating && !enhancedText)) {
    if (streamingHtml) {
      return (
        <div
          className="tala-prose selectable opacity-90"
          dangerouslySetInnerHTML={{ __html: streamingHtml }}
        />
      );
    }
    return (
      <div className="space-y-3 pt-2" aria-busy="true">
        <div className="h-3.5 w-2/5 rounded-[5px] bg-[var(--surface-soft)]" />
        <div className="h-3.5 w-5/6 rounded-[5px] bg-[var(--surface-soft)]" />
        <div className="h-3.5 w-3/5 rounded-[5px] bg-[var(--surface-soft)]" />
      </div>
    );
  }

  // State 2: Calm left-aligned empty prompt
  if (!enhancedText.trim()) {
    const needsSetup = !meetingSummary.ready && !meetingSummary.provider;
    return (
      <div className="pt-2 space-y-3">
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Enhance your notes with the transcript.
        </p>

        {notice && (
          <p className="text-[12.5px] text-[var(--ink-muted)]">{notice}</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {needsSetup ? (
            <>
              <button
                type="button"
                onClick={() => openSettings("notes")}
                className="inline-flex h-8 items-center rounded-[7px] bg-[var(--primary)] px-3.5 text-[12.5px] font-semibold text-[var(--primary-ink)] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
              >
                Set up AI
              </button>
              {cleanupModel && (
                <button
                  type="button"
                  disabled={downloadingModel}
                  onClick={() => void handleDownloadModel()}
                  className="text-[12.5px] text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:underline transition-colors cursor-pointer disabled:opacity-50"
                >
                  {downloadingModel ? "Starting download…" : "Download local model"}
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => void enhanceMeeting(session.id, defaultTemplateId)}
              className="inline-flex h-8 items-center rounded-[7px] bg-[var(--primary)] px-3.5 text-[12.5px] font-semibold text-[var(--primary-ink)] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
            >
              Enhance
            </button>
          )}
        </div>
      </div>
    );
  }

  // State 3: Enhanced notes exist (editable WYSIWYG + citations)
  return (
    <div className="space-y-4">
      {/* Plain inline status notices */}
      {(notice || isStale || saveError || isDirty) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
          {notice && (
            <span className="text-[var(--ink-secondary)]">{notice}</span>
          )}
          {isStale && (
            <span className="text-[var(--warning)]">
              Out of date ·{" "}
              <button
                type="button"
                onClick={() => void enhanceMeeting(session.id, defaultTemplateId)}
                className="font-medium underline hover:opacity-80 cursor-pointer"
              >
                Re-enhance
              </button>
            </span>
          )}
          {saveError && (
            <span className="text-[var(--danger)]">
              Couldn’t save ·{" "}
              <button
                type="button"
                onClick={() => void flushEnhancedNotes(session.id)}
                className="font-medium underline hover:opacity-80 cursor-pointer"
              >
                Retry
              </button>
            </span>
          )}
          {isDirty && !saveError && (
            <button
              type="button"
              onClick={() => discardEnhancedDraft(session.id)}
              className="text-[var(--ink-muted)] hover:text-[var(--ink)] underline cursor-pointer"
            >
              Discard edits
            </button>
          )}
        </div>
      )}

      {/* Clickable citation chips (no outer box container) */}
      {evidence.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setCitationsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink-secondary)] transition-colors cursor-pointer"
          >
            <span>Sources · {evidence.length}</span>
            {citationsExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {citationsExpanded && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {evidence.map((cite, idx) => (
                <button
                  key={`${cite.segmentId || idx}-${cite.start ?? idx}`}
                  type="button"
                  title={cite.quote || cite.text}
                  onClick={() => jumpToCitation(cite.segmentId, cite.start)}
                  className="inline-flex items-center gap-1.5 max-w-full rounded-[6px] border border-[var(--line)] bg-[var(--surface-soft)] px-2 py-0.5 text-[12px] text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                >
                  {cite.start != null && (
                    <span className="tabular-nums text-[var(--accent)] shrink-0">
                      [{formatClock(cite.start)}]
                    </span>
                  )}
                  <span className="truncate max-w-[240px]">
                    {cite.text || cite.quote}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Editable WYSIWYG enhanced document */}
      <NotebookEditor
        sessionId={session.id}
        docKey={`${session.id}:enhanced`}
        value={enhancedText}
        onChange={(md) => updateEnhancedDraft(session.id, md)}
        placeholder="Enhanced notes will appear here…"
      />

      {/* Quiet provenance footer */}
      {(session.meeting?.summaryModel || session.meeting?.summaryUpdated) && (
        <div className="pt-2 border-t border-[var(--line)] text-[11px] text-[var(--ink-muted)] flex items-center gap-2">
          {session.meeting.summaryModel && <span>{session.meeting.summaryModel}</span>}
          {session.meeting.summaryModel && session.meeting.summaryUpdated && (
            <span aria-hidden="true">·</span>
          )}
          {session.meeting.summaryUpdated && (
            <span>Updated {formatShortDate(session.meeting.summaryUpdated)}</span>
          )}
        </div>
      )}
    </div>
  );
}
