import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  Check,
  FilePlus2,
  FolderOpen,
  Link2,
  Mic,
  Monitor,
  Moon,
  Palette,
  Pin,
  Search,
  Settings,
  Sparkles,
  Square,
  Sun,
  FileText,
} from "lucide-react";
import { bridge } from "@/bridge/client";
import { COLOR_SCHEMES } from "@/bridge/preferences";
import type { AppearanceMode } from "@/bridge/types";
import { ModalSheet } from "@/design/primitives";
import { formatShortDate, sessionTypeLabel } from "@/lib/format";
import { resolveActiveWhisperModelId } from "@/lib/models";
import { useTalaStore } from "@/store/useTalaStore";

interface PaletteItem {
  id: string;
  group: "Actions" | "Recent Notes & Transcripts" | "Themes";
  label: string;
  subtitle?: string;
  shortcut?: string;
  keywords: string;
  icon: ReactNode;
  active?: boolean;
  disabled?: boolean;
  tooltip?: string;
  onSelect: () => void;
}

const APPEARANCE_OPTIONS: { value: AppearanceMode; label: string; icon: ReactNode }[] = [
  { value: "light", label: "Light appearance", icon: <Sun className="h-4 w-4" strokeWidth={1.8} /> },
  { value: "dark", label: "Dark appearance", icon: <Moon className="h-4 w-4" strokeWidth={1.8} /> },
  {
    value: "system",
    label: "System appearance",
    icon: <Monitor className="h-4 w-4" strokeWidth={1.8} />,
  },
];

