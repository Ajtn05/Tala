import { create } from "zustand";
import { bridge, BridgeError } from "@/bridge/client";
import { resolveActiveWhisperModelId } from "@/lib/models";
import {
  applyThemeToDOM,
  applyUiZoom,
  clampUiZoom,
  getSavedAppearance,
  getSavedCalendarLookaheadDays,
  getSavedDisplayMode,
  getSavedDraftMap,
  getSavedFontSize,
  getSavedHistoryGroup,
  getSavedHistorySort,
  getSavedScheme,
  getSavedUiZoom,
  normalizeCalendarLookaheadDays,
  preferences,
  saveDraftMap,
  type CalendarLookaheadDays,
} from "@/bridge/preferences";
import type {
  AppearanceMode,
  AudioDevice,
  CalendarEvent,
  CalendarStatus,
  ColorSchemeId,
  DependenciesReport,
  DisplayMode,
  HistoryGroup,
  HistorySort,
  HistoryTypeFilter,
  Job,
  LiveState,
  MediaMeta,
  Meeting,
  MeetingAskState,
  MeetingPrompts,
  MeetingProvidersState,
  MeetingSummaryState,
  MeetingTemplate,
  ModelInventory,
  ModelSpec,
  ModelStatus,
  ResolvedAppearance,
  SearchHit,
  Segment,
  Session,
  SessionViewMode,
  Settings,
  Snapshot,
  AskChatMessage,
  AskMeetingRecipe,
} from "@/bridge/types";

export type SettingsTab = "appearance" | "audio" | "models" | "notes" | "imports";

export interface QueuedImportFile {
  path: string;
  pending: boolean;
  error?: string;
  meta?: MediaMeta;
  rangeDraft: { start: string; end: string };
}

export interface ToastItem {
  id: number;
  message: string;
}

export interface ErrorNotice {
  message: string;
  urlSignInRequired?: boolean;
}

interface TalaStoreState {
  // Core snapshot state from Go backend
  hydrated: boolean;
  live: LiveState;
  model: ModelStatus;
  modelCatalog: ModelSpec[];
  modelInventory: ModelInventory;
  jobs: Job[];
  sessions: Session[];
  defaultModelId: string;
  settings: Settings;
  dependencies: DependenciesReport;
  output: string;
  tensorAcceleration: string;
  hasSavedSettings: boolean;
  meetingSummary: MeetingSummaryState;
  meetingProviders: MeetingProvidersState;
  meetingPromptDefaults: MeetingPrompts | null;
  meetingTemplates: MeetingTemplate[];
  askRecipes: AskMeetingRecipe[];
  cleanupModel: ModelSpec | null;
  audioDevices: AudioDevice[];
  activity: string;
  meetingAsk: Record<string, MeetingAskState>;

  // Navigation & UI overlays
  activeView: "home" | "session";
  selectedSession: Session | null;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  commandPaletteOpen: boolean;
  walkthroughOpen: boolean;
  pinned: boolean;
  queueExpanded: boolean;
  toasts: ToastItem[];
  errorNotice: ErrorNotice | null;

  // Theme & display preferences
  colorScheme: ColorSchemeId;
  appearance: AppearanceMode;
  resolvedAppearance: ResolvedAppearance;
  displayMode: DisplayMode;
  fontSize: number;
  uiZoom: number;
  autoScroll: boolean;

  // Home feed filters & search
  historyQuery: string;
  historyType: HistoryTypeFilter;
  historyFolder: string;
  historySort: HistorySort;
  historyGroup: HistoryGroup;
  searchHits: SearchHit[] | null;

  // Smart import state
  importFiles: QueuedImportFile[];
  urlDraft: string;
  urlMeta: MediaMeta | null;
  urlTitle: string;
  urlRange: { start: string; end: string };
  urlFetching: boolean;
  urlError: string;
  urlSignInNeeded: boolean;
  retainMedia: boolean;
  importModelChoice: string;
  recordingModelChoice: string;
  showUrlInput: boolean;

  // Granola additions
  calendarEnabled: boolean;
  calendarLookaheadDays: CalendarLookaheadDays;
  calendarStatus: CalendarStatus["status"];
  calendarEvents: CalendarEvent[];
  globalHotkeyEnabled: boolean;

  // Session workspace state
  sessionViewOverrides: Record<string, SessionViewMode>;
  notebookTabs: Record<string, "notes" | "enhanced">;
  meetingDrafts: Record<string, string>;
  enhancedDrafts: Record<string, string>;
  savingNotes: Record<string, boolean>;
  savingEnhanced: Record<string, boolean>;
  noteSaveErrors: Record<string, string>;
  enhancedSaveErrors: Record<string, string>;
  generatingSummaryIds: Record<string, boolean>;
  enhancedReadyIds: Record<string, boolean>;
  summaryNotices: Record<string, string>;
  highlightedSegmentId: string | null;
  askDrawerOpen: boolean;
  modelPickerModalOpen: boolean;

  // Actions
  init: () => Promise<void>;
  refreshSnapshot: () => Promise<void>;
  refreshSessions: () => Promise<void>;
  openSession: (id: string) => Promise<boolean>;
  goHome: () => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setWalkthroughOpen: (open: boolean) => void;
  setQueueExpanded: (open: boolean) => void;
  togglePin: () => Promise<void>;
  pushToast: (message: string) => void;
  dismissToast: (id: number) => void;
  setError: (err: unknown) => void;
  clearError: () => void;

  // Theme & display actions
  setColorScheme: (scheme: ColorSchemeId) => void;
  setAppearance: (appearance: AppearanceMode) => void;
  setDisplayMode: (mode: DisplayMode) => void;
  adjustFontSize: (delta: number) => void;
  adjustUiZoom: (delta: number) => void;
  resetUiZoom: () => void;
  setAutoScroll: (enabled: boolean) => void;

  // Home filter actions
  setHistoryQuery: (q: string) => void;
  setHistoryType: (t: HistoryTypeFilter) => void;
  setHistoryFolder: (folder: string) => void;
  setHistorySort: (sort: HistorySort) => void;
  setHistoryGroup: (group: HistoryGroup) => void;

  // Capture & session lifecycle
  createMeetingNote: (opts?: { title?: string; folder?: string; attendees?: string[]; autoRecord?: boolean }) => Promise<Session | null>;
  startRecording: (opts?: { meeting?: boolean; modelId?: string; mode?: number }) => Promise<void>;
  startRecordingInSession: (id: string, modelId?: string) => Promise<void>;
  togglePause: () => Promise<void>;
  stopRecording: () => Promise<void>;
  setAudioMode: (mode: number) => Promise<void>;
  loadMicrophones: () => Promise<void>;
  renameSession: (id: string, title: string) => Promise<void>;
  updateSessionMeta: (id: string, meta: { folder?: string; preferredView?: SessionViewMode; attendees?: string[] }) => Promise<void>;
  deleteSession: (id: string) => Promise<boolean>;

