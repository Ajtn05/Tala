import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "@/App";
import { bridge } from "@/bridge/client";
import { createMockHandler } from "@/bridge/mock";
import { COLOR_SCHEMES, applyThemeToDOM, preferences } from "@/bridge/preferences";
import type { BridgeEvent, ColorSchemeId, Job, Session, Snapshot } from "@/bridge/types";
import { useTalaStore } from "@/store/useTalaStore";

interface RpcCall {
  action: string;
  data: unknown;
}

function setupMockBridge(overrides?: {
  onRpc?: (action: string, data: unknown, fallback: () => Promise<unknown>) => Promise<unknown> | undefined;
  mutateSnapshot?: (snap: Snapshot) => void;
}) {
  const calls: RpcCall[] = [];
  const baseHandler = createMockHandler((evt: BridgeEvent) => {
    bridge.emitSynthetic(evt);
  });

  bridge.setMockHandler(async (action: string, data: unknown) => {
    calls.push({ action, data });
    const fallback = async () => {
      const res = await baseHandler(action, data);
      if (action === "snapshot" && res && overrides?.mutateSnapshot) {
        overrides.mutateSnapshot(res as Snapshot);
      }
      return res;
    };
    if (overrides?.onRpc) {
      const custom = overrides.onRpc(action, data, fallback);
      if (custom !== undefined) {
        return custom;
      }
    }
    return fallback();
  });

  return { calls };
}

function resetStoreState() {
  useTalaStore.setState({
    hydrated: false,
    live: { active: false, state: "idle", mode: 0, sessionId: "" },
    model: { path: "", state: "checking", detail: "" },
    modelCatalog: [],
    modelInventory: {},
    jobs: [],
    sessions: [],
    defaultModelId: "large-v3-turbo-q5",
    settings: {
      modelPath: "",
      modelDir: "",
      language: "auto",
      prompt: "",
      menuBarIcon: true,
    },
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

    colorScheme: "linen",
    appearance: "system",
    resolvedAppearance: applyThemeToDOM("linen", "system"),
    displayMode: "clean",
    fontSize: 16,
    uiZoom: 1,
    autoScroll: true,

    historyQuery: "",
    historyType: "all",
    historyFolder: "",
    historySort: "newest",
    historyGroup: "date",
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

    calendarEnabled: true,
    calendarLookaheadDays: 1,
    calendarStatus: "notDetermined",
    calendarEvents: [],
    globalHotkeyEnabled: false,

    sessionViewOverrides: {},
    notebookTabs: {},
    meetingDrafts: {},
    enhancedDrafts: {},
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
  });
  document.documentElement.style.zoom = "";
}

async function renderApp(opts?: Parameters<typeof setupMockBridge>[0]) {
  const ctx = setupMockBridge(opts);
  const view = render(<App />);
  await waitFor(() => {
    expect(useTalaStore.getState().hydrated).toBe(true);
  });
  return { ...ctx, ...view };
}