export function CommandPalette() {
  const open = useTalaStore((s) => s.commandPaletteOpen);
  const setOpen = useTalaStore((s) => s.setCommandPaletteOpen);
  const sessions = useTalaStore((s) => s.sessions);
  const live = useTalaStore((s) => s.live);
  const model = useTalaStore((s) => s.model);
  const modelCatalog = useTalaStore((s) => s.modelCatalog);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const defaultModelId = useTalaStore((s) => s.defaultModelId);
  const settingsDefaultModel = useTalaStore((s) => s.settings.defaultModel);
  const recordingModelChoice = useTalaStore((s) => s.recordingModelChoice);
  const pinned = useTalaStore((s) => s.pinned);
  const colorScheme = useTalaStore((s) => s.colorScheme);
  const appearance = useTalaStore((s) => s.appearance);
  const resolvedAppearance = useTalaStore((s) => s.resolvedAppearance);

  const createMeetingNote = useTalaStore((s) => s.createMeetingNote);
  const startRecording = useTalaStore((s) => s.startRecording);
  const stopRecording = useTalaStore((s) => s.stopRecording);
  const openSession = useTalaStore((s) => s.openSession);
  const goHome = useTalaStore((s) => s.goHome);
  const setShowUrlInput = useTalaStore((s) => s.setShowUrlInput);
  const togglePin = useTalaStore((s) => s.togglePin);
  const openSettings = useTalaStore((s) => s.openSettings);
  const setWalkthroughOpen = useTalaStore((s) => s.setWalkthroughOpen);
  const setColorScheme = useTalaStore((s) => s.setColorScheme);
  const setAppearance = useTalaStore((s) => s.setAppearance);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const close = () => setOpen(false);
    const q = query.trim().toLowerCase();
    const activeModelId = resolveActiveWhisperModelId({
      choice: recordingModelChoice,
      model,
      settingsDefault: settingsDefaultModel,
      defaultModelId,
      catalog: modelCatalog,
      inventory: modelInventory,
    });

    const actionItems: PaletteItem[] = [
      {
        id: "action-new-note",
        group: "Actions",
        label: "New meeting note",
        shortcut: "⌘N",
        keywords: "new meeting note create write blank",
        icon: <FilePlus2 className="h-4 w-4" strokeWidth={1.8} />,
        onSelect: () => {
          close();
          void createMeetingNote({ autoRecord: false });
        },
      },
      live.active
        ? {
            id: "action-stop-recording",
            group: "Actions",
            label: "Stop recording",
            keywords: "stop end capture record audio",
            icon: <Square className="h-3.5 w-3.5 fill-current text-[var(--danger)]" />,
            onSelect: () => {
              close();
              void stopRecording();
            },
          }
        : {
            id: "action-start-recording",
            group: "Actions",
            label: "Start recording",
            subtitle: activeModelId ? undefined : "Download or select a Whisper model first",
            keywords: "start capture record mic meeting audio",
            icon: <Mic className="h-4 w-4 text-[var(--danger)]" strokeWidth={1.85} />,
            disabled: !activeModelId,
            tooltip: activeModelId ? undefined : "Download or select a Whisper model first",
            onSelect: () => {
              if (!activeModelId) return;
              close();
              void startRecording({ meeting: true, modelId: activeModelId });
            },
          },
      {
        id: "action-import-files",
        group: "Actions",
        label: "Import audio or video",
        keywords: "import file upload audio video mp3 mp4 wav m4a pick",
        icon: <FolderOpen className="h-4 w-4" strokeWidth={1.8} />,
        onSelect: () => {
          close();
          bridge.fire("pickFiles");
        },
      },
      {
        id: "action-paste-link",
        group: "Actions",
        label: "Paste media link",
        keywords: "paste url link youtube download import",
        icon: <Link2 className="h-4 w-4" strokeWidth={1.8} />,
        onSelect: () => {
          close();
          goHome();
          setShowUrlInput(true);
        },
      },
      {
        id: "action-toggle-pin",
        group: "Actions",
        label: pinned ? "Unpin window" : "Toggle always on top",
        keywords: "pin float window top stay above",
        icon: <Pin className="h-4 w-4" strokeWidth={1.8} />,
        active: pinned,
        onSelect: () => {
          close();
          void togglePin();
        },
      },
      {
        id: "action-settings",
        group: "Actions",
        label: "Open Settings",
        shortcut: "⌘,",
        keywords: "settings preferences config models audio",
        icon: <Settings className="h-4 w-4" strokeWidth={1.8} />,
        onSelect: () => {
          openSettings();
        },
      },
      {
        id: "action-setup-guide",
        group: "Actions",
        label: "Run setup guide",
        keywords: "setup guide walkthrough onboarding whisper ai notes media tools links",
        icon: <Sparkles className="h-4 w-4" strokeWidth={1.8} />,
        onSelect: () => {
          close();
          setWalkthroughOpen(true);
        },
      },
    ];

    const sortedSessions = [...sessions].sort(
      (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime(),
    );

    const matchingSessions = q
      ? sortedSessions.filter((s) => {
          const hay = [
            s.title,
            s.folder || "",
            s.preview || "",
            s.source || "",
            ...(s.tags || []),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(q);
        })
      : sortedSessions;

    const noteItems: PaletteItem[] = matchingSessions.slice(0, 6).map((s) => ({
      id: `session-${s.id}`,
      group: "Recent Notes & Transcripts",
      label: s.title || "Untitled note",
      subtitle: [s.folder || sessionTypeLabel(s.type), formatShortDate(s.created)]
        .filter(Boolean)
        .join(" · "),
      keywords: `${s.title} ${s.folder || ""} ${s.preview || ""}`.toLowerCase(),
      icon: <FileText className="h-4 w-4" strokeWidth={1.75} />,
      onSelect: () => {
        close();
        void openSession(s.id);
      },
    }));

    const themeItems: PaletteItem[] = [
      ...COLOR_SCHEMES.map((scheme): PaletteItem => {
        const swatch =
          resolvedAppearance === "dark" ? scheme.darkSwatches[2] : scheme.lightSwatches[2];
        return {
          id: `theme-${scheme.id}`,
          group: "Themes",
          label: scheme.name,
          subtitle: scheme.tagline,
          keywords: `theme color scheme ${scheme.name} ${scheme.tagline}`.toLowerCase(),
          icon: (
            <span
              className="inline-block h-3 w-3 rounded-full border border-black/10"
              style={{ backgroundColor: swatch }}
            />
          ),
          active: colorScheme === scheme.id,
          onSelect: () => {
            setColorScheme(scheme.id);
            close();
          },
        };
      }),
      ...APPEARANCE_OPTIONS.map((opt): PaletteItem => ({
        id: `appearance-${opt.value}`,
        group: "Themes",
        label: opt.label,
        keywords: `theme appearance mode ${opt.value} ${opt.label}`.toLowerCase(),
        icon: opt.icon,
        active: appearance === opt.value,
        onSelect: () => {
          setAppearance(opt.value);
          close();
        },
      })),
    ];

    const filteredActions = q
      ? actionItems.filter(
          (i) => i.label.toLowerCase().includes(q) || i.keywords.includes(q),
        )
      : actionItems;

    const filteredThemes = q
      ? themeItems.filter(
          (i) =>
            i.label.toLowerCase().includes(q) ||
            (i.subtitle || "").toLowerCase().includes(q) ||
            i.keywords.includes(q),
        )
      : themeItems;

    return [...filteredActions, ...noteItems, ...filteredThemes];
  }, [
    query,
    sessions,
    live.active,
    model,
    modelCatalog,
    modelInventory,
    defaultModelId,
    settingsDefaultModel,
    recordingModelChoice,
    pinned,
    colorScheme,
    appearance,
    resolvedAppearance,
    setOpen,
    createMeetingNote,
    startRecording,
    stopRecording,
    openSession,
    goHome,
    setShowUrlInput,
    togglePin,
    openSettings,
    setWalkthroughOpen,
    setColorScheme,
    setAppearance,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = items[activeIndex];
      if (target && !target.disabled) target.onSelect();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  const groups: Array<PaletteItem["group"]> = [
    "Actions",
    "Recent Notes & Transcripts",
    "Themes",
  ];

  itemRefs.current = [];
  let runningIdx = 0;

  return (
    <ModalSheet
      open={open}
      onClose={() => setOpen(false)}
      alignTop
      maxWidthClass="max-w-[520px]"
      ariaLabel="Command palette"
    >
      <div className="flex flex-col">
        <div className="flex items-center gap-2.5 border-b border-[var(--line)] px-4 py-3">
          <Search className="h-[16px] w-[16px] shrink-0 text-[var(--ink-muted)]" strokeWidth={1.85} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search Tala…"
            className="w-full bg-transparent text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none"
          />
          <kbd className="shrink-0 rounded-[5px] border border-[var(--line)] bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ink-secondary)]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[380px] overflow-y-auto px-2 py-2">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-[var(--ink-muted)]">
              <Palette className="h-5 w-5 opacity-60" strokeWidth={1.6} />
              <p className="text-[13px]">No matching commands or notes</p>
            </div>
          ) : (
            groups.map((group) => {
              const groupItems = items.filter((item) => item.group === group);
              if (groupItems.length === 0) return null;
              return (
                <div key={group} className="mb-2 last:mb-0">
                  <div className="px-2.5 pb-1 pt-1.5 text-[11.5px] font-semibold text-[var(--ink-secondary)]">
                    {group}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {groupItems.map((item) => {
                      const idx = runningIdx++;
                      const selected = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          ref={(node) => {
                            itemRefs.current[idx] = node;
                          }}
                          type="button"
                          disabled={item.disabled}
                          title={item.tooltip}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => {
                            if (!item.disabled) item.onSelect();
                          }}
                          className={`flex min-h-[36px] w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left transition-colors ${
                            item.disabled
                              ? "opacity-45 cursor-not-allowed text-[var(--ink-muted)]"
                              : selected
                                ? "bg-[var(--accent-soft)] text-[var(--accent)] cursor-pointer"
                                : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] cursor-pointer"
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center ${
                              selected
                                ? "text-[var(--accent)]"
                                : "text-[var(--ink-muted)]"
                            }`}
                          >
                            {item.icon}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={`block truncate text-[13px] font-medium ${
                                selected ? "text-[var(--accent)]" : "text-[var(--ink)]"
                              }`}
                            >
                              {item.label}
                            </span>
                            {item.subtitle && (
                              <span
                                className={`block truncate text-[11.5px] ${
                                  selected
                                    ? "text-[var(--accent)]/80"
                                    : "text-[var(--ink-muted)]"
                                }`}
                              >
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                          {item.active && (
                            <Check
                              className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                              strokeWidth={2.2}
                            />
                          )}
                          {item.shortcut && (
                            <span className="shrink-0 text-[11px] font-medium text-[var(--ink-secondary)]">
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </ModalSheet>
  );
}