  // Notebook & enhancement actions
  setSessionViewMode: (id: string, mode: SessionViewMode) => void;
  setNotebookTab: (id: string, tab: "notes" | "enhanced") => void;
  updateMeetingDraft: (id: string, notes: string) => void;
  flushMeetingNotes: (id: string) => Promise<void>;
  updateEnhancedDraft: (id: string, text: string) => void;
  flushEnhancedNotes: (id: string) => Promise<void>;
  discardEnhancedDraft: (id: string) => void;
  enhanceMeeting: (id: string, templateId: string) => Promise<void>;
  cancelEnhance: (id: string) => Promise<void>;
  revertSummaryVersion: (id: string, index: number) => Promise<void>;
  jumpToCitation: (segmentId?: string, start?: number) => void;
  setAskDrawerOpen: (open: boolean) => void;
  askMeeting: (id: string, question: string, recipe?: string) => Promise<void>;
  cancelAsk: (id: string) => Promise<void>;
  clearAskHistory: (id: string) => void;

  // Transcript corrections & review
  correctSegment: (id: string, segmentId: string, text: string | null) => Promise<void>;
  resolveReviewSuggestion: (id: string, segmentId: string, accept: boolean) => Promise<void>;

  // Import & Queue actions
  addImportFiles: (paths: string[]) => Promise<void>;
  removeImportFile: (index: number) => void;
  updateImportFileRange: (index: number, field: "start" | "end", value: string) => void;
  setUrlDraft: (url: string) => void;
  setShowUrlInput: (show: boolean) => void;
  fetchUrlMeta: (overrideUrl?: string) => Promise<void>;
  setUrlTitle: (title: string) => void;
  setUrlRange: (field: "start" | "end", value: string) => void;
  setRetainMedia: (retain: boolean) => void;
  setImportModelChoice: (modelId: string) => void;
  setRecordingModelChoice: (modelId: string) => void;
  clearImportDrafts: () => void;
  enqueueFiles: () => Promise<void>;
  enqueueUrl: () => Promise<void>;
  cancelJob: (id: string) => Promise<void>;
  retryJob: (id: string) => Promise<void>;
  clearQueue: () => Promise<void>;

  // Granola native additions
  refreshCalendar: () => Promise<void>;
  setCalendarEnabled: (enabled: boolean) => Promise<void>;
  setCalendarLookaheadDays: (days: number) => Promise<void>;
  setGlobalHotkeyEnabled: (enabled: boolean) => Promise<void>;
  setModelPickerModalOpen: (open: boolean) => void;
}

let toastSeq = 0;
let searchSeq = 0;
let sessionOpenSeq = 0;
let askMsgSeq = 0;
let initialized = false;
const noteTimers = new Map<string, ReturnType<typeof setTimeout>>();
const enhancedTimers = new Map<string, ReturnType<typeof setTimeout>>();

const initialScheme = getSavedScheme();
const initialAppearance = getSavedAppearance();
const initialResolved = applyThemeToDOM(initialScheme, initialAppearance);

