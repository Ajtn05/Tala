import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronsDown,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import type { DisplayMode, Segment, Session } from "@/bridge/types";
import { bridge } from "@/bridge/client";
import { IconButton, Popover } from "@/design/primitives";
import { formatClock } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";

interface TranscriptPaneProps {
  session: Session;
  compact?: boolean;
}

const DISPLAY_OPTIONS: { value: DisplayMode; label: string }[] = [
  { value: "clean", label: "Paragraphs" },
  { value: "continuous", label: "Single line" },
  { value: "timestamps", label: "Timestamps" },
  { value: "sources", label: "Sources + timestamps" },
];

function isMicSource(source: string): boolean {
  const lower = source.toLowerCase();
  return lower.includes("mic") || lower.includes("microphone");
}

function renderHighlightedText(
  text: string,
  query: string,
  isActiveSegment = false,
): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(re);
  const lowerQ = q.toLowerCase();
  let matchSeen = false;
  return parts.map((part, idx) => {
    if (part.toLowerCase() === lowerQ) {
      const active = isActiveSegment && !matchSeen;
      matchSeen = true;
      return (
        <mark
          key={idx}
          className={
            active
              ? "rounded-[2px] bg-[var(--highlight-active)] text-[var(--highlight-active-ink)]"
              : "rounded-[2px] bg-[var(--highlight)] text-[var(--ink)]"
          }
        >
          {part}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function TranscriptPane({ session, compact = false }: TranscriptPaneProps) {
  const live = useTalaStore((s) => s.live);
  const displayMode = useTalaStore((s) => s.displayMode);
  const fontSize = useTalaStore((s) => s.fontSize);
  const autoScroll = useTalaStore((s) => s.autoScroll);
  const highlightedSegmentId = useTalaStore((s) => s.highlightedSegmentId);

  const setDisplayMode = useTalaStore((s) => s.setDisplayMode);
  const adjustFontSize = useTalaStore((s) => s.adjustFontSize);
  const setAutoScroll = useTalaStore((s) => s.setAutoScroll);
  const correctSegment = useTalaStore((s) => s.correctSegment);
  const resolveReviewSuggestion = useTalaStore((s) => s.resolveReviewSuggestion);
  const setError = useTalaStore((s) => s.setError);

  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const segmentRefs = useRef<Map<string, HTMLElement>>(new Map());
  const prevSegCountRef = useRef(0);

  const segments = session.segments || [];
  const corrections = session.corrections || {};
  const suggestions = session.suggestions || {};
  const suggestionEntries = Object.entries(suggestions);

  const getText = (seg: Segment): string =>
    Object.prototype.hasOwnProperty.call(corrections, seg.id)
      ? corrections[seg.id]
      : seg.text;

  // Listen for Cmd+F custom event from app shell
  useEffect(() => {
    const onFocusSearch = () => {
      setSearchOpen(true);
      window.setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }, 40);
    };
    window.addEventListener("tala:focus-transcript-search", onFocusSearch);
    return () => window.removeEventListener("tala:focus-transcript-search", onFocusSearch);
  }, []);

  // Compute matching segment IDs for search
  const matchedIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return segments
      .filter((seg) => getText(seg).toLowerCase().includes(q))
      .map((seg) => seg.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, corrections, searchQuery]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  // Scroll active search match into view
  useEffect(() => {
    if (!matchedIds.length) return;
    const clampedIdx = Math.min(activeMatchIdx, matchedIds.length - 1);
    const id = matchedIds[clampedIdx];
    const el = segmentRefs.current.get(id);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeMatchIdx, matchedIds]);

  // Scroll to cited segment when highlightedSegmentId changes
  useEffect(() => {
    if (!highlightedSegmentId) return;
    const el = segmentRefs.current.get(highlightedSegmentId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedSegmentId]);

  // Auto-scroll smoothly when new segments arrive
  useEffect(() => {
    const count = segments.length;
    if (autoScroll && count > prevSegCountRef.current && prevSegCountRef.current > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
    prevSegCountRef.current = count;
  }, [segments.length, autoScroll]);

  useEffect(() => {
    if (editingId) {
      editTextareaRef.current?.focus();
    }
  }, [editingId]);

  const startEdit = (seg: Segment) => {
    setEditingId(seg.id);
    setEditDraft(getText(seg));
  };

  const commitEdit = (seg: Segment) => {
    const trimmed = editDraft.trim();
    setEditingId(null);
    if (!trimmed) return;
    if (trimmed === seg.text) {
      if (Object.prototype.hasOwnProperty.call(corrections, seg.id)) {
        void correctSegment(session.id, seg.id, null);
      }
      return;
    }
    if (trimmed !== getText(seg)) {
      void correctSegment(session.id, seg.id, trimmed);
    }
  };

  const handlePlay = (seconds: number) => {
    if (!session.mediaPath) return;
    void bridge
      .rpc("play", { id: session.id, seconds })
      .catch((err) => setError(err));
  };

  const handleBatchSuggestions = (accept: boolean) => {
    for (const [segId] of suggestionEntries) {
      void resolveReviewSuggestion(session.id, segId, accept);
    }
  };

  const jumpMatch = (delta: number) => {
    if (!matchedIds.length) return;
    setActiveMatchIdx(
      (prev) => (prev + delta + matchedIds.length) % matchedIds.length,
    );
  };

  const isRecordingThis = live.active && live.sessionId === session.id;
  const showMetaHeader = displayMode === "timestamps" || displayMode === "sources";
  const showTimestamps = displayMode === "timestamps" || displayMode === "sources";
  const showSourceLabel = displayMode === "sources";
  const activeMatchSegId =
    matchedIds.length > 0
      ? matchedIds[Math.min(activeMatchIdx, matchedIds.length - 1)]
      : null;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Minimal icon toolbar */}
      <div
        className={`flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-[var(--line)] ${
          compact ? "px-[clamp(16px,2.5vw,28px)] pt-[clamp(14px,2.2vh,22px)]" : "pt-1"
        }`}
      >
        <span className="text-[11.5px] font-medium text-[var(--ink-muted)] shrink-0">
          Transcript{segments.length > 0 ? ` · ${segments.length}` : ""}
        </span>

        <div className="flex items-center gap-0.5 min-w-0">
          {/* Expandable search */}
          {searchOpen ? (
            <div className="flex items-center gap-1 rounded-full bg-[var(--surface-soft)] border border-[var(--line)] pl-2.5 pr-1 py-0.5 mr-1">
              <Search className="h-3 w-3 text-[var(--ink-muted)] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    jumpMatch(e.shiftKey ? -1 : 1);
                  } else if (e.key === "Escape") {
                    setSearchQuery("");
                    setSearchOpen(false);
                  }
                }}
                placeholder="Find…"
                className="w-[96px] sm:w-[120px] bg-transparent border-0 outline-none text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
              />
              {searchQuery.trim() && (
                <span className="text-[10.5px] tabular-nums text-[var(--ink-muted)] px-1 shrink-0">
                  {matchedIds.length > 0
                    ? `${Math.min(activeMatchIdx, matchedIds.length - 1) + 1}/${matchedIds.length}`
                    : "0"}
                </span>
              )}
              {matchedIds.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous match"
                    onClick={() => jumpMatch(-1)}
                    className="h-5 w-5 rounded-full inline-flex items-center justify-center text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next match"
                    onClick={() => jumpMatch(1)}
                    className="h-5 w-5 rounded-full inline-flex items-center justify-center text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="Close search"
                onClick={() => {
                  setSearchQuery("");
                  setSearchOpen(false);
                }}
                className="h-5 w-5 rounded-full inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <IconButton
              size="sm"
              tooltip="Find in transcript (⌘F)"
              aria-label="Find in transcript"
              onClick={() => {
                setSearchOpen(true);
                window.setTimeout(() => searchInputRef.current?.focus(), 40);
              }}
            >
              <Search className="h-3.5 w-3.5" />
            </IconButton>
          )}

          {/* Display mode popover */}
          <Popover
            open={displayMenuOpen}
            onOpenChange={setDisplayMenuOpen}
            align="end"
            className="w-[186px]"
            trigger={
              <IconButton
                size="sm"
                active={displayMenuOpen}
                tooltip="Display format"
                aria-label="Display format"
                onClick={() => setDisplayMenuOpen((v) => !v)}
              >
                <AlignLeft className="h-3.5 w-3.5" />
              </IconButton>
            }
          >
            {DISPLAY_OPTIONS.map((opt) => {
              const active = opt.value === displayMode;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setDisplayMode(opt.value);
                    setDisplayMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[12px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--ink)] font-medium"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                  }`}
                >
                  <span>{opt.label}</span>
                  {active && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                </button>
              );
            })}
          </Popover>

          {/* Font size popover */}
          <Popover
            open={fontMenuOpen}
            onOpenChange={setFontMenuOpen}
            align="end"
            className="w-[156px]"
            trigger={
              <IconButton
                size="sm"
                active={fontMenuOpen}
                tooltip="Text size"
                aria-label="Text size"
                onClick={() => setFontMenuOpen((v) => !v)}
              >
                <Type className="h-3.5 w-3.5" />
              </IconButton>
            }
          >
            <div className="flex items-center justify-between px-1 py-1">
              <button
                type="button"
                aria-label="Decrease text size"
                onClick={() => adjustFontSize(-1)}
                className="h-7 px-2.5 rounded-lg bg-[var(--surface-soft)] text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                A−
              </button>
              <span className="text-[12px] font-medium tabular-nums text-[var(--ink-secondary)]">
                {fontSize}px
              </span>
              <button
                type="button"
                aria-label="Increase text size"
                onClick={() => adjustFontSize(1)}
                className="h-7 px-2.5 rounded-lg bg-[var(--surface-soft)] text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                A+
              </button>
            </div>
          </Popover>

          {/* Live auto-scroll toggle (only relevant while recording this session) */}
          {isRecordingThis && (
            <button
              type="button"
              aria-pressed={autoScroll}
              aria-label="Toggle auto-scroll"
              title={
                autoScroll
                  ? "Following live transcript — click to pause auto-scroll"
                  : "Follow live transcript"
              }
              onClick={() => {
                const next = !autoScroll;
                setAutoScroll(next);
                if (next) {
                  bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                }
              }}
              className={`inline-flex h-7 items-center gap-1 rounded-[7px] px-2 text-[11.5px] font-medium transition-colors cursor-pointer ${
                autoScroll
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
              }`}
            >
              <ChevronsDown className="h-3.5 w-3.5" />
              <span>Follow</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Review Batch Bar */}
      {suggestionEntries.length > 1 && (
        <div
          className={`mb-2.5 ${compact ? "mx-[clamp(16px,2.5vw,28px)]" : ""} flex items-center justify-between gap-2 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-ring)] px-3 py-1.5 text-[11.5px]`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ink)]">
            <Sparkles className="h-3 w-3 text-[var(--accent)]" />
            <span>{suggestionEntries.length} suggestions</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleBatchSuggestions(true)}
              className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-ink)] hover:brightness-105 cursor-pointer"
            >
              Accept all
            </button>
            <button
              type="button"
              onClick={() => handleBatchSuggestions(false)}
              className="rounded-full bg-[var(--surface)] border border-[var(--line)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
            >
              Dismiss all
            </button>
          </div>
        </div>
      )}

      {/* Segments list */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto pb-32 ${compact ? "px-[clamp(16px,2.5vw,28px)]" : ""}`}
        style={{ fontSize: `${fontSize}px`, lineHeight: 1.75 }}
      >
        {segments.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[var(--ink-muted)]">
            No transcript yet
          </div>
        ) : displayMode === "continuous" ? (
          <div className="selectable text-[var(--ink)]">
            {segments.map((seg, idx) => {
              const text = getText(seg);
              const isCited = seg.id === highlightedSegmentId;
              return (
                <span
                  key={seg.id}
                  ref={(el) => {
                    if (el) segmentRefs.current.set(seg.id, el);
                    else segmentRefs.current.delete(seg.id);
                  }}
                  onDoubleClick={() => startEdit(seg)}
                  className={isCited ? "segment-cited-pulse" : undefined}
                >
                  {renderHighlightedText(text, searchQuery, seg.id === activeMatchSegId)}
                  {idx < segments.length - 1 ? " " : ""}
                </span>
              );
            })}
            <div ref={bottomRef} />
          </div>
        ) : (
          <div className="space-y-[18px]">
            {segments.map((seg) => {
              const text = getText(seg);
              const isCorrected = Object.prototype.hasOwnProperty.call(
                corrections,
                seg.id,
              );
              const suggestion = suggestions[seg.id];
              const isMic = isMicSource(seg.source || "");
              const isCited = seg.id === highlightedSegmentId;
              const isEditing = editingId === seg.id;
              const showTime = showTimestamps && !seg.untimed;
              const showSource = showSourceLabel && Boolean(seg.source);
              const renderMetaRow = showMetaHeader || isCorrected;

              return (
                <div
                  key={seg.id}
                  ref={(el) => {
                    if (el) segmentRefs.current.set(seg.id, el);
                    else segmentRefs.current.delete(seg.id);
                  }}
                  className={`group relative ${isCited ? "segment-cited-pulse" : ""}`}
                >
                  {/* Meta header — only in timestamps/sources modes or when edited */}
                  {renderMetaRow && (
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 text-[12px] text-[var(--ink-secondary)]">
                        {showSource && <span>{isMic ? "Mic" : "System"}</span>}

                        {showTime &&
                          (session.mediaPath ? (
                            <button
                              type="button"
                              title="Jump to audio timestamp"
                              onClick={() => handlePlay(seg.start)}
                              className="tabular-nums hover:text-[var(--accent)] hover:underline transition-colors cursor-pointer"
                            >
                              {formatClock(seg.start)}
                            </button>
                          ) : (
                            <span className="tabular-nums">
                              {formatClock(seg.start)}
                            </span>
                          ))}

                        {isCorrected && (
                          <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--accent)]">
                            <span>Edited</span>
                            <button
                              type="button"
                              title="Restore original transcript"
                              aria-label="Restore original"
                              onClick={() => void correctSegment(session.id, seg.id, null)}
                              className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          </span>
                        )}
                      </div>

                      {!isEditing && (
                        <button
                          type="button"
                          aria-label="Edit segment"
                          onClick={() => startEdit(seg)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 h-5 w-5 rounded inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-opacity cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}

                  {/* Subtle hover/focus edit button in text-only Paragraphs mode */}
                  {!renderMetaRow && !isEditing && (
                    <button
                      type="button"
                      aria-label="Edit segment"
                      onClick={() => startEdit(seg)}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute right-0 top-0.5 h-5 w-5 rounded inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-opacity cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}

                  {/* Segment body or inline editor */}
                  {isEditing ? (
                    <div className="space-y-1.5 mt-1">
                      <textarea
                        ref={editTextareaRef}
                        value={editDraft}
                        rows={Math.max(2, Math.ceil(editDraft.length / 64))}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            commitEdit(seg);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingId(null);
                          }
                        }}
                        className="w-full rounded-[7px] bg-[var(--bg)] border border-[var(--accent-ring)] p-2 text-[var(--ink)] outline-none resize-y"
                        style={{ fontSize: `${fontSize}px`, lineHeight: 1.6 }}
                      />
                      <div className="flex items-center gap-1.5 text-[11.5px]">
                        <button
                          type="button"
                          onClick={() => commitEdit(seg)}
                          className="rounded-[6px] bg-[var(--primary)] px-2.5 py-0.5 font-medium text-[var(--primary-ink)] cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-[6px] px-2 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <span className="text-[var(--ink-muted)] ml-1">⌘↵ to save</span>
                      </div>
                    </div>
                  ) : (
                    <p
                      onDoubleClick={() => startEdit(seg)}
                      className="m-0 selectable text-[var(--ink)]"
                    >
                      {renderHighlightedText(text, searchQuery, seg.id === activeMatchSegId)}
                    </p>
                  )}

                  {/* Inline review suggestion */}
                  {suggestion && (
                    <div className="mt-2 border-l-2 border-[var(--accent)] pl-2.5 flex items-center gap-2 text-[12.5px]">
                      <span className="text-[var(--ink-secondary)] selectable">
                        {suggestion}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label="Accept suggestion"
                          title="Accept suggestion"
                          onClick={() =>
                            void resolveReviewSuggestion(session.id, seg.id, true)
                          }
                          className="h-5 w-5 rounded inline-flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Dismiss suggestion"
                          title="Dismiss suggestion"
                          onClick={() =>
                            void resolveReviewSuggestion(session.id, seg.id, false)
                          }
                          className="h-5 w-5 rounded inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </div>
  );
}
