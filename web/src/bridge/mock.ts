import type {
  BridgeEvent,
  CalendarEvent,
  Session,
  Snapshot,
} from "./types";

/**
 * Rich local mock bridge for browser development (`pnpm dev`) and Vitest fallback.
 * Never executed inside WKWebView when `window.webkit.messageHandlers.tala` is present.
 */
export function createMockHandler(
  emit: (event: BridgeEvent) => void,
): (action: string, data: unknown) => Promise<unknown> {
  const now = Date.now();
  const iso = (offsetMs: number) => new Date(now + offsetMs).toISOString();

  const sessions: Session[] = [
    {
      id: "a1b2c3d4e5f6012345678901",
      title: "Product design critique",
      created: iso(-1000 * 60 * 45),
      duration: 1543,
      type: "meeting",
      source: "Microphone + System Audio",
      status: "completed",
      folder: "Product",
      preferredView: "notes",
      attendees: ["Maya Reyes", "Paolo Cruz"],
      preview: "Reviewing the new minimal meeting canvas and floating dock motion.",
      corrections: {},
      meeting: {
        revision: 3,
        notes: "## Design goals\n- Keep the canvas calm and paper-like\n- [ ] Test floating waveform pill during live Zoom calls\n\n## Open questions\n- Default theme should feel warm without losing contrast",
        summary:
          "## Design goals\n- Keep the canvas calm and paper-like with **Linen** as the default theme.\n  - Preserve all 6 existing themes in Settings.\n- [ ] Test floating waveform pill during live Zoom calls before beta cut.\n\n## Decisions\n- Ship `⌘K` command palette and optional macOS Calendar strip in v2.0.",
        summaryModel: "gemini-3.8-flash",
        summaryUpdated: iso(-1000 * 60 * 20),
        templateId: "topic-refined",
        evidence: [
          {
            text: "Keep Linen as the default warm theme",
            quote: "Linen feels way calmer as the default, let's still keep Slate and the other five in Settings.",
            segmentId: "seg-1",
            start: 42,
          },
          {
            text: "Test floating waveform pill before beta",
            quote: "Let's test the floating waveform dock on a real Zoom call by Thursday.",
            segmentId: "seg-2",
            start: 118,
          },
        ],
        history: [
          {
            summary: "## Draft 1\n- Initial design notes from product critique.",
            model: "gemini-3.8-flash",
            updated: iso(-1000 * 60 * 30),
            templateId: "topic-refined",
          },
        ],
      },
      segments: [
        {
          id: "seg-1",
          sessionId: "a1b2c3d4e5f6012345678901",
          text: "Linen feels way calmer as the default, let's still keep Slate and the other five in Settings.",
          start: 42,
          end: 51,
          source: "Microphone",
          final: true,
        },
        {
          id: "seg-2",
          sessionId: "a1b2c3d4e5f6012345678901",
          text: "Agreed. Let's test the floating waveform dock on a real Zoom call by Thursday.",
          start: 118,
          end: 129,
          source: "System Audio",
          final: true,
        },
      ],
    },
    {
      id: "b1b2c3d4e5f6012345678902",
      title: "Fieldwork interview · Taglish",
      created: iso(-1000 * 60 * 60 * 26),
      duration: 1089,
      type: "live",
      source: "Microphone",
      status: "completed",
      folder: "Research",
      preferredView: "transcript",
      preview: "Okay, malinaw na ang next steps. Balikan natin ang feedback bukas.",
      corrections: {},
      segments: [
        {
          id: "seg-3",
          sessionId: "b1b2c3d4e5f6012345678902",
          text: "Okay, malinaw na ang next steps. Balikan natin ang feedback bukas, then we can decide.",
          start: 12,
          end: 24,
          source: "Microphone",
          final: true,
        },
      ],
    },
    {
      id: "c1b2c3d4e5f6012345678903",
      title: "Research methods lecture",
      created: iso(-1000 * 60 * 60 * 72),
      duration: 2530,
      type: "import",
      source: "lecture-04.mp4",
      status: "completed",
      folder: "Classes",
      preferredView: "transcript",
      preview: "Mixed methods triangulation combines qualitative interviews with quantitative baselines.",
      corrections: {},
      segments: [],
    },
  ];

  const calendarEvents: CalendarEvent[] = [
    {
      id: "cal-1",
      title: "Weekly Engineering Sync",
      start: iso(1000 * 60 * 15),
      end: iso(1000 * 60 * 45),
      attendees: ["Aldrin", "Aya", "Kenji"],
      calendarColor: "#2D6A4F",
    },
    {
      id: "cal-2",
      title: "User Interview · Beta Cohort",
      start: iso(1000 * 60 * 90),
      end: iso(1000 * 60 * 120),
      attendees: ["Sofia"],
      calendarColor: "#244DD5",
    },
  ];

  let liveActive = false;
  let liveSessionId = "";
  let levelTimer: ReturnType<typeof setInterval> | null = null;

  const snapshot: Snapshot = {
    live: { active: false, state: "idle", mode: 0, sessionId: "" },
    model: {
      id: "large-v3-turbo-q5",
      managed: true,
      path: "/Users/demo/Library/Application Support/Tala/models/ggml-large-v3-turbo-q5_0.bin",
      state: "ready",
      detail: "Verified",
    },
    modelCatalog: [
      {
        id: "large-v3-turbo-q5",
        name: "Whisper Large v3 Turbo Q5",
        use: "Everyday & live",
        description: "Balances speed and memory for recording and everyday imports.",
        bytes: 574041195,
      },
      {
        id: "large-v3-turbo",
        name: "Whisper Large v3 Turbo",
        use: "Full Turbo",
        description: "Original Turbo weights with higher precision.",
        bytes: 1624555275,
      },
      {
        id: "large-v3",
        name: "Whisper Large v3",
        use: "Higher accuracy",
        description: "Best for noisy audio or challenging Taglish.",
        bytes: 3095033483,
      },
      {
        id: "small-q5",
        name: "Whisper Small Q5",
        use: "Low memory",
        description: "Compact model for limited memory.",
        bytes: 190085487,
      },
    ],
    modelInventory: {
      busy: false,
      download: null,
      states: {
        "large-v3-turbo-q5": {
          id: "large-v3-turbo-q5",
          managed: true,
          path: "/mock/turbo-q5.bin",
          state: "ready",
          detail: "Ready",
        },
      },
    },
    jobs: [],
    sessions,
    defaultModelId: "large-v3-turbo-q5",
    settings: {
      defaultModel: "large-v3-turbo-q5",
      askModel: false,
      modelPath: "",
      modelDir: "",
      language: "taglish",
      prompt: "",
      menuBarIcon: true,
      meetingProvider: "gemini",
      meetingModel: "gemini-3.8-flash",
    },
    dependencies: {
      tools: {
        ffmpeg: { available: true, path: "/bundled/ffmpeg" },
        ffprobe: { available: true, path: "/bundled/ffprobe" },
        "yt-dlp": { available: true, path: "/bundled/yt-dlp" },
      },
      file: { ready: true },
      url: { ready: true },
    },
    output: "~/Documents/Tala",
    tensorAcceleration: "Metal GPU",
    hasSavedSettings: true,
    meetingSummary: {
      available: true,
      ready: true,
      busy: false,
      provider: "gemini",
      providerName: "Google Gemini",
      modelId: "gemini-3.8-flash",
    },
    meetingProviders: {
      provider: "gemini",
      model: "gemini-3.8-flash",
      providers: [
        { id: "chatgpt", name: "ChatGPT plan", defaultModel: "", hasKey: false },
        { id: "gemini", name: "Google Gemini", defaultModel: "gemini-3.8-flash", hasKey: true },
        { id: "openai", name: "OpenAI", defaultModel: "gpt-5.4-mini", hasKey: false },
        { id: "anthropic", name: "Anthropic Claude", defaultModel: "claude-haiku-5-5", hasKey: false },
      ],
      chatGPTAccounts: [],
    },
    meetingPromptDefaults: {
      documentStyle: "topic-document-v2",
      summary: "Summarize key topics, decisions, and action items.",
      enhancement: "Preserve user outline and enrich with transcript details.",
    },
    meetingTemplates: [
      { id: "topic-refined", name: "Auto · Topic notes", description: "Concise topics", style: "topic-document-v2", prompt: "" },
      { id: "one-on-one", name: "1:1 Check-in", description: "Updates & feedback", style: "topic-document-v2", prompt: "" },
      { id: "standup", name: "Standup / Sync", description: "Progress & blockers", style: "topic-document-v2", prompt: "" },
      { id: "interview", name: "Research Interview", description: "Insights & quotes", style: "topic-document-v2", prompt: "" },
      { id: "lecture", name: "Lecture / Study Guide", description: "Concepts & review", style: "topic-document-v2", prompt: "" },
    ],
    askRecipes: [
      { id: "follow-up-email", label: "Follow-up email", description: "Draft a concise follow-up email." },
      { id: "action-table", label: "Action table", description: "List action items with owners." },
      { id: "slack-recap", label: "Slack recap", description: "Short team recap for Slack." },
      { id: "key-decisions", label: "Key decisions", description: "Confirmed decisions and context." },
    ],
    cleanupModel: {
      id: "qwen3.5-4b",
      name: "Qwen3.5 4B Q4",
      use: "Text review & meeting notes",
      description: "Offline local model for meeting notes and wording suggestions.",
      bytes: 2783446368,
    },
  };

  return async (action: string, data: unknown): Promise<unknown> => {
    switch (action) {
      case "snapshot":
        return structuredClone(snapshot);
      case "get": {
        const id = String(data || "");
        return structuredClone(sessions.find((s) => s.id === id) || null);
      }
      case "createMeetingNote": {
        const d = (data || {}) as { title?: string; folder?: string; attendees?: string[] };
        const created: Session = {
          id: Math.random().toString(16).slice(2).padEnd(24, "0").slice(0, 24),
          title: d.title?.trim() || "Untitled note",
          created: new Date().toISOString(),
          duration: 0,
          type: "meeting",
          source: "",
          status: "draft",
          folder: d.folder || "",
          attendees: d.attendees || [],
          preferredView: "notes",
          preview: "",
          corrections: {},
          meeting: { revision: 1, notes: "", summary: "" },
          segments: [],
        };
        sessions.unshift(created);
        emit({ type: "sessions" });
        return structuredClone(created);
      }
      case "startInSession": {
        const d = (data || {}) as { id: string };
        liveActive = true;
        liveSessionId = d.id;
        snapshot.live = {
          active: true,
          paused: false,
          state: "recording",
          mode: snapshot.live.mode,
          sessionId: d.id,
          started: new Date().toISOString(),
        };
        emit({ type: "live", data: { ...snapshot.live } });
        if (levelTimer) clearInterval(levelTimer);
        levelTimer = setInterval(() => {
          emit({ type: "audioLevel", data: { source: "mic", level: 0.15 + Math.random() * 0.7 } });
          emit({ type: "audioLevel", data: { source: "system", level: 0.08 + Math.random() * 0.45 } });
        }, 120);
        return null;
      }
      case "pause":
        snapshot.live = { ...snapshot.live, paused: true };
        emit({ type: "live", data: { ...snapshot.live } });
        return null;
      case "resume":
        snapshot.live = { ...snapshot.live, paused: false };
        emit({ type: "live", data: { ...snapshot.live } });
        return null;
      case "stop":
        liveActive = false;
        if (levelTimer) {
          clearInterval(levelTimer);
          levelTimer = null;
        }
        snapshot.live = { active: false, state: "idle", mode: snapshot.live.mode, sessionId: liveSessionId };
        emit({ type: "live", data: { ...snapshot.live } });
        return null;
      case "saveMeetingNotes": {
        const d = data as { id: string; notes: string };
        const s = sessions.find((item) => item.id === d.id);
        if (s) {
          s.meeting = s.meeting || { revision: 0, notes: "", summary: "" };
          s.meeting.notes = d.notes;
          s.meeting.revision += 1;
          if (s.meeting.summary) s.meeting.summaryStale = true;
          return structuredClone(s.meeting);
        }
        return null;
      }
      case "saveEnhancedNotes": {
        const d = data as { id: string; text: string };
        const s = sessions.find((item) => item.id === d.id);
        if (s && s.meeting) {
          s.meeting.summary = d.text;
          s.meeting.revision += 1;
          return structuredClone(s.meeting);
        }
        return null;
      }
      case "rename": {
        const d = data as { id: string; title: string };
        const s = sessions.find((item) => item.id === d.id);
        if (s) s.title = d.title.trim();
        emit({ type: "sessions" });
        return null;
      }
      case "updateSessionMeta": {
        const d = data as { id: string; folder?: string; preferredView?: Session["preferredView"]; attendees?: string[] };
        const s = sessions.find((item) => item.id === d.id);
        if (s) {
          if (d.folder !== undefined) s.folder = d.folder;
          if (d.preferredView !== undefined) s.preferredView = d.preferredView;
          if (d.attendees !== undefined) s.attendees = d.attendees;
          emit({ type: "sessions" });
          return structuredClone(s);
        }
        return null;
      }
      case "delete": {
        const id = String(data || "");
        const idx = sessions.findIndex((s) => s.id === id);
        if (idx >= 0) sessions.splice(idx, 1);
        emit({ type: "sessions" });
        return null;
      }
      case "searchRich": {
        const q = String(data || "").trim().toLowerCase();
        if (!q) return [];
        return sessions
          .filter(
            (s) =>
              s.title.toLowerCase().includes(q) ||
              s.preview.toLowerCase().includes(q) ||
              (s.meeting?.notes || "").toLowerCase().includes(q),
          )
          .map((s) => ({ sessionId: s.id, title: s.title, snippet: s.preview || s.title }));
      }
      case "listMicrophones":
        return [{ name: "MacBook Pro Microphone", default: true }, { name: "AirPods Pro" }];
      case "calendarStatus":
        return { status: "authorized" };
      case "calendarRequestAccess":
        return { status: "authorized", events: calendarEvents };
      case "calendarUpcoming":
        return calendarEvents;
      case "setGlobalHotkeys":
      case "top":
      case "mode":
      case "windowDrag":
      case "windowZoom":
        if (action === "mode") snapshot.live.mode = Number(data) || 0;
        return null;
      case "copy":
      case "copyRich":
        emit({ type: "toast", data: "Copied to clipboard" });
        return null;
      case "dependencies":
        return snapshot.dependencies;
      default:
        if (liveActive) return null;
        return null;
    }
  };
}