describe("Tala 2.0 app integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.talaPreferences = {};
    delete document.documentElement.dataset.scheme;
    delete document.documentElement.dataset.appearance;
    resetStoreState();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    bridge.setMockHandler(null);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("Theme & Preferences", () => {
    it("defaults to linen scheme on fresh launch", async () => {
      await renderApp();
      expect(document.documentElement.dataset.scheme).toBe("linen");
      expect(useTalaStore.getState().colorScheme).toBe("linen");
      expect(preferences.get("colorScheme")).toBeNull();
    });

    it("switches across all 6 preserved themes and persists preferences", async () => {
      const user = userEvent.setup();
      await renderApp();

      await user.click(screen.getByRole("button", { name: "Settings" }));
      const preserved: ColorSchemeId[] = [
        "slate",
        "graphite",
        "evergreen",
        "iris",
        "tangerine",
        "lagoon",
      ];

      for (const schemeId of preserved) {
        const meta = COLOR_SCHEMES.find((s) => s.id === schemeId)!;
        const swatchBtn = await screen.findByRole("button", {
          name: new RegExp(meta.name, "i"),
        });
        await user.click(swatchBtn);
        expect(document.documentElement.dataset.scheme).toBe(schemeId);
        expect(preferences.get("colorScheme")).toBe(schemeId);
        expect(window.localStorage.getItem("Tala.colorScheme")).toBe(schemeId);
        expect(swatchBtn).toHaveAttribute("aria-pressed", "true");
      }
    });

    it("supports Light, Dark, and System appearance toggles", async () => {
      const user = userEvent.setup();
      await renderApp();

      await user.click(screen.getByRole("button", { name: "Settings" }));
      const appearanceGroup = await screen.findByRole("tablist", {
        name: "Appearance mode",
      });

      await user.click(within(appearanceGroup).getByRole("tab", { name: "Dark" }));
      expect(document.documentElement.dataset.appearance).toBe("dark");
      expect(preferences.get("appearance")).toBe("dark");

      await user.click(within(appearanceGroup).getByRole("tab", { name: "Light" }));
      expect(document.documentElement.dataset.appearance).toBe("light");
      expect(preferences.get("appearance")).toBe("light");

      await user.click(within(appearanceGroup).getByRole("tab", { name: "System" }));
      expect(preferences.get("appearance")).toBe("system");
      expect(document.documentElement.dataset.appearance).toBe("light");
    });
  });

  describe("Home Centered Feed & Granola Additions", () => {
    it("renders date-grouped sessions, filters by type, and searches with snippets", async () => {
      // Keep the 45-minute and 26-hour fixtures on separate local days, even at midnight.
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 18, 12) });
      const user = userEvent.setup();
      await renderApp();

      // Date groups from mock sessions (45m ago, 26h ago, 72h ago)
      expect(await screen.findByText("Today")).toBeInTheDocument();
      expect(screen.getByText("Yesterday")).toBeInTheDocument();
      expect(screen.getByText("This week")).toBeInTheDocument();
      expect(screen.getByText("Product design critique")).toBeInTheDocument();
      expect(screen.getByText("Fieldwork interview · Taglish")).toBeInTheDocument();
      expect(screen.getByText("Research methods lecture")).toBeInTheDocument();

      // Type filter: Meetings
      const typeFilter = screen.getByRole("tablist", {
        name: "Filter by session type",
      });
      await user.click(within(typeFilter).getByRole("tab", { name: "Meetings" }));
      expect(screen.getByText("Product design critique")).toBeInTheDocument();
      expect(screen.queryByText("Fieldwork interview · Taglish")).not.toBeInTheDocument();

      // Type filter: Transcripts
      await user.click(within(typeFilter).getByRole("tab", { name: "Transcripts" }));
      expect(screen.queryByText("Product design critique")).not.toBeInTheDocument();
      expect(screen.getByText("Fieldwork interview · Taglish")).toBeInTheDocument();
      expect(screen.getByText("Research methods lecture")).toBeInTheDocument();

      // Back to All and compact search starts collapsed behind magnifying glass
      await user.click(within(typeFilter).getByRole("tab", { name: "All" }));
      expect(
        screen.queryByRole("textbox", { name: "Search notes and transcripts" }),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Search sessions" }));
      const searchInput = screen.getByRole("textbox", {
        name: "Search notes and transcripts",
      });
      await user.type(searchInput, "Taglish");

      await waitFor(() => {
        expect(screen.queryByText("Product design critique")).not.toBeInTheDocument();
        expect(screen.getByText(/Fieldwork interview/i)).toBeInTheDocument();
        expect(screen.getByText(/malinaw na ang next steps/i)).toBeInTheDocument();
      });
    });

    it("shows a single actionable model setup alert when no model is ready", async () => {
      const user = userEvent.setup();
      await renderApp({
        mutateSnapshot: (snap) => {
          snap.model = { path: "", state: "missing", detail: "" };
          snap.modelInventory = { busy: false, download: { id: "", bytes: 0 }, statuses: {} };
        },
      });

      const alerts = await screen.findAllByText(/Model needed/i);
      expect(alerts).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Record" })).toBeDisabled();

      const setupBtn = screen.getByRole("button", { name: /Model needed.*Set up/i });
      await user.click(setupBtn);
      expect(await screen.findByRole("dialog", { name: "Settings" })).toBeInTheDocument();
      expect(await screen.findByText("Whisper Models")).toBeInTheDocument();
    });

    it("detects installed models from Go statuses/reused payload and falls back when default is unset", async () => {
      const user = userEvent.setup();
      await renderApp({
        mutateSnapshot: (snap) => {
          snap.settings.defaultModel = "";
          snap.model = {
            id: "large-v3-turbo",
            path: "/models/ggml-large-v3-turbo.bin",
            state: "reused",
            managed: true,
            detail: "Model verified and reused in place.",
          };
          snap.modelInventory = {
            busy: false,
            download: { id: "", bytes: 0 },
            statuses: {
              "large-v3-turbo": {
                id: "large-v3-turbo",
                path: "/models/ggml-large-v3-turbo.bin",
                state: "reused",
                managed: true,
                detail: "Model verified and reused in place.",
              },
            },
          };
        },
      });

      expect(await screen.findByText("Ready")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Record" })).toBeEnabled();

      await user.click(screen.getByRole("button", { name: "Settings" }));
      await user.click(await screen.findByRole("button", { name: "Models" }));
      expect(await screen.findByText("Whisper Models")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Remove Whisper Large v3 Turbo" }),
      ).toBeInTheDocument();
    });

    it("hides row Copy and Delete under a unified options menu", async () => {
      const user = userEvent.setup();
      const { calls } = await renderApp();

      const optionsBtn = await screen.findByRole("button", {
        name: "Options for Product design critique",
      });
      await user.click(optionsBtn);

      const copyBtn = await screen.findByRole("button", { name: "Copy" });
      expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
      await user.click(copyBtn);

      expect(calls.some((c) => c.action === "copy")).toBe(true);
      expect(useTalaStore.getState().activeView).toBe("home");

      await user.click(
        screen.getByRole("button", { name: "Options for Product design critique" }),
      );
      await user.click(await screen.findByRole("button", { name: "Delete" }));
      expect(calls.some((c) => c.action === "delete")).toBe(true);
    });

    it("renders ComingUpStrip with Calendar events and creates a pre-filled note with attendees", async () => {
      const user = userEvent.setup();
      const { calls } = await renderApp();

      const strip = await screen.findByRole("region", {
        name: "Upcoming calendar events",
      });
      expect(within(strip).getByText("Weekly Engineering Sync")).toBeInTheDocument();
      expect(within(strip).getByText("User Interview · Beta Cohort")).toBeInTheDocument();

      await user.click(within(strip).getByText("Weekly Engineering Sync"));

      await waitFor(() => {
        const createCall = calls.find((c) => c.action === "createMeetingNote");
        expect(createCall).toBeDefined();
        expect(createCall?.data).toEqual({
          title: "Weekly Engineering Sync",
          folder: "",
          attendees: ["Aldrin", "Aya", "Kenji"],
        });
      });

      // Opens the newly created meeting workspace with title & attendee chips
      expect(
        await screen.findByRole("textbox", { name: "Session title" }),
      ).toHaveValue("Weekly Engineering Sync");
      expect(screen.getByText("Aldrin")).toBeInTheDocument();
      expect(screen.getByText("Aya")).toBeInTheDocument();
      expect(screen.getByText("Kenji")).toBeInTheDocument();
    });

    it("fetches URL metadata and queues a link import with title and trim range", async () => {
      const user = userEvent.setup();
      const { calls } = await renderApp({
        onRpc: (action) => {
          if (action === "metadata") {
            return Promise.resolve({
              title: "Keynote Demo",
              duration: 600,
              extractor: "YouTube",
              url: "https://example.com/watch?v=123",
            });
          }
          if (action === "enqueue") {
            return Promise.resolve(null);
          }
          return undefined;
        },
      });

      await user.click(screen.getByRole("button", { name: "Import media link" }));
      const urlInput = await screen.findByPlaceholderText("Paste YouTube or media link…");
      await user.type(urlInput, "https://example.com/watch?v=123");
      await user.click(screen.getByRole("button", { name: "Fetch" }));

      const titleInput = await screen.findByRole("textbox", {
        name: "Transcript title",
      });
      expect(titleInput).toHaveValue("Keynote Demo");

      await user.clear(titleInput);
      await user.type(titleInput, "Trimmed Keynote");
      await user.type(screen.getByRole("textbox", { name: "Start time" }), "1:30");
      await user.type(screen.getByRole("textbox", { name: "End time" }), "03:00");
      await user.click(screen.getByRole("button", { name: "Add to queue" }));

      await waitFor(() => {
        const enqueueCall = calls.find((c) => c.action === "enqueue");
        expect(enqueueCall).toBeDefined();
        expect(enqueueCall?.data).toEqual({
          sources: ["https://example.com/watch?v=123"],
          kind: "url",
          retain: false,
          title: "Trimmed Keynote",
          range: { start: 90, end: 180 },
          modelId: "",
        });
      });
    });

    it("renders QueuePill progress and expands into queue card with Cancel, Retry, and Clear", async () => {
      const user = userEvent.setup();
      const jobs: Job[] = [
        {
          id: "job-active",
          title: "Product sync recording",
          source: "sync.mp4",
          kind: "file",
          state: "transcribing",
          progress: 0.42,
          duration: 300,
          processed: 126,
          elapsed: 18,
          retain: false,
        },
        {
          id: "job-failed",
          title: "Broken link import",
          source: "https://example.com/fail",
          kind: "url",
          state: "failed",
          progress: 0,
          duration: 0,
          processed: 0,
          elapsed: 2,
          error: "Network timeout",
          retain: false,
        },
      ];

      const { calls } = await renderApp({
        mutateSnapshot: (snap) => {
          snap.jobs = jobs;
        },
      });

      const pill = await screen.findByRole("button", {
        name: "Toggle transcription queue",
      });
      expect(pill).toHaveTextContent("Queue");
      expect(pill).toHaveTextContent("42%");
      expect(pill).toHaveTextContent("2");

      await user.click(pill);
      expect(await screen.findByText("Product sync recording")).toBeInTheDocument();
      expect(screen.getByText("Broken link import")).toBeInTheDocument();
      expect(screen.getByText("Network timeout")).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: "Cancel Product sync recording" }),
      );
      await user.click(
        screen.getByRole("button", { name: "Retry Broken link import" }),
      );
      await user.click(screen.getByRole("button", { name: "Clear finished" }));

      expect(calls.find((c) => c.action === "cancel")?.data).toBe("job-active");
      expect(calls.find((c) => c.action === "retry")?.data).toBe("job-failed");
      expect(calls.find((c) => c.action === "clearQueue")).toBeDefined();
    });
  });

  describe("Command Palette (⌘K)", () => {
    it("opens on Meta+K, filters items, and executes theme and settings actions", async () => {
      const user = userEvent.setup();
      await renderApp();

      fireEvent.keyDown(window, { key: "k", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: "Command palette" });
      const input = within(dialog).getByPlaceholderText("Search Tala…");

      // Filter and switch theme
      await user.type(input, "Evergreen");
      expect(within(dialog).getByText("Evergreen")).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: /Evergreen/i }));
      expect(document.documentElement.dataset.scheme).toBe("evergreen");
      expect(preferences.get("colorScheme")).toBe("evergreen");

      // Re-open with Meta+K, filter and open Settings
      fireEvent.keyDown(window, { key: "k", metaKey: true });
      const dialog2 = await screen.findByRole("dialog", { name: "Command palette" });
      const input2 = within(dialog2).getByPlaceholderText("Search Tala…");
      await user.type(input2, "Open Settings");
      await user.click(within(dialog2).getByRole("button", { name: /Open Settings/i }));
      expect(await screen.findByRole("dialog", { name: "Settings" })).toBeInTheDocument();
    });
  });

  describe("Meeting Workspace, Citations & Floating Dock", () => {
    async function openDesignCritique(opts?: Parameters<typeof renderApp>[0]) {
      const user = userEvent.setup();
      const ctx = await renderApp(opts);
      const sessionCard = await screen.findByText("Product design critique");
      await user.click(sessionCard);
      await screen.findByRole("textbox", { name: "Session title" });
      return { user, ...ctx };
    }

    it("displays inline editable title, folder pill, attendees, titlebar Back button, and unified switcher + options under title", async () => {
      const { user } = await openDesignCritique();

      const titleInput = screen.getByRole("textbox", { name: "Session title" });
      expect(titleInput).toHaveValue("Product design critique");
      expect(screen.getByRole("button", { name: "Product" })).toBeInTheDocument();
      expect(screen.getByText("Maya")).toBeInTheDocument();
      expect(screen.getByText("Paolo")).toBeInTheDocument();

      // Back button lives in the top app titlebar (same row as Tala wordmark)
      const backBtn = screen.getByRole("button", { name: "Back to Home" });
      const titlebar = backBtn.closest("header");
      expect(titlebar).not.toBeNull();
      expect(titlebar).toHaveTextContent("Tala");

      // Combined switcher + Split toggle + ••• options live together under the title
      const viewToggle = screen.getByRole("tablist", { name: "Workspace view" });
      const notesTab = within(viewToggle).getByRole("tab", { name: "My notes" });
      expect(notesTab).toHaveAttribute("aria-selected", "true");
      expect(notesTab).toHaveAttribute("aria-haspopup", "menu");
      expect(
        within(viewToggle).getByRole("tab", { name: "Transcript" }),
      ).toHaveAttribute("aria-selected", "false");

      const splitBtn = screen.getByRole("button", { name: "Split view" });
      expect(splitBtn).toHaveAttribute("aria-pressed", "false");

      const optionsBtn = screen.getByRole("button", { name: "Session options" });
      const sessionHeader = titleInput.closest("header");
      expect(sessionHeader).not.toBeNull();
      expect(sessionHeader).toContainElement(viewToggle);
      expect(sessionHeader).toContainElement(splitBtn);
      expect(sessionHeader).toContainElement(optionsBtn);

      // Toggle Split view on, then switch My notes -> Enhanced via dropdown while staying in Split
      await user.click(splitBtn);
      expect(splitBtn).toHaveAttribute("aria-pressed", "true");
      expect(notesTab).toHaveAttribute("aria-selected", "true");

      await user.click(notesTab);
      const noteMenu = await screen.findByRole("menu", { name: "Note version" });
      await user.click(within(noteMenu).getByRole("menuitemradio", { name: "Enhanced" }));

      expect(within(viewToggle).getByRole("tab", { name: "Enhanced" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(splitBtn).toHaveAttribute("aria-pressed", "true");

      // Toggling Split off keeps Enhanced open in single-pane Notes view
      await user.click(splitBtn);
      expect(splitBtn).toHaveAttribute("aria-pressed", "false");
      expect(within(viewToggle).getByRole("tab", { name: "Enhanced" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    it("hides Enhanced dropdown until enhanced notes exist and removes redundant empty Enhance button", async () => {
      const user = userEvent.setup();
      await renderApp();
      await user.click(await screen.findByText("Research methods lecture"));
      await screen.findByRole("textbox", { name: "Session title" });

      const viewToggle = screen.getByRole("tablist", { name: "Workspace view" });
      const notesTab = within(viewToggle).getByRole("tab", { name: "Notes" });
      expect(notesTab).not.toHaveAttribute("aria-haspopup");
      expect(screen.queryByRole("menu", { name: "Note version" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Set up AI" })).not.toBeInTheDocument();
    });

    it("greys out Enhance and template buttons while a session is transcribing", async () => {
      const user = userEvent.setup();
      await renderApp({
        mutateSnapshot: (snap) => {
          snap.sessions[0].status = "processing";
        },
        onRpc: (action, data, fallback) => {
          if (action === "get" && data === "a1b2c3d4e5f6012345678901") {
            return fallback().then((res) => ({
              ...(res as Session),
              status: "processing",
            }));
          }
          return undefined;
        },
      });
      await user.click(await screen.findByText("Product design critique"));
      await screen.findByRole("textbox", { name: "Session title" });

      const enhanceBtn = screen.getByRole("button", { name: "Enhance" });
      const templateBtn = screen.getByRole("button", {
        name: "Choose enhancement template",
      });
      expect(enhanceBtn).toBeDisabled();
      expect(templateBtn).toBeDisabled();
    });

    it("handles reviewSuggestion (sessionId/segmentId) and correction live events", async () => {
      await openDesignCritique();

      act(() => {
        bridge.emitSynthetic({
          type: "reviewSuggestion",
          data: {
            sessionId: "a1b2c3d4e5f6012345678901",
            segmentId: "seg-1",
            text: "Suggested wording",
          },
        });
        bridge.emitSynthetic({
          type: "correction",
          data: {
            id: "a1b2c3d4e5f6012345678901",
            segment: "seg-2",
            text: "Corrected wording",
          },
        });
      });

      await waitFor(() => {
        const sel = useTalaStore.getState().selectedSession!;
        expect(sel.suggestions?.["seg-1"]).toBe("Suggested wording");
        expect(sel.corrections?.["seg-2"]).toBe("Corrected wording");
      });
    });

    it("switches Notes -> Split and highlights target segment when clicking a citation chip", async () => {
      const { user } = await openDesignCritique();

      const viewToggle = screen.getByRole("tablist", { name: "Workspace view" });
      await user.click(within(viewToggle).getByRole("tab", { name: "My notes" }));
      const noteMenu = await screen.findByRole("menu", { name: "Note version" });
      await user.click(within(noteMenu).getByRole("menuitemradio", { name: "Enhanced" }));

      const sourcesToggle = await screen.findByRole("button", { name: /Sources · 2/i });
      expect(sourcesToggle).toHaveAttribute("aria-expanded", "false");
      expect(
        screen.queryByRole("button", {
          name: /Keep Linen as the default warm theme/i,
        }),
      ).not.toBeInTheDocument();

      await user.click(sourcesToggle);
      expect(sourcesToggle).toHaveAttribute("aria-expanded", "true");

      const citationChip = screen.getByRole("button", {
        name: /Keep Linen as the default warm theme/i,
      });
      await user.click(citationChip);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Split view" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      });
      expect(within(viewToggle).getByRole("tab", { name: "Enhanced" })).toHaveAttribute(
        "aria-selected",
        "true",
      );

      expect(useTalaStore.getState().highlightedSegmentId).toBe("seg-1");
      const segmentText = await screen.findByText(
        /Linen feels way calmer as the default/i,
      );
      expect(segmentText.closest(".segment-cited-pulse")).not.toBeNull();
    });

    it("morphs FloatingDock during live recording with waveform, Pause/Resume, and Stop", async () => {
      let liveState = {
        active: false,
        paused: false,
        state: "idle",
        mode: 0,
        sessionId: "",
        started: "",
      };
      const { user, calls } = await openDesignCritique({
        onRpc: (action) => {
          if (action === "pause") {
            liveState = { ...liveState, paused: true };
            bridge.emitSynthetic({ type: "live", data: liveState });
            return Promise.resolve(null);
          }
          if (action === "resume") {
            liveState = { ...liveState, paused: false };
            bridge.emitSynthetic({ type: "live", data: liveState });
            return Promise.resolve(null);
          }
          if (action === "stop") {
            liveState = { ...liveState, active: false, paused: false, state: "idle" };
            bridge.emitSynthetic({ type: "live", data: liveState });
            return Promise.resolve(null);
          }
          return undefined;
        },
      });
      const sessionId = useTalaStore.getState().selectedSession!.id;
      liveState = {
        active: true,
        paused: false,
        state: "recording",
        mode: 0,
        sessionId,
        started: new Date().toISOString(),
      };

      // Emit live recording event
      act(() => {
        bridge.emitSynthetic({
          type: "live",
          data: liveState,
        });
      });

      const pauseBtn = await screen.findByRole("button", { name: "Pause recording" });
      const stopBtn = screen.getByRole("button", { name: "Stop recording" });
      expect(pauseBtn).toBeInTheDocument();
      expect(stopBtn).toBeInTheDocument();

      // Verify waveform bars rendered inside dock recording controls
      const dockRow = pauseBtn.parentElement!;
      expect(dockRow.querySelectorAll('div[aria-hidden="true"] span').length).toBe(14);

      // Pause -> Resume
      await user.click(pauseBtn);
      await waitFor(() => {
        expect(calls.some((c) => c.action === "pause")).toBe(true);
      });
      const resumeBtn = await screen.findByRole("button", { name: "Resume recording" });
      await user.click(resumeBtn);
      await waitFor(() => {
        expect(calls.some((c) => c.action === "resume")).toBe(true);
      });

      // Stop returns dock to idle
      await user.click(stopBtn);
      await waitFor(() => {
        expect(calls.some((c) => c.action === "stop")).toBe(true);
        expect(screen.getByRole("button", { name: "Record" })).toBeInTheDocument();
      });
    });

    it("opens Ask Tala drawer via ⌘J, shows recipe chips, and dispatches askMeeting RPC", async () => {
      const { user, calls } = await openDesignCritique({
        mutateSnapshot: (snap) => {
          snap.settings.skipCloudConfirm = true;
        },
      });
      const sessionId = (useTalaStore.getState().selectedSession as Session).id;

      fireEvent.keyDown(window, { key: "j", metaKey: true });

      const recipeChip = await screen.findByRole("button", {
        name: "Follow-up email",
      });
      expect(screen.getByRole("button", { name: "Action table" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Slack recap" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Key decisions" })).toBeInTheDocument();

      await user.click(recipeChip);

      await waitFor(() => {
        const askCall = calls.find((c) => c.action === "askMeeting");
        expect(askCall).toBeDefined();
        expect(askCall?.data).toEqual({
          sessionId,
          question: "Follow-up email",
          recipe: "follow-up-email",
          provider: "gemini",
          model: "gemini-3.8-flash",
          account: "",
        });
      });
    });

    it("renders Ask Tala markdown tables, opens safe links via RPC, and sizes drawer responsively", async () => {
      const { user, calls } = await openDesignCritique({
        mutateSnapshot: (snap) => {
          snap.settings.skipCloudConfirm = true;
        },
      });

      fireEvent.keyDown(window, { key: "j", metaKey: true });
      const actionChip = await screen.findByRole("button", { name: "Action table" });
      const drawer = actionChip.closest(".tala-panel");
      expect(drawer).not.toBeNull();
      expect(drawer!.className).toContain("clamp(340px,68vw,740px)");
      expect(drawer!.className).toContain("max-h-[min(66vh,calc(100vh-156px))]");

      await user.click(actionChip);

      const docLink = await screen.findByRole("link", { name: "design docs" });
      expect(screen.queryByText("Grounded in this session")).not.toBeInTheDocument();
      const prose = docLink.closest(".tala-prose");
      expect(prose).not.toBeNull();
      expect(prose!.className).toContain("tala-prose-compact");
      expect(prose!.querySelector(".tala-table-wrap table")).not.toBeNull();
      expect(within(prose! as HTMLElement).getByText("Maya")).toBeInTheDocument();

      await user.click(docLink);
      await waitFor(() => {
        expect(calls.find((c) => c.action === "openSignIn")?.data).toEqual({
          url: "https://example.com/docs",
          browser: "other",
        });
      });
    });

    it("keeps previous Ask Tala messages as a multi-turn chat and supports clearing", async () => {
      const { user, calls } = await openDesignCritique({
        mutateSnapshot: (snap) => {
          snap.settings.skipCloudConfirm = true;
        },
      });
      const sessionId = (useTalaStore.getState().selectedSession as Session).id;

      fireEvent.keyDown(window, { key: "j", metaKey: true });
      const input = await screen.findByPlaceholderText("Ask about this meeting");
      await user.type(input, "What are the action items?");
      await user.click(screen.getByRole("button", { name: "Send question" }));

      expect(await screen.findByText("What are the action items?")).toBeInTheDocument();
      expect(
        await screen.findByText("Summary for: What are the action items?"),
      ).toBeInTheDocument();
      expect(screen.queryByText("Grounded in this session")).not.toBeInTheDocument();

      const firstCall = calls.filter((c) => c.action === "askMeeting")[0];
      expect(firstCall?.data).not.toHaveProperty("history");

      // Send a follow-up — prior turn stays visible and is sent as history
      const followUpInput = await screen.findByPlaceholderText("Ask a follow-up…");
      await user.type(followUpInput, "Who owns the mockups?");
      await user.click(screen.getByRole("button", { name: "Send question" }));

      expect(await screen.findByText("Who owns the mockups?")).toBeInTheDocument();
      expect(
        await screen.findByText("Summary for: Who owns the mockups?"),
      ).toBeInTheDocument();
      // Previous turn is still present in the chat thread
      expect(screen.getByText("What are the action items?")).toBeInTheDocument();
      expect(
        screen.getByText("Summary for: What are the action items?"),
      ).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Copy" })).toHaveLength(2);

      const secondCall = calls.filter((c) => c.action === "askMeeting")[1];
      const secondPayload = secondCall?.data as {
        sessionId: string;
        question: string;
        history?: { role: string; content: string }[];
      };
      expect(secondPayload.sessionId).toBe(sessionId);
      expect(secondPayload.question).toBe("Who owns the mockups?");
      expect(secondPayload.history).toHaveLength(2);
      expect(secondPayload.history?.[0]).toEqual({
        role: "user",
        content: "What are the action items?",
      });
      expect(secondPayload.history?.[1].role).toBe("assistant");
      expect(secondPayload.history?.[1].content).toContain(
        "Summary for: What are the action items?",
      );

      // Clear removes the chat thread
      await user.click(screen.getByRole("button", { name: "Clear" }));
      expect(
        screen.queryByText("What are the action items?"),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Who owns the mockups?")).not.toBeInTheDocument();
      expect(
        screen.getByPlaceholderText("Ask about this meeting"),
      ).toBeInTheDocument();
    });

    it("supports silent Cmd +/-/0 UI zoom with clamping and persistence", async () => {
      await renderApp();

      // Cmd+= zooms in silently
      fireEvent.keyDown(window, { key: "=", metaKey: true });
      expect(useTalaStore.getState().uiZoom).toBe(1.1);
      expect(preferences.get("uiZoom")).toBe("1.1");
      expect(document.documentElement.style.zoom).toBe("1.1");
      expect(useTalaStore.getState().toasts).toHaveLength(0);

      // Cmd++ zooms in further and clamps at 1.5
      for (let i = 0; i < 6; i++) {
        fireEvent.keyDown(window, { key: "+", metaKey: true });
      }
      expect(useTalaStore.getState().uiZoom).toBe(1.5);
      expect(preferences.get("uiZoom")).toBe("1.5");
      expect(useTalaStore.getState().toasts).toHaveLength(0);

      // Cmd+- zooms out and clamps at 0.7
      for (let i = 0; i < 12; i++) {
        fireEvent.keyDown(window, { key: "-", metaKey: true });
      }
      expect(useTalaStore.getState().uiZoom).toBe(0.7);
      expect(preferences.get("uiZoom")).toBe("0.7");
      expect(document.documentElement.style.zoom).toBe("0.7");
      expect(useTalaStore.getState().toasts).toHaveLength(0);

      // Cmd+0 resets to 1 silently
      fireEvent.keyDown(window, { key: "0", metaKey: true });
      expect(useTalaStore.getState().uiZoom).toBe(1);
      expect(preferences.get("uiZoom")).toBe("1");
      expect(document.documentElement.style.zoom).toBe("");
      expect(useTalaStore.getState().toasts).toHaveLength(0);
    });

    it("hides live auto-scroll when idle and supports refined Copy & Export menu", async () => {
      const { user, calls } = await openDesignCritique();

      // Switch to Transcript view — idle sessions shouldn't show the live auto-scroll button
      const viewToggle = screen.getByRole("tablist", { name: "Workspace view" });
      await user.click(within(viewToggle).getByRole("tab", { name: "Transcript" }));
      expect(
        screen.queryByRole("button", { name: "Toggle auto-scroll" }),
      ).not.toBeInTheDocument();

      // Open Copy & Export menu (defaults export target to Transcript while in Transcript view)
      await user.click(screen.getByRole("button", { name: "Copy or export" }));
      expect(await screen.findByText("Copy to clipboard")).toBeInTheDocument();
      expect(screen.getByText("Export file")).toBeInTheDocument();

      const exportTabs = screen.getByRole("tablist", { name: "Export content" });
      expect(within(exportTabs).getByRole("tab", { name: "Transcript" })).toHaveAttribute(
        "aria-selected",
        "true",
      );

      await user.click(screen.getByRole("button", { name: ".srt" }));
      await waitFor(() => {
        expect(calls.find((c) => c.action === "export")?.data).toEqual({
          id: useTalaStore.getState().selectedSession!.id,
          format: "srt",
          mode: "timestamps",
        });
      });

      // Switch export target to Notes and export Markdown
      await user.click(screen.getByRole("button", { name: "Copy or export" }));
      const exportTabs2 = await screen.findByRole("tablist", { name: "Export content" });
      await user.click(within(exportTabs2).getByRole("tab", { name: "Notes" }));
      await user.click(screen.getByRole("button", { name: /Markdown/i }));

      await waitFor(() => {
        const exportCalls = calls.filter((c) => c.action === "export");
        expect(exportCalls[exportCalls.length - 1]?.data).toEqual({
          id: useTalaStore.getState().selectedSession!.id,
          format: "md",
          mode: "meeting",
        });
      });
    });
  });

  describe("Settings Sheet", () => {
    it("opens via ⌘,, renders all 5 tabs and 7 theme swatches, and toggles Calendar & hotkeys", async () => {
      const user = userEvent.setup();
      const { calls } = await renderApp();

      fireEvent.keyDown(window, { key: ",", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: "Settings" });

      // All 5 navigation tabs
      const nav = within(dialog).getByRole("navigation", { name: "Settings sections" });
      for (const tabLabel of [
        "Appearance",
        "Audio & Shortcuts",
        "Models",
        "AI Notes",
        "Imports",
      ]) {
        expect(within(nav).getByRole("button", { name: tabLabel })).toBeInTheDocument();
      }

      // All 7 theme swatch cards on Appearance tab
      for (const scheme of COLOR_SCHEMES) {
        expect(
          within(dialog).getByRole("button", { name: new RegExp(scheme.name, "i") }),
        ).toBeInTheDocument();
      }

      // Switch to Audio & Shortcuts and toggle Calendar + Global hotkeys
      await user.click(within(nav).getByRole("button", { name: "Audio & Shortcuts" }));

      const calendarSwitch = await within(dialog).findByRole("switch", {
        name: "Upcoming meetings from macOS Calendar",
      });
      const hotkeysSwitch = within(dialog).getByRole("switch", {
        name: "Global hotkeys",
      });

      expect(calendarSwitch).toHaveAttribute("aria-checked", "true");
      const lookaheadSelect = within(dialog).getByLabelText("Calendar lookahead");
      expect(lookaheadSelect).toBeEnabled();
      expect(lookaheadSelect).toHaveValue("1");

      await user.click(calendarSwitch);
      expect(calendarSwitch).toHaveAttribute("aria-checked", "false");
      expect(preferences.get("calendarEnabled")).toBe("false");
      expect(lookaheadSelect).toBeDisabled();

      expect(hotkeysSwitch).toHaveAttribute("aria-checked", "false");
      await user.click(hotkeysSwitch);
      expect(hotkeysSwitch).toHaveAttribute("aria-checked", "true");
      expect(preferences.get("globalHotkeyEnabled")).toBe("true");
      await waitFor(() => {
        const hkCall = calls.find((c) => c.action === "setGlobalHotkeys");
        expect(hkCall?.data).toBe(true);
      });

      // Verify remaining tabs render cleanly
      await user.click(within(nav).getByRole("button", { name: "Models" }));
      expect(await within(dialog).findByText("Whisper Models")).toBeInTheDocument();

      await user.click(within(nav).getByRole("button", { name: "AI Notes" }));
      expect(await within(dialog).findByText("Enhancement Provider")).toBeInTheDocument();

      await user.click(within(nav).getByRole("button", { name: "Imports" }));
      expect(await within(dialog).findByText("Bundled Media Tools")).toBeInTheDocument();
    });

    it("changes calendar lookahead range, persists preference, and updates ComingUpStrip", async () => {
      const user = userEvent.setup();
      const { calls } = await renderApp();

      // Default lookahead (Today) shows today's events only
      const strip = await screen.findByRole("region", {
        name: "Upcoming calendar events",
      });
      expect(within(strip).getByText("Weekly Engineering Sync")).toBeInTheDocument();
      expect(within(strip).queryByText("Quarterly Roadmap Review")).not.toBeInTheDocument();
      expect(
        calls.find((c) => c.action === "calendarUpcoming")?.data,
      ).toEqual({ days: 1 });

      // Open Settings -> Audio & Shortcuts and widen lookahead to Next 14 days
      fireEvent.keyDown(window, { key: ",", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: "Settings" });
      const nav = within(dialog).getByRole("navigation", { name: "Settings sections" });
      await user.click(within(nav).getByRole("button", { name: "Audio & Shortcuts" }));

      const lookaheadSelect = await within(dialog).findByLabelText("Calendar lookahead");
      expect(within(lookaheadSelect).getByRole("option", { name: "Today" })).toBeInTheDocument();
      expect(
        within(lookaheadSelect).getByRole("option", { name: "Today & tomorrow" }),
      ).toBeInTheDocument();
      expect(
        within(lookaheadSelect).getByRole("option", { name: "Next 3 days" }),
      ).toBeInTheDocument();
      expect(
        within(lookaheadSelect).getByRole("option", { name: "Next 7 days" }),
      ).toBeInTheDocument();
      expect(
        within(lookaheadSelect).getByRole("option", { name: "Next 14 days" }),
      ).toBeInTheDocument();
      expect(
        within(lookaheadSelect).getByRole("option", { name: "Next 30 days" }),
      ).toBeInTheDocument();

      await user.selectOptions(lookaheadSelect, "14");

      await waitFor(() => {
        expect(preferences.get("calendarLookaheadDays")).toBe("14");
        expect(window.localStorage.getItem("Tala.calendarLookaheadDays")).toBe("14");
        const upcomingCalls = calls.filter((c) => c.action === "calendarUpcoming");
        expect(upcomingCalls[upcomingCalls.length - 1]?.data).toEqual({ days: 14 });
      });

      // Toggling Calendar off then back on passes saved lookahead to calendarRequestAccess
      const calendarSwitch = within(dialog).getByRole("switch", {
        name: "Upcoming meetings from macOS Calendar",
      });
      await user.click(calendarSwitch);
      expect(lookaheadSelect).toBeDisabled();
      await user.click(calendarSwitch);
      await waitFor(() => {
        const accessCall = calls.find((c) => c.action === "calendarRequestAccess");
        expect(accessCall?.data).toEqual({ days: 14 });
      });

      // Close Settings and verify future-day events now appear in ComingUpStrip
      await user.click(within(dialog).getByRole("button", { name: "Close settings" }));
      const updatedStrip = await screen.findByRole("region", {
        name: "Upcoming calendar events",
      });
      expect(
        within(updatedStrip).getByText("Quarterly Roadmap Review"),
      ).toBeInTheDocument();
      // 4th event sits behind the +1 more toggle
      expect(
        within(updatedStrip).queryByText("Design System Retrospective"),
      ).not.toBeInTheDocument();
      await user.click(within(updatedStrip).getByRole("button", { name: "+1 more" }));
      expect(
        within(updatedStrip).getByText("Design System Retrospective"),
      ).toBeInTheDocument();
    });

    it("splits Local, Subscription plans (ChatGPT + Antigravity), and API keys with reasoning level", async () => {
      const user = userEvent.setup();
      const { calls } = await renderApp();

      fireEvent.keyDown(window, { key: ",", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: "Settings" });
      const nav = within(dialog).getByRole("navigation", { name: "Settings sections" });
      await user.click(within(nav).getByRole("button", { name: "AI Notes" }));

      const categoryTabs = await within(dialog).findByRole("tablist", {
        name: "Provider category",
      });
      expect(within(categoryTabs).getByRole("tab", { name: "Local" })).toBeInTheDocument();
      expect(
        within(categoryTabs).getByRole("tab", { name: "Subscription plans" }),
      ).toBeInTheDocument();
      expect(
        within(categoryTabs).getByRole("tab", { name: "API keys" }),
      ).toBeInTheDocument();

      // Switch to Subscription plans and verify ChatGPT plan & Google Antigravity are offered
      await user.click(
        within(categoryTabs).getByRole("tab", { name: "Subscription plans" }),
      );
      const planSelect = await within(dialog).findByLabelText("Plan");
      expect(within(planSelect).getByRole("option", { name: "ChatGPT plan" })).toBeInTheDocument();
      expect(
        within(planSelect).getByRole("option", { name: "Google Antigravity" }),
      ).toBeInTheDocument();

      await user.selectOptions(planSelect, "antigravity");
      expect(
        await within(dialog).findByText(/official local Antigravity CLI/i),
      ).toBeInTheDocument();

      // Switch to API keys, configure Custom / Other API with reasoning level, and save
      await user.click(within(categoryTabs).getByRole("tab", { name: "API keys" }));
      const apiSelect = await within(dialog).findByLabelText("API provider");
      expect(within(apiSelect).getByRole("option", { name: "OpenAI API" })).toBeInTheDocument();
      expect(
        within(apiSelect).getByRole("option", { name: "Google Gemini API" }),
      ).toBeInTheDocument();
      expect(
        within(apiSelect).getByRole("option", { name: "Anthropic Claude API" }),
      ).toBeInTheDocument();
      expect(
        within(apiSelect).getByRole("option", { name: "Custom / Other API" }),
      ).toBeInTheDocument();

      await user.selectOptions(apiSelect, "custom");
      await user.type(within(dialog).getByLabelText("Base URL"), "https://openrouter.ai/api/v1");
      await user.type(within(dialog).getByLabelText("Provider name (optional)"), "OpenRouter");
      await user.type(within(dialog).getByLabelText("Model ID"), "openai/gpt-5.4-mini");
      await user.type(within(dialog).getByLabelText("API key"), "custom-unrecognized-key-999");
      await user.selectOptions(within(dialog).getByLabelText("Reasoning level"), "high");

      await user.click(within(dialog).getByRole("button", { name: "Save provider" }));

      await waitFor(() => {
        const providerCall = calls.find((c) => c.action === "meetingProvider");
        expect(providerCall?.data).toEqual({
          provider: "custom",
          model: "openai/gpt-5.4-mini",
          key: "custom-unrecognized-key-999",
          account: "",
          reasoning: "high",
          baseUrl: "https://openrouter.ai/api/v1",
          label: "OpenRouter",
        });
      });
    });
  });

  describe("Adaptive Setup Walkthrough", () => {
    it("auto-opens on fresh install with 4-page visual tour, adapts setup steps, and completes inline setup", async () => {
      const user = userEvent.setup();
      const { calls } = await renderApp({
        mutateSnapshot: (snap) => {
          snap.hasSavedSettings = false;
          snap.sessions = [];
          snap.jobs = [];
          snap.model = { path: "", state: "missing", detail: "" };
          snap.modelInventory = { busy: false, download: { id: "", bytes: 0 }, statuses: {} };
          snap.meetingSummary = { available: true, ready: false, busy: false };
          snap.meetingProviders.provider = "";
          snap.meetingProviders.model = "";
          snap.settings.urlAuth = {};
        },
      });

      const dialog = await screen.findByRole("dialog", { name: "Welcome to Tala" });

      // 4-page Quick tour with no setup check grid
      const tourNav = within(dialog).getByRole("navigation", { name: "Quick tour" });
      expect(within(tourNav).getAllByRole("button")).toHaveLength(4);
      expect(within(dialog).queryByText(/Setup check on this Mac/i)).not.toBeInTheDocument();
      expect(within(dialog).getByRole("heading", { name: "Start from Home" })).toBeInTheDocument();
      expect(within(dialog).getByText("Next: Setup (3)")).toBeInTheDocument();

      // Tour 1 -> 2 -> 3 -> 4
      await user.click(within(dialog).getByRole("button", { name: "Next" }));
      expect(
        await within(dialog).findByRole("heading", { name: "Drop files or paste links" }),
      ).toBeInTheDocument();

      await user.click(within(dialog).getByRole("button", { name: "Next" }));
      expect(
        await within(dialog).findByRole("heading", { name: "Enhance, ask, and export" }),
      ).toBeInTheDocument();

      await user.click(within(dialog).getByRole("button", { name: "Next" }));
      expect(
        await within(dialog).findByRole("heading", { name: "Everything at your fingertips" }),
      ).toBeInTheDocument();

      // Tour 4 -> Setup phase (adaptive stepper omits bundled Media Tools)
      await user.click(within(dialog).getByRole("button", { name: /Set up Tala/i }));
      const stepper = await within(dialog).findByRole("navigation", { name: "Setup steps" });
      expect(within(stepper).getByRole("button", { name: /Transcription/i })).toBeInTheDocument();
      expect(within(stepper).getByRole("button", { name: /AI Notes/i })).toBeInTheDocument();
      expect(within(stepper).queryByRole("button", { name: /Media Tools/i })).not.toBeInTheDocument();
      expect(within(stepper).getByRole("button", { name: /Private Links/i })).toBeInTheDocument();

      expect(
        await within(dialog).findByRole("heading", { name: "Transcription model" }),
      ).toBeInTheDocument();
      // Recognition language picker is omitted (Auto by default)
      expect(within(dialog).queryByText("Recognition language")).not.toBeInTheDocument();
      // Single skip button before download
      expect(within(dialog).getByRole("button", { name: "Skip for now" })).toBeInTheDocument();
      expect(within(dialog).queryByRole("button", { name: "Next" })).not.toBeInTheDocument();

      await user.click(
        await within(dialog).findByRole("button", { name: /Download Large v3 Turbo Q5/i }),
      );
      await waitFor(() => {
        expect(calls.some((c) => c.action === "downloadModel" && c.data === "large-v3-turbo-q5")).toBe(true);
      });

      // Footer flips from Skip for now -> Next once model is ready
      const nextBtn = await within(dialog).findByRole("button", { name: "Next" });
      await user.click(nextBtn);

      // AI Notes step: one-click ChatGPT sign-in auto-saves provider
      expect(
        await within(dialog).findByRole("heading", { name: "AI Notes assistant" }),
      ).toBeInTheDocument();
      await user.click(
        await within(dialog).findByRole("button", { name: /Sign in in browser/i }),
      );
      await waitFor(() => {
        expect(calls.some((c) => c.action === "chatGPTAccount")).toBe(true);
        expect(calls.some((c) => c.action === "meetingProvider")).toBe(true);
      });
      await user.click(await within(dialog).findByRole("button", { name: "Next" }));

      // Private Links step: pick Chrome and finish with unified CTA
      expect(
        await within(dialog).findByRole("heading", { name: /Private & sign-in links/i }),
      ).toBeInTheDocument();
      await user.click(within(dialog).getByRole("radio", { name: "Chrome" }));
      const finishBtn = within(dialog).getByRole("button", { name: "Use Chrome & finish" });
      await user.click(finishBtn);

      await waitFor(() => {
        expect(calls.find((c) => c.action === "urlAuth")?.data).toEqual({
          browser: "chrome",
          profile: "",
        });
        expect(screen.queryByRole("dialog", { name: "Welcome to Tala" })).not.toBeInTheDocument();
      });
      expect(preferences.get("walkthrough")).toBe("completed");
    });

    it("includes Media Tools step when ffmpeg or yt-dlp is missing and rechecks inline", async () => {
      const user = userEvent.setup();
      let toolsReady = false;
      await renderApp({
        mutateSnapshot: (snap) => {
          snap.hasSavedSettings = false;
          snap.sessions = [];
          snap.jobs = [];
          snap.dependencies = {
            tools: {
              ffmpeg: { available: false },
              ffprobe: { available: false },
              "yt-dlp": { available: false },
            },
            file: { ready: false, missing: ["ffmpeg", "ffprobe"], installCommand: "brew install ffmpeg" },
            url: { ready: false, missing: ["ffmpeg", "ffprobe", "yt-dlp"], installCommand: "brew install ffmpeg yt-dlp" },
          };
        },
        onRpc: (action) => {
          if (action === "dependencies") {
            toolsReady = true;
            return Promise.resolve({
              tools: {
                ffmpeg: { available: true, path: "/opt/homebrew/bin/ffmpeg" },
                ffprobe: { available: true, path: "/opt/homebrew/bin/ffprobe" },
                "yt-dlp": { available: true, path: "/opt/homebrew/bin/yt-dlp" },
              },
              file: { ready: true },
              url: { ready: true },
            });
          }
          return undefined;
        },
      });

      const dialog = await screen.findByRole("dialog", { name: "Welcome to Tala" });
      const tourNav = within(dialog).getByRole("navigation", { name: "Quick tour" });
      // Jump to page 4 -> Set up Tala -> Media Tools
      await user.click(within(tourNav).getByRole("button", { name: /Tour page 4/i }));
      await user.click(await within(dialog).findByRole("button", { name: /Set up Tala/i }));
      const stepper = await within(dialog).findByRole("navigation", { name: "Setup steps" });
      await user.click(within(stepper).getByRole("button", { name: /Media Tools/i }));

      expect(await within(dialog).findByText("brew install ffmpeg yt-dlp")).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Check again" }));

      await waitFor(() => {
        expect(toolsReady).toBe(true);
        expect(within(dialog).getByText(/File & link imports are ready/i)).toBeInTheDocument();
      });
    });

    it("ends the tour with Get started when all setup items are already configured", async () => {
      const user = userEvent.setup();
      await renderApp({
        mutateSnapshot: (snap) => {
          snap.hasSavedSettings = false;
          snap.sessions = [];
          snap.jobs = [];
          snap.settings.urlAuth = { browser: "chrome" };
        },
      });

      const dialog = await screen.findByRole("dialog", { name: "Welcome to Tala" });
      const tourNav = within(dialog).getByRole("navigation", { name: "Quick tour" });
      expect(within(dialog).getByText("1 of 4")).toBeInTheDocument();

      await user.click(within(tourNav).getByRole("button", { name: /Tour page 4/i }));
      const startBtn = await within(dialog).findByRole("button", { name: "Get started" });
      await user.click(startBtn);
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Welcome to Tala" })).not.toBeInTheDocument();
      });
    });
  });
});