export const useTalaStore = create<TalaStoreState>((set, get) => ({
  hydrated: false,
  live: { active: false, state: "idle", mode: 0, sessionId: "" },
  model: { path: "", state: "checking", detail: "" },
  modelCatalog: [],
  modelInventory: {},
  jobs: [],
  sessions: [],
  defaultModelId: "large-v3-turbo-q5",
  settings: { modelPath: "", modelDir: "", language: "auto", prompt: "", menuBarIcon: true },
  dependencies: {},
  output: "",
  tensorAcceleration: "",
  hasSavedSettings: true,
  meetingSummary: {},
  meetingProviders: {},
  meetingPromptDefaults: null,
  meetingTemplates: [],
  askRecipes: [],
  cleanupModel: null,
  audioDevices: [],
  activity: "",
  meetingAsk: {},

  activeView: "home",
  selectedSession: null,
  settingsOpen: false,
  settingsTab: "appearance",
  commandPaletteOpen: false,
  walkthroughOpen: false,
  pinned: false,
  queueExpanded: false,
  toasts: [],
  errorNotice: null,

  colorScheme: initialScheme,
  appearance: initialAppearance,
  resolvedAppearance: initialResolved,
  displayMode: getSavedDisplayMode(),
  fontSize: getSavedFontSize(),
  uiZoom: getSavedUiZoom(),
  autoScroll: true,

  historyQuery: "",
  historyType: "all",
  historyFolder: "",
  historySort: getSavedHistorySort(),
  historyGroup: getSavedHistoryGroup(),
  searchHits: null,

  importFiles: [],
  urlDraft: "",
  urlMeta: null,
  urlTitle: "",
  urlRange: { start: "", end: "" },
  urlFetching: false,
  urlError: "",
  urlSignInNeeded: false,
  retainMedia: false,
  importModelChoice: "",
  recordingModelChoice: "",
  showUrlInput: false,

  calendarEnabled: preferences.get("calendarEnabled") !== "false",
  calendarLookaheadDays: getSavedCalendarLookaheadDays(),
  calendarStatus: "notDetermined",
  calendarEvents: [],
  globalHotkeyEnabled: preferences.get("globalHotkeyEnabled") === "true",

  sessionViewOverrides: {},
  notebookTabs: {},
  meetingDrafts: getSavedDraftMap("meetingDrafts"),
  enhancedDrafts: getSavedDraftMap("enhancedMeetingDrafts"),
  savingNotes: {},
  savingEnhanced: {},
  noteSaveErrors: {},
  enhancedSaveErrors: {},
  generatingSummaryIds: {},
  enhancedReadyIds: {},
  summaryNotices: {},
  highlightedSegmentId: null,
  askDrawerOpen: false,
  modelPickerModalOpen: false,

  init: async () => {
    if (!initialized) {
      initialized = true;
      // Listen for system dark/light changes
      if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        const mq = window.matchMedia("(prefers-color-scheme: dark)");
        mq.addEventListener("change", () => {
          const { colorScheme, appearance } = get();
          set({ resolvedAppearance: applyThemeToDOM(colorScheme, appearance) });
        });
      }

      bridge.subscribe((evt) => {
        const state = get();
        switch (evt.type) {
          case "resync":
            void state.refreshSnapshot();
            break;
          case "sessions":
            void state.refreshSessions();
            break;
          case "live": {
            const nextLive = evt.data as LiveState;
            const prevLive = state.live;
            set({ live: nextLive });
            // Auto-open live recording session when recording starts
            if (
              nextLive.active &&
              nextLive.sessionId &&
              (!prevLive.active || prevLive.sessionId !== nextLive.sessionId)
            ) {
              void state.openSession(nextLive.sessionId);
            }
            if (!nextLive.active && nextLive.error) {
              state.setError(nextLive.error);
            }
            break;
          }
          case "segment": {
            const seg = evt.data as Segment;
            const sel = state.selectedSession;
            if (sel && seg && seg.sessionId === sel.id) {
              const existing = sel.segments || [];
              if (!existing.some((s) => s.id === seg.id)) {
                const updated = [...existing, seg].sort((a, b) => a.start - b.start);
                set({ selectedSession: { ...sel, segments: updated } });
              }
            }
            break;
          }
          case "correction": {
            const payload = evt.data as {
              id?: string;
              ID?: string;
              segment?: string;
              Segment?: string;
              text?: string | null;
              Text?: string | null;
            };
            const id = payload.id ?? payload.ID;
            const segment = payload.segment ?? payload.Segment;
            const text =
              payload.text !== undefined ? payload.text : payload.Text;
            const sel = state.selectedSession;
            if (sel && id && segment && sel.id === id) {
              const corrections = { ...(sel.corrections || {}) };
              if (text == null) delete corrections[segment];
              else corrections[segment] = text;
              set({ selectedSession: { ...sel, corrections } });
            }
            break;
          }
          case "reviewSuggestion": {
            const payload = evt.data as {
              sessionId?: string;
              id?: string;
              segmentId?: string;
              segment?: string;
              text?: string | null;
              accepted?: boolean;
            };
            const sessionId = payload.sessionId ?? payload.id;
            const segmentId = payload.segmentId ?? payload.segment;
            const sel = state.selectedSession;
            if (sel && sessionId && segmentId && sel.id === sessionId) {
              const suggestions = { ...(sel.suggestions || {}) };
              if (payload.text == null || payload.accepted !== undefined) {
                delete suggestions[segmentId];
              } else {
                suggestions[segmentId] = payload.text;
              }
              set({ selectedSession: { ...sel, suggestions } });
            }
            break;
          }
          case "jobs": {
            const jobs = (evt.data as Job[]) || [];
            set({ jobs });
            break;
          }
          case "model":
            set({ model: evt.data as ModelStatus });
            break;
          case "modelInventory":
            set({ modelInventory: evt.data as ModelInventory });
            break;
          case "settings":
            set({ settings: evt.data as Settings });
            break;
          case "activity":
            set({ activity: String(evt.data || "") });
            break;
          case "tensorAcceleration":
            set({ tensorAcceleration: String(evt.data || "") });
            break;
          case "meeting": {
            const payload = evt.data as { sessionId: string; meeting: Meeting };
            const sel = state.selectedSession;
            if (sel && payload?.meeting && sel.id === payload.sessionId) {
              const currentRev = sel.meeting?.revision || 0;
              if ((payload.meeting.revision || 0) >= currentRev) {
                set({ selectedSession: { ...sel, meeting: payload.meeting } });
              }
            }
            break;
          }
          case "meetingSummary":
            set({ meetingSummary: (evt.data as MeetingSummaryState) || {} });
            break;
          case "meetingProviders":
            set({ meetingProviders: (evt.data as MeetingProvidersState) || {} });
            break;
          case "meetingAsk": {
            const payload = evt.data as { sessionId: string; busy: boolean; text: string; error: string };
            if (payload?.sessionId) {
              set((s) => {
                const prevMessages = s.meetingAsk[payload.sessionId]?.messages || [];
                const last = prevMessages[prevMessages.length - 1];
                let nextMessages: AskChatMessage[];
                if (last && last.role === "assistant" && (last.busy || !payload.busy)) {
                  nextMessages = [
                    ...prevMessages.slice(0, -1),
                    {
                      ...last,
                      busy: !!payload.busy,
                      text: payload.text || (payload.busy ? last.text : ""),
                      error: payload.error || "",
                    },
                  ];
                } else {
                  nextMessages = [
                    ...prevMessages,
                    {
                      id: `ask-${++askMsgSeq}`,
                      role: "assistant",
                      text: payload.text || "",
                      error: payload.error || "",
                      busy: !!payload.busy,
                    },
                  ];
                }
                return {
                  meetingAsk: {
                    ...s.meetingAsk,
                    [payload.sessionId]: {
                      busy: !!payload.busy,
                      text: payload.text || "",
                      error: payload.error || "",
                      messages: nextMessages,
                    },
                  },
                };
              });
            }
            break;
          }
          case "toast":
            if (typeof evt.data === "string" && evt.data) {
              state.pushToast(evt.data);
            }
            break;
          case "error":
            state.setError(evt.data);
            break;
          case "files":
            if (Array.isArray(evt.data)) {
              void state.addImportFiles(evt.data as string[]);
            }
            break;
          case "openSession":
            if (typeof evt.data === "string" && evt.data) {
              void state.openSession(evt.data);
            }
            break;
          case "chooseRecordingModel":
            set({ modelPickerModalOpen: true });
            break;
          case "hotkey": {
            const kind = String(evt.data || "");
            if (kind === "newMeeting") {
              void state.createMeetingNote({ autoRecord: false });
            } else if (kind === "toggleRecord") {
              if (state.live.active) void state.stopRecording();
              else if (state.activeView === "session" && state.selectedSession?.type === "meeting") {
                void state.startRecordingInSession(state.selectedSession.id);
              } else {
                void state.startRecording({ meeting: true });
              }
            }
            break;
          }
        }
      });
    }

    applyUiZoom(get().uiZoom);
    await get().refreshSnapshot();

    // Restore last selected session if still present
    const savedSessionId = preferences.get("selectedSession");
    const { sessions, hasSavedSettings, jobs, live } = get();
    if (savedSessionId && sessions.some((s) => s.id === savedSessionId)) {
      await get().openSession(savedSessionId);
    } else if (
      !hasSavedSettings &&
      sessions.length === 0 &&
      jobs.length === 0 &&
      !live.active &&
      !preferences.get("walkthrough")
    ) {
      set({ walkthroughOpen: true });
    }

    // Load upcoming calendar events non-blockingly if enabled
    void get().refreshCalendar();
  },

  refreshSnapshot: async () => {
    try {
      const snap = await bridge.rpc<Snapshot>("snapshot");
      if (!snap) return;
      set((s) => ({
        hydrated: true,
        live: snap.live || s.live,
        model: snap.model || s.model,
        modelCatalog: snap.modelCatalog || [],
        modelInventory: snap.modelInventory || {},
        jobs: snap.jobs || [],
        sessions: snap.sessions || [],
        defaultModelId: snap.defaultModelId || "large-v3-turbo-q5",
        settings: snap.settings || s.settings,
        dependencies: snap.dependencies || {},
        output: snap.output || "",
        tensorAcceleration: snap.tensorAcceleration || "",
        hasSavedSettings: Boolean(snap.hasSavedSettings),
        meetingSummary: snap.meetingSummary || {},
        meetingProviders: snap.meetingProviders || {},
        meetingPromptDefaults: snap.meetingPromptDefaults || null,
        meetingTemplates: snap.meetingTemplates || [],
        askRecipes: snap.askRecipes || [],
        cleanupModel: snap.cleanupModel || null,
      }));
    } catch (err) {
      get().setError(err);
    }
  },

  refreshSessions: async () => {
    try {
      const snap = await bridge.rpc<Snapshot>("snapshot");
      if (!snap) return;
      const sel = get().selectedSession;
      let nextSelected = sel;
      if (sel) {
        const freshMeta = (snap.sessions || []).find((item) => item.id === sel.id);
        if (freshMeta) {
          nextSelected = {
            ...sel,
            title: freshMeta.title,
            folder: freshMeta.folder,
            duration: freshMeta.duration,
            status: freshMeta.status,
            attendees: freshMeta.attendees ?? sel.attendees,
          };
        }
      }
      set({
        sessions: snap.sessions || [],
        selectedSession: nextSelected,
        meetingTemplates: snap.meetingTemplates || get().meetingTemplates,
      });
    } catch {
      // ignore transient refresh failure
    }
  },

  openSession: async (id: string) => {
    if (!id) return false;
    const currentId = get().selectedSession?.id;
    if (currentId && currentId !== id) {
      const noteTimer = noteTimers.get(currentId);
      if (noteTimer) {
        clearTimeout(noteTimer);
        noteTimers.delete(currentId);
        void get().flushMeetingNotes(currentId);
      }
      const enhancedTimer = enhancedTimers.get(currentId);
      if (enhancedTimer) {
        clearTimeout(enhancedTimer);
        enhancedTimers.delete(currentId);
        void get().flushEnhancedNotes(currentId);
      }
    }
    const seq = ++sessionOpenSeq;
    try {
      const session = await bridge.rpc<Session | null>("get", id);
      if (seq !== sessionOpenSeq) return false;
      if (!session) throw new Error("Session could not be opened.");
      session.segments = session.segments || [];
      session.corrections = session.corrections || {};
      session.suggestions = session.suggestions || {};
      preferences.set("selectedSession", id);
      set({
        selectedSession: session,
        activeView: "session",
        highlightedSegmentId: null,
        askDrawerOpen: false,
      });
      return true;
    } catch (err) {
      if (seq === sessionOpenSeq) {
        if (preferences.get("selectedSession") === id) {
          preferences.remove("selectedSession");
        }
        get().setError(err);
      }
      return false;
    }
  },

  goHome: () => {
    const currentId = get().selectedSession?.id;
    if (currentId) {
      const noteTimer = noteTimers.get(currentId);
      if (noteTimer) {
        clearTimeout(noteTimer);
        noteTimers.delete(currentId);
        void get().flushMeetingNotes(currentId);
      }
      const enhancedTimer = enhancedTimers.get(currentId);
      if (enhancedTimer) {
        clearTimeout(enhancedTimer);
        enhancedTimers.delete(currentId);
        void get().flushEnhancedNotes(currentId);
      }
    }
    sessionOpenSeq++;
    preferences.remove("selectedSession");
    set({
      activeView: "home",
      askDrawerOpen: false,
      highlightedSegmentId: null,
    });
    void get().refreshCalendar();
  },

  openSettings: (tab) =>
    set((s) => ({
      settingsOpen: true,
      settingsTab: tab || s.settingsTab,
      commandPaletteOpen: false,
    })),

  closeSettings: () => set({ settingsOpen: false }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setWalkthroughOpen: (open) => set({ walkthroughOpen: open }),
  setQueueExpanded: (open) => set({ queueExpanded: open }),

  togglePin: async () => {
    const next = !get().pinned;
    try {
      await bridge.rpc("top", next);
      set({ pinned: next });
    } catch (err) {
      get().setError(err);
    }
  },

  pushToast: (message) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 2800);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setError: (err) => {
    if (!err) return;
    const message = err instanceof Error ? err.message : String(err);
    const urlSignInRequired = err instanceof BridgeError && err.code === "urlSignInRequired";
    set({ errorNotice: { message, urlSignInRequired } });
  },

  clearError: () => set({ errorNotice: null }),

  setColorScheme: (scheme) => {
    preferences.set("colorScheme", scheme);
    const resolved = applyThemeToDOM(scheme, get().appearance);
    set({ colorScheme: scheme, resolvedAppearance: resolved });
  },

  setAppearance: (appearance) => {
    preferences.set("appearance", appearance);
    const resolved = applyThemeToDOM(get().colorScheme, appearance);
    set({ appearance, resolvedAppearance: resolved });
  },

  setDisplayMode: (mode) => {
    preferences.set("displayMode", mode);
    set({ displayMode: mode });
  },

  adjustFontSize: (delta) => {
    const next = Math.max(12, Math.min(28, get().fontSize + delta));
    preferences.set("fontSize", String(next));
    set({ fontSize: next });
  },

  adjustUiZoom: (delta) => {
    const next = clampUiZoom(get().uiZoom + delta);
    preferences.set("uiZoom", String(next));
    applyUiZoom(next);
    set({ uiZoom: next });
  },

  resetUiZoom: () => {
    preferences.set("uiZoom", "1");
    applyUiZoom(1);
    set({ uiZoom: 1 });
  },

  setAutoScroll: (enabled) => set({ autoScroll: enabled }),

  setHistoryQuery: (q) => {
    set({ historyQuery: q });
    const trimmed = q.trim();
    if (!trimmed) {
      searchSeq++;
      set({ searchHits: null });
      return;
    }
    const seq = ++searchSeq;
    void bridge
      .rpc<SearchHit[]>("searchRich", trimmed)
      .then((hits) => {
        if (seq === searchSeq) set({ searchHits: hits || [] });
      })
      .catch(() => {
        if (seq === searchSeq) set({ searchHits: [] });
      });
  },

  setHistoryType: (t) => set({ historyType: t }),
  setHistoryFolder: (folder) => set({ historyFolder: folder }),
  setHistorySort: (sort) => {
    preferences.set("historySort", sort);
    set({ historySort: sort });
  },
  setHistoryGroup: (group) => {
    preferences.set("historyGroup", group);
    set({ historyGroup: group });
  },

  createMeetingNote: async (opts = {}) => {
    try {
      const created = await bridge.rpc<Session>("createMeetingNote", {
        title: opts.title || "",
        folder: opts.folder || "",
        attendees: opts.attendees || [],
      });
      if (created?.id) {
        await get().openSession(created.id);
        if (opts.autoRecord && !get().live.active) {
          const s = get();
          const activeModelId = resolveActiveWhisperModelId({
            choice: s.recordingModelChoice,
            model: s.model,
            settingsDefault: s.settings.defaultModel,
            defaultModelId: s.defaultModelId,
            catalog: s.modelCatalog,
            inventory: s.modelInventory,
          });
          await get().startRecordingInSession(created.id, activeModelId || undefined);
        }
        return created;
      }
      return null;
    } catch (err) {
      get().setError(err);
      return null;
    }
  },

  startRecording: async (opts = {}) => {
    try {
      const modelId = opts.modelId ?? get().recordingModelChoice;
      const payload =
        opts.mode !== undefined
          ? { modelId: modelId || "", mode: opts.mode }
          : modelId || null;
      await bridge.rpc(opts.meeting ? "startMeeting" : "start", payload);
      set({ recordingModelChoice: "" });
    } catch (err) {
      get().setError(err);
    }
  },

  startRecordingInSession: async (id, modelId) => {
    try {
      await bridge.rpc("startInSession", {
        id,
        modelId: modelId || get().recordingModelChoice || "",
      });
      set({ recordingModelChoice: "" });
    } catch (err) {
      get().setError(err);
    }
  },

  togglePause: async () => {
    try {
      await bridge.rpc(get().live.paused ? "resume" : "pause");
    } catch (err) {
      get().setError(err);
    }
  },

  stopRecording: async () => {
    try {
      await bridge.rpc("stop");
    } catch (err) {
      get().setError(err);
    }
  },

  setAudioMode: async (mode) => {
    try {
      await bridge.rpc("mode", mode);
      set((s) => ({ live: { ...s.live, mode } }));
    } catch (err) {
      get().setError(err);
    }
  },

  loadMicrophones: async () => {
    try {
      const devices = await bridge.rpc<AudioDevice[]>("listMicrophones");
      set({ audioDevices: devices || [] });
    } catch {
      // ignore
    }
  },

  renameSession: async (id, title) => {
    const clean = title.trim();
    if (!clean) return;
    try {
      await bridge.rpc("rename", { id, title: clean });
      set((s) => ({
        selectedSession:
          s.selectedSession?.id === id
            ? { ...s.selectedSession, title: clean }
            : s.selectedSession,
        sessions: s.sessions.map((item) =>
          item.id === id ? { ...item, title: clean } : item,
        ),
      }));
    } catch (err) {
      get().setError(err);
    }
  },

  updateSessionMeta: async (id, meta) => {
    try {
      const updated = await bridge.rpc<Session | null>("updateSessionMeta", {
        id,
        ...meta,
      });
      set((s) => ({
        selectedSession:
          s.selectedSession?.id === id
            ? {
                ...s.selectedSession,
                folder: updated?.folder ?? meta.folder ?? s.selectedSession.folder,
                preferredView:
                  updated?.preferredView ??
                  meta.preferredView ??
                  s.selectedSession.preferredView,
                attendees:
                  updated?.attendees ?? meta.attendees ?? s.selectedSession.attendees,
              }
            : s.selectedSession,
      }));
    } catch (err) {
      get().setError(err);
    }
  },

  deleteSession: async (id) => {
    const { live, sessions, selectedSession, meetingSummary, generatingSummaryIds } = get();
    const target =
      selectedSession?.id === id
        ? selectedSession
        : sessions.find((item) => item.id === id);
    if (live.active && live.sessionId === id) {
      get().setError("Stop recording before deleting this session.");
      return false;
    }
    if (target?.status === "processing") {
      get().setError("Cancel processing before deleting this session.");
      return false;
    }
    if (
      (meetingSummary.busy && meetingSummary.sessionId === id) ||
      generatingSummaryIds[id]
    ) {
      get().setError("Cancel note enhancement before deleting this session.");
      return false;
    }
    try {
      await bridge.rpc("delete", id);
      const nextDrafts = { ...get().meetingDrafts };
      const nextEnhanced = { ...get().enhancedDrafts };
      delete nextDrafts[id];
      delete nextEnhanced[id];
      saveDraftMap("meetingDrafts", nextDrafts);
      saveDraftMap("enhancedMeetingDrafts", nextEnhanced);
      set((s) => ({
        sessions: s.sessions.filter((item) => item.id !== id),
        meetingDrafts: nextDrafts,
        enhancedDrafts: nextEnhanced,
        selectedSession: s.selectedSession?.id === id ? null : s.selectedSession,
        activeView: s.selectedSession?.id === id ? "home" : s.activeView,
      }));
      if (preferences.get("selectedSession") === id) {
        preferences.remove("selectedSession");
      }
      get().pushToast("Session deleted");
      return true;
    } catch (err) {
      get().setError(err);
      return false;
    }
  },

  setSessionViewMode: (id, mode) => {
    set((s) => ({
      sessionViewOverrides: { ...s.sessionViewOverrides, [id]: mode },
    }));
    void bridge.rpc("updateSessionMeta", { id, preferredView: mode }).catch(() => {});
  },

  setNotebookTab: (id, tab) => {
    set((s) => {
      const nextReady = { ...s.enhancedReadyIds };
      const nextNotices = { ...s.summaryNotices };
      if (tab === "enhanced" && nextReady[id]) {
        delete nextReady[id];
        delete nextNotices[id];
      }
      return {
        notebookTabs: { ...s.notebookTabs, [id]: tab },
        enhancedReadyIds: nextReady,
        summaryNotices: nextNotices,
      };
    });
  },

  updateMeetingDraft: (id, notes) => {
    set((s) => {
      const next = { ...s.meetingDrafts, [id]: notes };
      saveDraftMap("meetingDrafts", next);
      return { meetingDrafts: next };
    });
    const prevTimer = noteTimers.get(id);
    if (prevTimer) clearTimeout(prevTimer);
    noteTimers.set(
      id,
      setTimeout(() => {
        noteTimers.delete(id);
        void get().flushMeetingNotes(id);
      }, 650),
    );
  },

  flushMeetingNotes: async (id) => {
    const draft = get().meetingDrafts[id];
    if (draft === undefined) return;
    const sel = get().selectedSession;
    if (sel?.id === id && draft === (sel.meeting?.notes || "")) return;
    set((s) => ({
      savingNotes: { ...s.savingNotes, [id]: true },
      noteSaveErrors: { ...s.noteSaveErrors, [id]: "" },
    }));
    try {
      const meeting = await bridge.rpc<Meeting>("saveMeetingNotes", { id, notes: draft });
      set((s) => {
        const currentDraft = s.meetingDrafts[id];
        const nextDrafts = { ...s.meetingDrafts };
        if (currentDraft === draft) {
          delete nextDrafts[id];
          saveDraftMap("meetingDrafts", nextDrafts);
        }
        const nextSelected =
          s.selectedSession?.id === id && meeting
            ? { ...s.selectedSession, meeting }
            : s.selectedSession;
        return {
          meetingDrafts: nextDrafts,
          selectedSession: nextSelected,
          savingNotes: { ...s.savingNotes, [id]: false },
        };
      });
    } catch (err) {
      set((s) => ({
        savingNotes: { ...s.savingNotes, [id]: false },
        noteSaveErrors: {
          ...s.noteSaveErrors,
          [id]: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  },

  updateEnhancedDraft: (id, text) => {
    set((s) => {
      const next = { ...s.enhancedDrafts, [id]: text };
      saveDraftMap("enhancedMeetingDrafts", next);
      return { enhancedDrafts: next };
    });
    const prevTimer = enhancedTimers.get(id);
    if (prevTimer) clearTimeout(prevTimer);
    enhancedTimers.set(
      id,
      setTimeout(() => {
        enhancedTimers.delete(id);
        void get().flushEnhancedNotes(id);
      }, 650),
    );
  },

  flushEnhancedNotes: async (id) => {
    const draft = get().enhancedDrafts[id];
    if (draft === undefined) return;
    const sel = get().selectedSession;
    if (sel?.id === id && draft === (sel.meeting?.summary || "")) return;
    set((s) => ({
      savingEnhanced: { ...s.savingEnhanced, [id]: true },
      enhancedSaveErrors: { ...s.enhancedSaveErrors, [id]: "" },
    }));
    try {
      const meeting = await bridge.rpc<Meeting>("saveEnhancedNotes", { id, text: draft });
      set((s) => {
        const currentDraft = s.enhancedDrafts[id];
        const nextDrafts = { ...s.enhancedDrafts };
        if (currentDraft === draft) {
          delete nextDrafts[id];
          saveDraftMap("enhancedMeetingDrafts", nextDrafts);
        }
        const nextSelected =
          s.selectedSession?.id === id && meeting
            ? { ...s.selectedSession, meeting }
            : s.selectedSession;
        return {
          enhancedDrafts: nextDrafts,
          selectedSession: nextSelected,
          savingEnhanced: { ...s.savingEnhanced, [id]: false },
        };
      });
    } catch (err) {
      set((s) => ({
        savingEnhanced: { ...s.savingEnhanced, [id]: false },
        enhancedSaveErrors: {
          ...s.enhancedSaveErrors,
          [id]: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  },

  discardEnhancedDraft: (id) => {
    const prevTimer = enhancedTimers.get(id);
    if (prevTimer) clearTimeout(prevTimer);
    enhancedTimers.delete(id);
    set((s) => {
      const next = { ...s.enhancedDrafts };
      delete next[id];
      saveDraftMap("enhancedMeetingDrafts", next);
      return { enhancedDrafts: next };
    });
  },

  enhanceMeeting: async (id, templateId) => {
    const state = get();
    const { meetingSummary, settings } = state;
    const provider = meetingSummary.provider || "";
    if (provider && !settings.skipCloudConfirm) {
      const usage =
        provider === "chatgpt"
          ? `This uses your ChatGPT plan for ${meetingSummary.accountLabel || "your connected account"}.`
          : "This uses your API quota and may incur charges.";
      if (
        !window.confirm(
          `Enhance notes with ${meetingSummary.providerName} (${meetingSummary.modelId})? Tala will send this meeting’s notes and transcript text to ${meetingSummary.providerName}. ${usage}`,
        )
      ) {
        return;
      }
    }

    const currentView =
      state.sessionViewOverrides[id] ||
      (state.selectedSession?.id === id
        ? (state.selectedSession.preferredView as SessionViewMode)
        : undefined) ||
      (state.selectedSession?.id === id && state.selectedSession.type === "meeting"
        ? "notes"
        : "transcript");
    if (state.selectedSession?.id === id && currentView === "transcript") {
      get().setSessionViewMode(id, "split");
    }

    set((s) => ({
      generatingSummaryIds: { ...s.generatingSummaryIds, [id]: true },
      summaryNotices: { ...s.summaryNotices, [id]: "" },
      enhancedReadyIds: { ...s.enhancedReadyIds, [id]: false },
      notebookTabs: { ...s.notebookTabs, [id]: "enhanced" },
    }));

    try {
      await get().flushMeetingNotes(id);
      const meeting = await bridge.rpc<Meeting>("summarizeMeeting", {
        id,
        provider,
        model: provider ? meetingSummary.modelId || "" : "",
        account: meetingSummary.account || "",
        templateId,
      });
      set((s) => {
        const nextSelected =
          s.selectedSession?.id === id && meeting
            ? {
                ...s.selectedSession,
                meeting,
                title: meeting.suggestedTitle || s.selectedSession.title,
              }
            : s.selectedSession;
        const userSwitchedToNotes = s.notebookTabs[id] === "notes";
        return {
          selectedSession: nextSelected,
          enhancedReadyIds:
            meeting?.summary && userSwitchedToNotes
              ? { ...s.enhancedReadyIds, [id]: true }
              : s.enhancedReadyIds,
        };
      });
      void get().refreshSessions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const canceled = /cancel/i.test(msg);
      if (canceled) {
        set((s) => {
          const hasExisting = Boolean(
            (
              s.enhancedDrafts[id] ??
              (s.selectedSession?.id === id ? s.selectedSession.meeting?.summary : "") ??
              ""
            ).trim(),
          );
          return {
            summaryNotices: { ...s.summaryNotices, [id]: "Enhancement canceled." },
            notebookTabs: hasExisting
              ? s.notebookTabs
              : { ...s.notebookTabs, [id]: "notes" },
          };
        });
      } else {
        set((s) => {
          const hasExisting = Boolean(
            (
              s.enhancedDrafts[id] ??
              (s.selectedSession?.id === id ? s.selectedSession.meeting?.summary : "") ??
              ""
            ).trim(),
          );
          return {
            summaryNotices: { ...s.summaryNotices, [id]: `Enhancement failed: ${msg}` },
            notebookTabs: hasExisting
              ? s.notebookTabs
              : { ...s.notebookTabs, [id]: "notes" },
          };
        });
        get().setError(err);
      }
    } finally {
      set((s) => {
        const next = { ...s.generatingSummaryIds };
        delete next[id];
        return { generatingSummaryIds: next };
      });
    }
  },

  cancelEnhance: async (id) => {
    try {
      await bridge.rpc("cancelMeetingSummary", id);
    } catch (err) {
      get().setError(err);
    }
  },

  revertSummaryVersion: async (id, index) => {
    try {
      const meeting = await bridge.rpc<Meeting>("revertMeetingSummary", { id, index });
      set((s) => ({
        selectedSession:
          s.selectedSession?.id === id && meeting
            ? { ...s.selectedSession, meeting }
            : s.selectedSession,
      }));
      get().pushToast("Reverted to previous version");
    } catch (err) {
      get().setError(err);
    }
  },

  jumpToCitation: (segmentId, start) => {
    const sel = get().selectedSession;
    if (!sel) return;
    let targetId = segmentId;
    if (!targetId && start != null && sel.segments?.length) {
      const closest = sel.segments.reduce((best, seg) =>
        Math.abs(seg.start - start) < Math.abs(best.start - start) ? seg : best,
      );
      targetId = closest?.id;
    }
    if (!targetId) return;
    const currentView =
      get().sessionViewOverrides[sel.id] ||
      (sel.preferredView as SessionViewMode) ||
      (sel.type === "meeting" ? "notes" : "transcript");
    if (currentView === "notes") {
      get().setSessionViewMode(sel.id, "split");
    }
    set({ highlightedSegmentId: targetId });
    setTimeout(() => {
      if (get().highlightedSegmentId === targetId) {
        set({ highlightedSegmentId: null });
      }
    }, 2400);
  },

  setAskDrawerOpen: (open) => set({ askDrawerOpen: open }),

  askMeeting: async (id, question, recipe = "") => {
    const { meetingSummary, settings, meetingAsk } = get();
    const provider = meetingSummary.provider || "";
    if (provider && !settings.skipCloudConfirm) {
      if (
        !window.confirm(
          `Ask ${meetingSummary.providerName} (${meetingSummary.modelId}) about this meeting? Tala will send your notes and transcript text to ${meetingSummary.providerName}.`,
        )
      ) {
        return;
      }
    }
    const prevMessages = meetingAsk[id]?.messages || [];
    const history = prevMessages
      .filter((m) => !m.busy && !m.error && m.text.trim())
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.text }));
    const userMsg: AskChatMessage = {
      id: `ask-${++askMsgSeq}`,
      role: "user",
      text: question.trim(),
    };
    const assistantMsg: AskChatMessage = {
      id: `ask-${++askMsgSeq}`,
      role: "assistant",
      text: "",
      busy: true,
    };
    set((s) => ({
      askDrawerOpen: true,
      meetingAsk: {
        ...s.meetingAsk,
        [id]: {
          busy: true,
          text: "",
          error: "",
          messages: [...(s.meetingAsk[id]?.messages || []), userMsg, assistantMsg],
        },
      },
    }));
    try {
      await bridge.rpc("askMeeting", {
        sessionId: id,
        question,
        recipe,
        provider,
        model: provider ? meetingSummary.modelId || "" : "",
        account: meetingSummary.account || "",
        ...(history.length > 0 ? { history } : {}),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const canceled = /cancel/i.test(msg);
      if (get().meetingAsk[id]?.busy) {
        set((s) => {
          const current = s.meetingAsk[id];
          if (!current?.busy) return s;
          const msgs = current.messages || [];
          const last = msgs[msgs.length - 1];
          const nextMsgs =
            last && last.role === "assistant" && last.busy
              ? [
                  ...msgs.slice(0, -1),
                  { ...last, busy: false, error: canceled ? "" : msg },
                ]
              : msgs;
          return {
            meetingAsk: {
              ...s.meetingAsk,
              [id]: {
                ...current,
                busy: false,
                error: canceled ? "" : msg,
                messages: nextMsgs,
              },
            },
          };
        });
      }
      if (!canceled) get().setError(err);
    }
  },

  cancelAsk: async (id) => {
    try {
      await bridge.rpc("cancelMeetingAsk", id);
    } catch {
      // ignore
    }
  },

  clearAskHistory: (id) =>
    set((s) => {
      if (s.meetingAsk[id]?.busy) return s;
      const next = { ...s.meetingAsk };
      delete next[id];
      return { meetingAsk: next };
    }),

  correctSegment: async (id, segmentId, text) => {
    try {
      await bridge.rpc("correct", { id, segment: segmentId, text });
      set((s) => {
        if (s.selectedSession?.id !== id) return s;
        const corrections = { ...(s.selectedSession.corrections || {}) };
        if (text === null) delete corrections[segmentId];
        else corrections[segmentId] = text;
        return { selectedSession: { ...s.selectedSession, corrections } };
      });
    } catch (err) {
      get().setError(err);
    }
  },

  resolveReviewSuggestion: async (id, segmentId, accept) => {
    try {
      await bridge.rpc("resolveReviewSuggestion", { id, segment: segmentId, accept });
    } catch (err) {
      get().setError(err);
    }
  },

  addImportFiles: async (paths) => {
    if (!paths.length) return;
    const existing = get().importFiles;
    const additions: QueuedImportFile[] = [...new Set(paths)]
      .filter((p) => !existing.some((f) => f.path === p))
      .map((path) => ({ path, pending: true, rangeDraft: { start: "", end: "" } }));
    if (!additions.length) return;
    set({ activeView: "home", importFiles: [...existing, ...additions] });
    for (const file of additions) {
      try {
        const meta = await bridge.rpc<MediaMeta>("probe", file.path);
        set((s) => ({
          importFiles: s.importFiles.map((f) =>
            f.path === file.path ? { ...f, pending: false, meta } : f,
          ),
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set((s) => ({
          importFiles: s.importFiles.map((f) =>
            f.path === file.path ? { ...f, pending: false, error: msg } : f,
          ),
        }));
      }
    }
  },

  removeImportFile: (index) =>
    set((s) => ({ importFiles: s.importFiles.filter((_, i) => i !== index) })),

  updateImportFileRange: (index, field, value) =>
    set((s) => ({
      importFiles: s.importFiles.map((f, i) =>
        i === index ? { ...f, rangeDraft: { ...f.rangeDraft, [field]: value } } : f,
      ),
    })),

  setUrlDraft: (url) =>
    set({
      urlDraft: url,
      urlMeta: null,
      urlTitle: "",
      urlRange: { start: "", end: "" },
      urlError: "",
      urlSignInNeeded: false,
    }),

  setShowUrlInput: (show) => set({ showUrlInput: show }),

  fetchUrlMeta: async (overrideUrl) => {
    const raw = (overrideUrl ?? get().urlDraft).trim();
    if (!raw) return;
    set({
      activeView: "home",
      showUrlInput: true,
      urlDraft: raw,
      urlFetching: true,
      urlError: "",
      urlSignInNeeded: false,
    });
    try {
      const meta = await bridge.rpc<MediaMeta>("metadata", raw);
      set({
        urlMeta: meta,
        urlTitle: meta?.title || "",
        urlFetching: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const needsSignIn = err instanceof BridgeError && err.code === "urlSignInRequired";
      set({
        urlFetching: false,
        urlError: msg,
        urlSignInNeeded: needsSignIn,
      });
    }
  },

  setUrlTitle: (title) => set({ urlTitle: title }),
  setUrlRange: (field, value) =>
    set((s) => ({ urlRange: { ...s.urlRange, [field]: value } })),
  setRetainMedia: (retain) => set({ retainMedia: retain }),
  setImportModelChoice: (modelId) => set({ importModelChoice: modelId }),
  setRecordingModelChoice: (modelId) => set({ recordingModelChoice: modelId }),
  clearImportDrafts: () =>
    set({
      importFiles: [],
      urlDraft: "",
      urlMeta: null,
      urlTitle: "",
      urlRange: { start: "", end: "" },
      urlError: "",
      urlSignInNeeded: false,
      showUrlInput: false,
    }),

  enqueueFiles: async () => {
    const { importFiles, retainMedia, importModelChoice } = get();
    if (!importFiles.length) return;
    try {
      const { parseTimeInput } = await import("@/lib/format");
      for (const file of importFiles) {
        const start = parseTimeInput(file.rangeDraft.start);
        const end = parseTimeInput(file.rangeDraft.end);
        if (Number.isNaN(start) || Number.isNaN(end)) {
          throw new Error("Enter valid timestamps like 90, 1:30, or 01:02:30.");
        }
        await bridge.rpc("enqueue", {
          sources: [file.path],
          kind: "file",
          retain: retainMedia,
          range: {
            ...(start !== undefined ? { start } : {}),
            ...(end !== undefined ? { end } : {}),
          },
          modelId: importModelChoice || "",
        });
      }
      set({ importFiles: [], importModelChoice: "", queueExpanded: true });
      get().pushToast(
        importFiles.length > 1 ? `Queued ${importFiles.length} files` : "Added to queue",
      );
    } catch (err) {
      get().setError(err);
    }
  },

  enqueueUrl: async () => {
    const { urlDraft, urlTitle, urlRange, retainMedia, importModelChoice } = get();
    if (!urlDraft.trim()) return;
    try {
      const { parseTimeInput } = await import("@/lib/format");
      const start = parseTimeInput(urlRange.start);
      const end = parseTimeInput(urlRange.end);
      if (Number.isNaN(start) || Number.isNaN(end)) {
        throw new Error("Enter valid timestamps like 90, 1:30, or 01:02:30.");
      }
      await bridge.rpc("enqueue", {
        sources: [urlDraft.trim()],
        kind: "url",
        retain: retainMedia,
        title: urlTitle.trim(),
        range: {
          ...(start !== undefined ? { start } : {}),
          ...(end !== undefined ? { end } : {}),
        },
        modelId: importModelChoice || "",
      });
      set({
        urlDraft: "",
        urlMeta: null,
        urlTitle: "",
        urlRange: { start: "", end: "" },
        showUrlInput: false,
        importModelChoice: "",
        queueExpanded: true,
      });
      get().pushToast("Link added to queue");
    } catch (err) {
      get().setError(err);
    }
  },

  cancelJob: async (id) => {
    try {
      await bridge.rpc("cancel", id);
    } catch (err) {
      get().setError(err);
    }
  },

  retryJob: async (id) => {
    try {
      await bridge.rpc("retry", id);
    } catch (err) {
      get().setError(err);
    }
  },

  clearQueue: async () => {
    try {
      await bridge.rpc("clearQueue");
    } catch (err) {
      get().setError(err);
    }
  },

  refreshCalendar: async () => {
    if (!get().calendarEnabled) {
      set({ calendarEvents: [] });
      return;
    }
    const days = get().calendarLookaheadDays;
    try {
      const status = await bridge.rpc<CalendarStatus>("calendarStatus");
      const nextStatus = status?.status || "unavailable";
      set({ calendarStatus: nextStatus });
      if (nextStatus === "authorized") {
        const events = await bridge.rpc<CalendarEvent[]>("calendarUpcoming", { days });
        if (get().calendarEnabled && get().calendarLookaheadDays === days) {
          set({ calendarEvents: Array.isArray(events) ? events : [] });
        }
      } else {
        set({ calendarEvents: [] });
      }
    } catch {
      set({ calendarStatus: "unavailable", calendarEvents: [] });
    }
  },

  setCalendarEnabled: async (enabled) => {
    preferences.set("calendarEnabled", String(enabled));
    set({ calendarEnabled: enabled });
    if (!enabled) {
      set({ calendarEvents: [] });
      return;
    }
    const days = get().calendarLookaheadDays;
    try {
      const res = await bridge.rpc<{ status: CalendarStatus["status"]; events?: CalendarEvent[] }>(
        "calendarRequestAccess",
        { days },
      );
      if (get().calendarEnabled && get().calendarLookaheadDays === days) {
        set({
          calendarStatus: res?.status || "unavailable",
          calendarEvents: Array.isArray(res?.events) ? res.events : [],
        });
      }
    } catch (err) {
      get().setError(err);
    }
  },

  setCalendarLookaheadDays: async (days) => {
    const normalized = normalizeCalendarLookaheadDays(days);
    preferences.set("calendarLookaheadDays", String(normalized));
    set({ calendarLookaheadDays: normalized });
    if (get().calendarEnabled) {
      await get().refreshCalendar();
    }
  },

  setGlobalHotkeyEnabled: async (enabled) => {
    preferences.set("globalHotkeyEnabled", String(enabled));
    set({ globalHotkeyEnabled: enabled });
    try {
      await bridge.rpc("setGlobalHotkeys", enabled);
    } catch (err) {
      get().setError(err);
    }
  },

  setModelPickerModalOpen: (open) => set({ modelPickerModalOpen: open }),
}));
