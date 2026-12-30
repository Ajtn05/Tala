import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { bridge } from "@/bridge/client";
import type { Session } from "@/bridge/types";
import { formatClock, formatShortDate, renderMarkdownToHTML } from "@/lib/format";
import { isSessionTranscribing } from "@/lib/sessions";
import { useTalaStore } from "@/store/useTalaStore";
import { NotebookEditor } from "./NotebookEditor";

interface EnhancedViewProps {
  session: Session;
}

export function EnhancedView({ session }: EnhancedViewProps) {
  const jobs = useTalaStore((s) => s.jobs);
  const meetingSummary = useTalaStore((s) => s.meetingSummary);
  const meetingTemplates = useTalaStore((s) => s.meetingTemplates);
  const generatingSummaryIds = useTalaStore((s) => s.generatingSummaryIds);
  const enhancedDrafts = useTalaStore((s) => s.enhancedDrafts);
  const enhancedSaveErrors = useTalaStore((s) => s.enhancedSaveErrors);
  const summaryNotices = useTalaStore((s) => s.summaryNotices);
  const updateEnhancedDraft = useTalaStore((s) => s.updateEnhancedDraft);
  const discardEnhancedDraft = useTalaStore((s) => s.discardEnhancedDraft);
  const flushEnhancedNotes = useTalaStore((s) => s.flushEnhancedNotes);
  const enhanceMeeting = useTalaStore((s) => s.enhanceMeeting);
  const jumpToCitation = useTalaStore((s) => s.jumpToCitation);

  const [citationsExpanded, setCitationsExpanded] = useState(false);

  useEffect(() => {
    setCitationsExpanded(false);
  }, [session.id]);

  const handleStreamingLinkClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest("a");
    if (!anchor) return;
    const href = anchor.getAttribute("href") || "";
    if (!/^https?:\/\//i.test(href)) return;
    try {
      const parsed = new URL(href);
      if (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        !parsed.username &&
        !parsed.password
      ) {
        e.preventDefault();
        void bridge.rpc("openSignIn", { url: href, browser: "other" });
      }
    } catch {
      // ignore invalid URLs
    }
  };

  const isTranscribing = isSessionTranscribing(session, jobs);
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

  // State 1: Live streaming enhancement preview
  if (isStreaming || (isGenerating && !enhancedText)) {
    if (streamingHtml) {
      return (
        <div
          className="tala-prose selectable opacity-90"
          onClick={handleStreamingLinkClick}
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

  // State 2: Quiet empty fallback (no redundant Enhance button; enhancement lives in the dock)
  if (!enhancedText.trim()) {
    return (
      <div className="pt-2 space-y-2">
        <p className="text-[14px] text-[var(--ink-secondary)]">
          No enhanced notes yet.
        </p>
        {notice && (
          <p className="text-[12.5px] text-[var(--ink-muted)]">{notice}</p>
        )}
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
                disabled={isTranscribing}
                title={
                  isTranscribing
                    ? "Available once transcription finishes"
                    : "Re-enhance notes with the latest transcript"
                }
                onClick={() => void enhanceMeeting(session.id, defaultTemplateId)}
                className="font-medium underline hover:opacity-80 disabled:opacity-45 disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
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
            aria-expanded={citationsExpanded}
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
