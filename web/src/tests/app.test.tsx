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
      language: "taglish",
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
        },
      });

      const alerts = await screen.findAllByText(/Model needed/i);
      expect(alerts).toHaveLength(1);

      const setupBtn = screen.getByRole("button", { name: /Model needed.*Set up/i });
      await user.click(setupBtn);
      expect(await screen.findByRole("dialog", { name: "Settings" })).toBeInTheDocument();
      expect(await screen.findByText("Whisper Models")).toBeInTheDocument();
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

    it("displays inline editable title, folder pill, attendees, and Notes/Split/Transcript toggle", async () => {
      await openDesignCritique();

      const titleInput = screen.getByRole("textbox", { name: "Session title" });
      expect(titleInput).toHaveValue("Product design critique");
      expect(screen.getByRole("button", { name: "Product" })).toBeInTheDocument();
      expect(screen.getByText("Maya")).toBeInTheDocument();
      expect(screen.getByText("Paolo")).toBeInTheDocument();

      const viewToggle = screen.getByRole("tablist", { name: "Workspace view" });
      expect(within(viewToggle).getByRole("tab", { name: "Notes" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(within(viewToggle).getByRole("tab", { name: "Split" })).toBeInTheDocument();
      expect(
        within(viewToggle).getByRole("tab", { name: "Transcript" }),
      ).toBeInTheDocument();
    });

    it("switches Notes -> Split and highlights target segment when clicking a citation chip", async () => {
      const { user } = await openDesignCritique();

      const notebookToggle = screen.getByRole("tablist", { name: "Notebook view" });
      await user.click(within(notebookToggle).getByRole("tab", { name: "Enhanced" }));

      expect(await screen.findByText("Sources · 2")).toBeInTheDocument();
      const citationChip = screen.getByRole("button", {
        name: /Keep Linen as the default warm theme/i,
      });
      await user.click(citationChip);

      await waitFor(() => {
        const viewToggle = screen.getByRole("tablist", { name: "Workspace view" });
        expect(within(viewToggle).getByRole("tab", { name: "Split" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });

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
      await user.click(calendarSwitch);
      expect(calendarSwitch).toHaveAttribute("aria-checked", "false");
      expect(preferences.get("calendarEnabled")).toBe("false");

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
  });
});
