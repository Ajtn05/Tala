import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  FileText,
  Film,
  Folder,
  Link2,
  Mic,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { bridge } from "@/bridge/client";
import type {
  HistoryGroup,
  HistorySort,
  HistoryTypeFilter,
  SearchHit,
  Session,
} from "@/bridge/types";
import { useTalaStore } from "@/store/useTalaStore";
import {
  dateGroupLabel,
  formatDuration,
  formatShortDate,
  sessionTypeLabel,
} from "@/lib/format";
import { Popover } from "@/design/primitives";

const TYPE_OPTIONS: { value: HistoryTypeFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "meeting", label: "Meetings" },
  { value: "transcript", label: "Transcripts" },
];

const SORT_OPTIONS: { value: HistorySort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "title", label: "Title A–Z" },
  { value: "title-desc", label: "Title Z–A" },
  { value: "longest", label: "Longest" },
  { value: "shortest", label: "Shortest" },
];

const GROUP_OPTIONS: { value: HistoryGroup; label: string }[] = [
  { value: "date", label: "Date" },
  { value: "type", label: "Type" },
  { value: "none", label: "None" },
];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (!terms.length || !text) return <>{text}</>;
  const regex = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(regex);
  const lowerTerms = new Set(terms.map((t) => t.toLowerCase()));
  return (
    <>
      {parts.map((part, i) =>
        lowerTerms.has(part.toLowerCase()) ? (
          <mark
            key={i}
            className="rounded-[4px] bg-[var(--accent-soft)] px-0.5 text-[var(--ink)] font-medium"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

function SessionBadgeIcon({ type }: { type: string }) {
  switch (type) {
    case "meeting":
      return <FileText className="h-3.5 w-3.5" />;
    case "live":
      return <Mic className="h-3.5 w-3.5" />;
    case "url":
      return <Link2 className="h-3.5 w-3.5" />;
    default:
      return <Film className="h-3.5 w-3.5" />;
  }
}

export function SessionsFeed() {
  const sessions = useTalaStore((s) => s.sessions);
  const historyQuery = useTalaStore((s) => s.historyQuery);
  const historyType = useTalaStore((s) => s.historyType);
  const historyFolder = useTalaStore((s) => s.historyFolder);
  const historySort = useTalaStore((s) => s.historySort);
  const historyGroup = useTalaStore((s) => s.historyGroup);
  const searchHits = useTalaStore((s) => s.searchHits);

  const setHistoryQuery = useTalaStore((s) => s.setHistoryQuery);
  const setHistoryType = useTalaStore((s) => s.setHistoryType);
  const setHistoryFolder = useTalaStore((s) => s.setHistoryFolder);
  const setHistorySort = useTalaStore((s) => s.setHistorySort);
  const setHistoryGroup = useTalaStore((s) => s.setHistoryGroup);
  const openSession = useTalaStore((s) => s.openSession);
  const deleteSession = useTalaStore((s) => s.deleteSession);
  const setError = useTalaStore((s) => s.setError);

  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [openMenuSessionId, setOpenMenuSessionId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(() => historyQuery.length > 0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onFocusSearch = () => {
      setSearchOpen(true);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    };
    window.addEventListener("tala:focus-search", onFocusSearch);
    return () => window.removeEventListener("tala:focus-search", onFocusSearch);
  }, []);

  useEffect(() => {
    if (historyQuery.length > 0 && !searchOpen) {
      setSearchOpen(true);
    }
  }, [historyQuery, searchOpen]);

  const folders = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      const f = s.folder?.trim();
      if (f) set.add(f);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [sessions]);

  const hitBySession = useMemo(() => {
    const map = new Map<string, SearchHit>();
    if (!searchHits) return map;
    for (const hit of searchHits) {
      if (!map.has(hit.sessionId)) {
        map.set(hit.sessionId, hit);
      }
    }
    return map;
  }, [searchHits]);

  const filteredSessions = useMemo(() => {
    const trimmed = historyQuery.trim().toLowerCase();
    let list = sessions.filter((s) => {
      if (historyType === "meeting" && s.type !== "meeting") return false;
      if (historyType === "transcript" && s.type === "meeting") return false;
      if (historyFolder && s.folder !== historyFolder) return false;
      if (trimmed) {
        if (searchHits !== null) {
          return hitBySession.has(s.id);
        }
        return (
          s.title.toLowerCase().includes(trimmed) ||
          (s.preview || "").toLowerCase().includes(trimmed)
        );
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      switch (historySort) {
        case "oldest":
          return new Date(a.created).getTime() - new Date(b.created).getTime();
        case "title":
          return a.title.localeCompare(b.title);
        case "title-desc":
          return b.title.localeCompare(a.title);
        case "longest":
          return (b.duration || 0) - (a.duration || 0);
        case "shortest":
          return (a.duration || 0) - (b.duration || 0);
        case "newest":
        default:
          return new Date(b.created).getTime() - new Date(a.created).getTime();
      }
    });

    return list;
  }, [sessions, historyType, historyFolder, historyQuery, searchHits, hitBySession, historySort]);

  const grouped = useMemo(() => {
    if (historyGroup === "none" || historySort === "title" || historySort === "title-desc") {
      return [{ key: "all", label: "", items: filteredSessions }];
    }
    const groups: { key: string; label: string; items: Session[] }[] = [];
    const indexByKey = new Map<string, number>();
    for (const s of filteredSessions) {
      let label = "";
      if (historyGroup === "date") {
        label = dateGroupLabel(s.created);
      } else if (historyGroup === "type") {
        label = sessionTypeLabel(s.type);
      } else if (historyGroup === "tag") {
        label = s.folder?.trim() || "No folder";
      }
      const key = `${historyGroup}:${label}`;
      const idx = indexByKey.get(key);
      if (idx === undefined) {
        indexByKey.set(key, groups.length);
        groups.push({ key, label, items: [s] });
      } else {
        groups[idx].items.push(s);
      }
    }
    return groups;
  }, [filteredSessions, historyGroup, historySort]);

  const handleCopy = async (e: React.MouseEvent, session: Session) => {
    e.stopPropagation();
    try {
      const hasSummary = Boolean(session.meeting?.summary);
      const hasNotes = Boolean(session.meeting?.notes);
      const format = session.type === "meeting" && (hasSummary || hasNotes) ? "md" : "txt";
      const mode =
        session.type === "meeting" && hasSummary
          ? "meeting"
          : session.type === "meeting" && hasNotes
            ? "meeting-original"
            : "clean";
      await bridge.rpc("copy", { id: session.id, format, mode });
    } catch (err) {
      setError(err);
    }
  };

  const handleDelete = async (e: React.MouseEvent, session: Session) => {
    e.stopPropagation();
    if (!window.confirm(`Delete “${session.title || "Untitled"}”? This cannot be undone.`)) {
      return;
    }
    await deleteSession(session.id);
  };

  const isFiltered =
    historyQuery.trim().length > 0 || historyType !== "all" || Boolean(historyFolder);

  return (
    <section aria-label="Sessions" className="flex flex-col gap-3 px-2 py-6 sm:px-6">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[19px] font-[700] tracking-[-0.35px] text-[var(--ink)]">
            Sessions
          </h2>
          <span className="text-[13px] text-[var(--ink-secondary)] tabular-nums">
            {filteredSessions.length}
          </span>
        </div>

        {searchOpen ? (
          <div className="flex h-8 w-[216px] sm:w-[240px] items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg)] px-2.5 transition-all">
            <Search
              className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={historyQuery}
              onBlur={() => {
                if (!historyQuery.trim()) setSearchOpen(false);
              }}
              onChange={(e) => setHistoryQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  if (historyQuery) {
                    setHistoryQuery("");
                  } else {
                    setSearchOpen(false);
                    searchInputRef.current?.blur();
                  }
                }
              }}
              placeholder="Search sessions…"
              aria-label="Search notes and transcripts"
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (historyQuery) {
                  setHistoryQuery("");
                  searchInputRef.current?.focus();
                } else {
                  setSearchOpen(false);
                }
              }}
              aria-label={historyQuery ? "Clear search" : "Close search"}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--ink-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setSearchOpen(true);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            aria-label="Search sessions"
            title="Search sessions (⌘F)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[7px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Toolbar Row — anchored with a clean Level 1 section hairline */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
        <div
          role="tablist"
          aria-label="Filter by session type"
          className="inline-flex items-center gap-0.5"
        >
          {TYPE_OPTIONS.map((opt) => {
            const active = historyType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setHistoryType(opt.value)}
                className={`px-2.5 py-1 rounded-[7px] text-[12.5px] transition-colors cursor-pointer select-none ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                    : "text-[var(--ink-secondary)] font-medium hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          {/* Folder filter */}
          <Popover
            open={folderMenuOpen}
            onOpenChange={setFolderMenuOpen}
            align="end"
            side="bottom"
            className="w-[196px] p-1.5"
            trigger={
              <button
                type="button"
                onClick={() => setFolderMenuOpen((v) => !v)}
                aria-label="Filter by folder"
                aria-expanded={folderMenuOpen}
                title={historyFolder ? `Folder: ${historyFolder}` : "Filter by folder"}
                className={`inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[12px] transition-colors cursor-pointer ${
                  historyFolder
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                }`}
              >
                <Folder className="h-3.5 w-3.5" />
                <span className="max-w-[84px] truncate">
                  {historyFolder || "Folder"}
                </span>
              </button>
            }
          >
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => {
                  setHistoryFolder("");
                  setFolderMenuOpen(false);
                }}
                className="flex items-center justify-between rounded-[6px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] cursor-pointer"
              >
                <span>All folders</span>
                {!historyFolder && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
              </button>
              {folders.length > 0 && <div className="my-1 h-px bg-[var(--line)]" />}
              {folders.length === 0 ? (
                <div className="px-2.5 py-1.5 text-[12px] text-[var(--ink-muted)]">
                  No folders yet
                </div>
              ) : (
                folders.map((folder) => (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => {
                      setHistoryFolder(folder);
                      setFolderMenuOpen(false);
                    }}
                    className="flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] cursor-pointer"
                  >
                    <span className="truncate">{folder}</span>
                    {historyFolder === folder && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    )}
                  </button>
                ))
              )}
            </div>
          </Popover>

          {/* Sort & Group */}
          <Popover
            open={sortMenuOpen}
            onOpenChange={setSortMenuOpen}
            align="end"
            side="bottom"
            className="w-[210px] p-2"
            trigger={
              <button
                type="button"
                onClick={() => setSortMenuOpen((v) => !v)}
                aria-label="Sort and group"
                aria-expanded={sortMenuOpen}
                title="Sort & group"
                className={`inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[12px] transition-colors cursor-pointer ${
                  sortMenuOpen
                    ? "bg-[var(--surface-soft)] text-[var(--ink)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Sort</span>
              </button>
            }
          >
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-0.5">
                <div className="px-2 py-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
                  Sort by
                </div>
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setHistorySort(opt.value);
                      setSortMenuOpen(false);
                    }}
                    className="flex items-center justify-between rounded-[6px] px-2 py-1 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-soft)] cursor-pointer"
                  >
                    <span>{opt.label}</span>
                    {historySort === opt.value && (
                      <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                    )}
                  </button>
                ))}
              </div>

              <div className="h-px bg-[var(--line)]" />

              <div className="flex flex-col gap-1">
                <div className="px-2 py-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
                  Group by
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--surface-soft)] p-0.5">
                  {GROUP_OPTIONS.map((opt) => {
                    const active = historyGroup === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setHistoryGroup(opt.value)}
                        className={`rounded-[6px] py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                          active
                            ? "border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)] font-semibold"
                            : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </Popover>
        </div>
      </div>

      {/* Feed List — 3-tier editorial rule hierarchy */}
      {filteredSessions.length === 0 ? (
        <div className="py-12 text-center text-[13px] text-[var(--ink-secondary)]">
          {isFiltered ? "No matching sessions" : "No notes yet"}
        </div>
      ) : (
        <div className="flex flex-col gap-4 pt-1">
          {grouped.map((group) => {
            const groupHasOpenMenu = group.items.some(
              (item) => item.id === openMenuSessionId,
            );
            return (
              <div
                key={group.key}
                className={groupHasOpenMenu ? "relative z-20" : undefined}
              >
                {group.label && (
                  <div className="flex items-center gap-3 pb-1.5">
                    <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                      {group.label}
                    </span>
                    <span
                      className="h-px flex-1 bg-[var(--line)]/70"
                      aria-hidden="true"
                    />
                  </div>
                )}
                <div className="flex flex-col">
                  {group.items.map((session) => {
                    const hit = historyQuery.trim() ? hitBySession.get(session.id) : undefined;
                    const snippet = hit?.snippet?.trim();
                    const rowMenuOpen = openMenuSessionId === session.id;
                    const isMeeting = session.type === "meeting";
                    return (
                      <div
                        key={session.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void openSession(session.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void openSession(session.id);
                          }
                        }}
                        className={`group relative -mx-2 grid grid-cols-[28px_minmax(0,1fr)_auto_28px] sm:grid-cols-[28px_minmax(0,1fr)_80px_58px_56px_28px] items-center gap-3 min-h-[48px] px-2.5 py-2 rounded-[7px] transition-colors hover:bg-[var(--surface-soft)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-ring)] after:content-[''] after:pointer-events-none after:absolute after:bottom-0 after:left-[50px] after:right-2.5 after:h-px after:bg-[var(--line)]/45 last:after:hidden hover:after:opacity-0 ${
                          rowMenuOpen ? "z-20 bg-[var(--surface-soft)] after:opacity-0" : ""
                        }`}
                      >
                        <div
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] ${
                            isMeeting
                              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "bg-[var(--surface-soft)] text-[var(--ink-secondary)]"
                          }`}
                        >
                          <SessionBadgeIcon type={session.type} />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                              {historyQuery.trim() ? (
                                <HighlightText
                                  text={session.title || "Untitled"}
                                  query={historyQuery}
                                />
                              ) : (
                                session.title || "Untitled"
                              )}
                            </span>
                            {session.folder && (
                              <span className="hidden sm:inline-flex shrink-0 items-center rounded-[5px] bg-[var(--accent-soft)] px-[7px] py-[1.5px] text-[11px] font-semibold text-[var(--accent)]">
                                <span className="max-w-[96px] truncate">{session.folder}</span>
                              </span>
                            )}
                          </div>
                          {snippet && (
                            <div className="mt-0.5 truncate text-[12px] text-[var(--ink-secondary)]">
                              <HighlightText text={snippet} query={historyQuery} />
                            </div>
                          )}
                        </div>

                        <div className="hidden sm:block text-[12px] text-[var(--ink-secondary)] truncate">
                          {sessionTypeLabel(session.type)}
                        </div>

                        <div className="hidden sm:block text-right text-[12px] tabular-nums text-[var(--ink-secondary)]">
                          {session.status === "processing" ? (
                            <span className="text-[var(--accent)] font-medium">
                              Transcribing…
                            </span>
                          ) : session.duration > 0 ? (
                            formatDuration(session.duration)
                          ) : (
                            "—"
                          )}
                        </div>

                        <div className="text-right text-[12px] tabular-nums text-[var(--ink-secondary)]">
                          {formatShortDate(session.created)}
                        </div>

                        <div
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          className={`flex items-center justify-end transition-opacity ${
                            rowMenuOpen
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                          }`}
                        >
                          <Popover
                            open={rowMenuOpen}
                            onOpenChange={(open) =>
                              setOpenMenuSessionId(open ? session.id : null)
                            }
                            align="end"
                            side="bottom"
                            className="w-[148px]"
                            trigger={
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuSessionId(rowMenuOpen ? null : session.id);
                                }}
                                aria-label={`Options for ${session.title || "session"}`}
                                aria-expanded={rowMenuOpen}
                                title="Options"
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors cursor-pointer ${
                                  rowMenuOpen
                                    ? "bg-[var(--surface-hover)] text-[var(--ink)]"
                                    : "text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
                                }`}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            }
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                setOpenMenuSessionId(null);
                                void handleCopy(e, session);
                              }}
                              className="w-full flex items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] hover:bg-[var(--surface-hover)]/70 transition-colors cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                              <span>Copy</span>
                            </button>
                            <div className="my-1 border-t border-[var(--line)]" />
                            <button
                              type="button"
                              onClick={(e) => {
                                setOpenMenuSessionId(null);
                                void handleDelete(e, session);
                              }}
                              className="w-full flex items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete</span>
                            </button>
                          </Popover>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
