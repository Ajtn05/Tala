"use strict";
const preferences = window.talaPreferences || {};
const storage = {
  getItem: (key) => preferences[key] ?? null,
  setItem: (key, value) => {
    preferences[key] = String(value);
    window.webkit?.messageHandlers?.tala?.postMessage({
      id: -1,
      action: "preference",
      data: { key, value: String(value) },
    });
  },
  removeItem: (key) => {
    delete preferences[key];
    window.webkit?.messageHandlers?.tala?.postMessage({
      id: -1,
      action: "preference",
      data: { key, value: "" },
    });
  },
};

const $ = (s) => document.querySelector(s),
  content = $("#content");
function icon(name) {
  const paths = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    record:
      '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
    import: '<path d="M12 15V3m-4 4 4-4 4 4M4 14v6h16v-6"/>',
    queue: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    settings:
      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sort: '<path d="M4 7h16M7 12h10M10 17h4"/>',
    chevronUp: '<path d="m6 15 6-6 6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    minus: '<path d="M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/>',
    pin: '<path d="m9 3 6 0-1 6 4 4v2H6v-2l4-4-1-6ZM12 15v6"/>',
    file: '<path d="M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 12h8M8 16h6"/>',
    edit: '<path d="m14 5 5 5M4 20l5-1L21 7l-5-5L4 14v6Z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    back: '<path d="m11 6-6 6 6 6M5 12h14"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-3 0h6"/>',
    pause: '<path d="M9 5v14m6-14v14" stroke-width="3"/>',
    play: '<path d="m8 5 11 7-11 7Z"/>',
    split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
    folder: '<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    sparkle: '<path d="M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/>',
  };
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.file}</svg>`;
}
document.querySelectorAll("[data-icon]").forEach((node) => {
  node.innerHTML = icon(node.dataset.icon);
});
const state = {
  sessions: [],
  jobs: [],
  live: { active: false, mode: 0 },
  model: { state: "checking" },
  modelCatalog: [],
  defaultModelId: "",
  modelInventory: {},
  settings: { language: "taglish" },
  dependencies: {},
  meetingSummary: {},
  meetingProviders: {},
  meetingTemplates: [],
  askRecipes: [],
  audioDevices: [],
  audioLevels: { mic: 0, system: 0 },
  meetingAsk: {},
};
let view = "new",
  homeFilter = "all",
  selected = null,
  sessionReturnView = "history",
  seq = 0,
  pending = new Map(),
  files = [],
  urlMeta = null,
  urlTitle = null,
  urlDraft = "",
  urlVersion = 0,
  urlRange = { start: "", end: "" },
  authDraft = null,
  authOpen = false,
  authRecovery = null,
  savingAuth = false,
  enqueuingFiles = false,
  enqueuingURL = false,
  retainMedia = false,
  startingCapture = "",
  modelChoices = { recording: "", files: "", url: "" },
  savingModelPreference = false,
  savingLiveReview = false,
  savingMeetingProvider = false,
  savingMeetingPrompts = false,
  meetingPromptDraft = null,
  changingChatGPTAccount = "",
  mode = storage.getItem("displayMode") || "clean",
  font = Number(storage.getItem("fontSize")) || 17,
  autoScroll = true,
  pinned = false,
  historyQuery = "",
  historyType = "all",
  historyFolder = "",
  historySort = storage.getItem("historySort") || "newest",
  historyGroup = storage.getItem("historyGroup") || "none",
  historyGeneration = 0,
  queueExpanded = false,
  clearingQueue = false,
  sessionGeneration = 0,
  transcriptSearchMatches = [],
  transcriptSearchIndex = -1;
const meetingDrafts = new Map();
const savingMeetingNotes = new Map();
const generatingMeetingSummaries = new Set();
const meetingSummaryNotices = new Map();
const enhancedMeetingDrafts = new Map();
const savingEnhancedNotes = new Map();
const editingEnhancedNotes = new Set();
const previewingMeetingNotes = new Set();
const notebookTabs = new Map();
const sessionViewOverrides = new Map();
const meetingNotesAutosaveTimers = new Map();
const enhancedNotesAutosaveTimers = new Map();
const meetingSaveErrors = new Map();
const enhancedSaveErrors = new Map();
const enhancedNotesReady = new Set();
try {
  const drafts = JSON.parse(storage.getItem("meetingDrafts") || "{}");
  for (const [id, notes] of Object.entries(drafts)) {
    if (typeof notes === "string") meetingDrafts.set(id, notes);
  }
} catch {}
try {
  const drafts = JSON.parse(storage.getItem("enhancedMeetingDrafts") || "{}");
  for (const [id, notes] of Object.entries(drafts)) {
    if (typeof notes === "string") enhancedMeetingDrafts.set(id, notes);
  }
} catch {}
function persistEnhancedMeetingDrafts() {
  storage.setItem("enhancedMeetingDrafts", JSON.stringify(Object.fromEntries(enhancedMeetingDrafts)));
}
function persistMeetingDrafts() {
  storage.setItem("meetingDrafts", JSON.stringify(Object.fromEntries(meetingDrafts)));
}
const colorSchemes = [
  ["slate", "Slate", "#244dd5", "#e7ecfc", "#1e202c"],
  ["graphite", "Graphite", "#596478", "#c9cdd5", "#2c3038"],
  ["evergreen", "Evergreen", "#23745a", "#bce0cc", "#233c33"],
  ["iris", "Iris", "#7956c5", "#d9c6f4", "#39304c"],
  ["tangerine", "Tangerine", "#b34f22", "#f4d3b5", "#4b3227"],
  ["lagoon", "Lagoon", "#08778d", "#b8e2e8", "#203e46"],
];
const systemAppearance = window.matchMedia?.("(prefers-color-scheme: dark)");
function applyAppearance() {
  const scheme = storage.getItem("colorScheme");
  const appearance = storage.getItem("appearance");
  document.documentElement.dataset.scheme = colorSchemes.some(([id]) => id === scheme) ? scheme : "slate";
  document.documentElement.dataset.appearance = appearance === "light" || appearance === "dark"
    ? appearance : systemAppearance?.matches ? "dark" : "light";
}
systemAppearance?.addEventListener("change", applyAppearance);
applyAppearance();
const terminal = new Set(["completed", "failed", "cancelled"]);
const jobStates = {
  waiting: "Waiting",
  downloading: "Downloading audio",
  preparing: "Preparing audio",
  transcribing: "Transcribing",
  paused: "Paused for live recording",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const date = (s) =>
  new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const clock = (n, full = false) => {
  n = Math.max(0, Math.floor(n || 0));
  const h = Math.floor(n / 3600),
    m = Math.floor(n / 60) % 60,
    s = n % 60;
  return (
    (h || full ? String(h).padStart(2, "0") + ":" : "") +
    String(m).padStart(2, "0") +
    ":" +
    String(s).padStart(2, "0")
  );
};
const duration = (n) => (n > 0 ? clock(n) : "Duration unavailable");
const label = (s) =>
  ({
    live: "Live recording",
    meeting: "Meeting",
    file: "Media file",
    url: "Media URL",
    legacy: "Legacy transcript",
  })[s] || s;
function rpc(action, data) {
  return new Promise((resolve, reject) => {
    if (!window.webkit?.messageHandlers?.tala) {
      reject(Error("Open this interface in the Tala application."));
      return;
    }
    const id = ++seq;
    pending.set(id, { resolve, reject });
    window.webkit.messageHandlers.tala.postMessage({
      id,
      action,
      data: data ?? null,
    });
  });
}
function error(e, openSignIn) {
  const signIn = $("#error-sign-in");
  signIn.hidden = !openSignIn;
  signIn.onclick = openSignIn || null;
  $("#error span").textContent = e.message || String(e);
  $("#error").hidden = false;
}
function toast(s) {
  $("#toast").textContent = s;
  $("#toast").style.display = "block";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("#toast").style.display = "none"), 2500);
}
async function action(name, data) {
  try {
    return await rpc(name, data);
  } catch (e) {
    error(e);
    return undefined;
  }
}
window.receive = function (event) {
  const d = event.data;
  if (event.type === "reply") {
    if (d.id === 0) {
      applySnapshot(d.result);
      return;
    }
    const p = pending.get(d.id);
    if (p) {
      pending.delete(d.id);
      d.error ? p.reject(Object.assign(Error(d.error), { code: d.errorCode })) : p.resolve(d.result);
    }
    return;
  }
  if (event.type === "model") {
    state.model = d;
    refreshModelPickers();
    return;
  }
  if (event.type === "modelInventory") {
    const before = state.modelInventory;
    state.modelInventory = d;
    updateLiveReviewControls();
    syncMeetingWorkspace();
    if (d.download?.id && d.download.id === before.download?.id) {
      updateModelTransfer();
    } else {
      renderModelLibrary();
      refreshModelPickers();
    }
    return;
  }
  if (event.type === "chooseRecordingModel") {
    navigate("new", "recording");
    ($("#recording-model") || $("#open-model") || $("#audio-source")).focus();
    return;
  }
  if (event.type === "tensorAcceleration") {
    state.tensorAcceleration = d;
    const indicator = $("#tensor-acceleration");
    if (indicator) indicator.textContent = d;
    return;
  }
  if (event.type === "settings") {
    const modelChanged = d.askModel !== state.settings.askModel || d.defaultModel !== state.settings.defaultModel;
    state.settings = d;
    if (modelChanged) {
      modelChoices = { recording: "", files: "", url: "" };
      renderModelLibrary();
      refreshModelPickers();
    }
    syncCustomTemplateList();
    return;
  }
  if (event.type === "live") {
    const wasActive = state.live.active;
    state.live = d;
    if (!d.active || d.paused || !wasActive) state.audioLevels = { mic: 0, system: 0 };
    syncNavigation();
    if (d.active && !wasActive && selected?.id !== d.sessionId) {
      openSession(d.sessionId);
    } else if (view === "new") renderHomeRecording();
    if (view === "session") updateRecordingBanner();
    updateLiveReviewControls();
    return;
  }
  if (event.type === "audioLevel") {
    const source = { Microphone: "mic", "System Audio": "system" }[d.source] || d.source;
    if (!Object.hasOwn(state.audioLevels, source)) return;
    state.audioLevels[source] = d.level;
    const meter = $(`#level-${source}`);
    if (meter) meter.style.width = audioLevelWidth(d.level);
    return;
  }
  if (event.type === "meetingAsk") {
    state.meetingAsk[d.sessionId] = d;
    syncAskPanel();
    return;
  }
  if (event.type === "openSession") {
    openSession(d, "new");
    return;
  }
  if (event.type === "jobs") {
    const previous = state.jobs;
    state.jobs = d || [];
    syncNavigation();
    const recoveryJob = (queueExpanded || (view === "new" && enqueuingURL)) && state.jobs.find((job) =>
      (queueExpanded || urlMeta?.url === job.source) && jobNeedsURLSignIn(job) &&
      previous.some((earlier) => earlier.id === job.id && !terminal.has(earlier.state)),
    );
    if (recoveryJob) openURLSignIn(recoveryJob.source, recoveryJob.error, recoveryJob.id);
    syncMeetingWorkspace();
    return;
  }
  if (event.type === "segment") {
    if (selected?.id === d.sessionId) {
      if (!selected.segments.some((s) => s.id === d.id)) {
        selected.segments.push(d);
        selected.segments.sort((a, b) => a.start - b.start);
        insertSegment(d);
        if (
          autoScroll &&
          !document.querySelector(".segment textarea") &&
          document.activeElement !== $("#meeting-notes") &&
          document.activeElement !== $("#enhanced-meeting-notes") &&
          transcriptIsVisible() &&
          !transcriptSearchQuery() &&
          !String(window.getSelection?.() || "")
        ) {
          const scroll = sessionViewMode(selected) === "transcript" ? content : $("#transcript-scroll");
          if (scroll) scroll.scrollTop = scroll.scrollHeight;
        }
      }
    }
    return;
  }
  if (event.type === "correction") {
    if (selected?.id === d.ID) {
      delete selected.suggestions[d.Segment];
      if (d.Text === null) delete selected.corrections[d.Segment];
      else selected.corrections[d.Segment] = d.Text;
      replaceSegment(d.Segment);
    }
    return;
  }
  if (event.type === "reviewSuggestion") {
    if (selected?.id === d.sessionId) {
      if (d.text === null || d.accepted) delete selected.suggestions[d.segmentId];
      else selected.suggestions[d.segmentId] = d.text;
      if (d.accepted) selected.corrections[d.segmentId] = d.text;
      if (!$(`.segment[data-id="${d.segmentId}"] textarea`)) replaceSegment(d.segmentId);
      syncReviewBatchBar();
    }
    return;
  }
  if (event.type === "meetingSummary") {
    const previous = state.meetingSummary, next = latestMeetingSummary(d);
    if (next === previous) return;
    const previewUpdate = next.busy && previous.busy && next.sessionId === previous.sessionId && next.preview !== previous.preview;
    state.meetingSummary = next;
    syncMeetingWorkspace();
    if (!previewUpdate) {
      updateMeetingProviderControls();
      if (view === "new") renderHomeRecording();
    }
    return;
  }
  if (event.type === "meetingProviders") {
    state.meetingProviders = d || {};
    if (view === "settings" && $("#meeting-chatgpt-account")) {
      renderChatGPTAccounts($("#meeting-chatgpt-account").value, $("#meeting-chatgpt-model").value);
      updateMeetingProviderControls();
    }
    return;
  }
  if (event.type === "meeting") {
    if (selected?.id === d.sessionId) {
      applyMeeting(d.sessionId, d.meeting);
      syncMeetingWorkspace();
    }
    return;
  }
  if (event.type === "sessions") {
    refreshSessions();
    return;
  }
  if (event.type === "files") {
    setFiles(d);
    return;
  }
  if (event.type === "cookiesFile") {
    if (d[0]) {
      const current = authDraft || state.settings.urlAuth || {};
      authDraft = { browser: usesCookieFile(current.browser) ? current.browser : "other", profile: "", cookiesFile: d[0] };
      if ($("#cookie-file")) {
        $("#cookie-browser").value = authDraft.browser;
        $("#cookie-file").value = d[0];
        $("#cookie-profile").value = "";
        syncCookieFields(authDraft);
      }
    }
    return;
  }
  if (event.type === "modelFile") {
    if ($("#model-path")) $("#model-path").value = d[0] || "";
    return;
  }
  if (event.type === "error") {
    error(d);
    return;
  }
  if (event.type === "toast") {
    toast(d);
    return;
  }
  if (event.type === "activity") {
    $("#activity").textContent = d;
    return;
  }
  if (event.type === "resync") {
    rpc("snapshot")
      .then(applySnapshot)
      .then(() => {
        if (selected) openSession(selected.id);
      })
      .catch(error);
  }
};
function latestMeetingSummary(summary) {
  return summary && (summary.revision || 0) >= (state.meetingSummary.revision || 0) ? summary : state.meetingSummary;
}
function applySnapshot(s) {
  if (!s) return;
  if (view === "settings") captureSettingsDrafts();
  Object.assign(state, s, { meetingSummary: latestMeetingSummary(s.meetingSummary) });
  state.sessions ??= [];
  state.jobs ??= [];
  state.meetingTemplates ??= [];
  state.askRecipes ??= [];
  syncNavigation();
  if (!selected && view === "new") {
    const last = storage.getItem("selectedSession");
    if (last && state.sessions.some((s) => s.id === last)) {
      openSession(last, "new");
      return;
    }
  }
  render();
}
async function refreshSessions() {
  try {
    const s = await rpc("snapshot");
    state.sessions = s.sessions || [];
    state.meetingSummary = latestMeetingSummary(s.meetingSummary);
    syncNavigation();
    if (view === "new") renderHomeSessions();
    if (view === "session") {
      const meta = state.sessions.find((s) => s.id === selected?.id);
      if (meta) {
        selected.duration = meta.duration;
        selected.status = meta.status;
        selected.folder = meta.folder;
        selected.preferredView = meta.preferredView;
        if (meta.mediaPath !== selected.mediaPath) {
          selected.mediaPath = meta.mediaPath;
          syncSessionMedia();
        }
        if (meta.title && meta.title !== selected.title) {
          selected.title = meta.title;
          if (!$("#session-title input")) $("#session-title").textContent = meta.title;
        }
        syncSessionFolder();
        applyMeeting(meta.id, meta.meeting);
      }
      updateRecordingBanner();
    }
  } catch (e) {
    error(e);
  }
}
function syncNavigation() {
  document.querySelectorAll("[data-nav]").forEach((b) => {
    const active = b.dataset.nav === view;
    b.classList.toggle("active", active);
    b.setAttribute("aria-current", active ? "page" : "false");
    b.setAttribute("aria-pressed", String(active));
  });
  const settingsBtn = $("#nav-settings");
  if (settingsBtn) {
    const active = view === "settings";
    settingsBtn.classList.toggle("active", active);
    settingsBtn.setAttribute("aria-current", active ? "page" : "false");
    settingsBtn.setAttribute("aria-pressed", String(active));
  }
  syncActiveRecording();
  renderQueueDock();
}
function syncActiveRecording() {
  const indicator = $("#active-recording");
  indicator.hidden = !state.live.active;
  if (indicator.hidden) return;
  const status = $(".active-recording-label"), link = $(".recording-link");
  if (status) status.textContent = state.live.paused ? "Paused" : "Recording";
  if (link) link.textContent = " · Open";
}
function navigate(next, section) {
  if (view === "session" && next !== "session") storage.removeItem("selectedSession");
  if (view === "settings") captureSettingsDrafts();
  sessionGeneration++;
  const openingQueue = next === "queue";
  if (openingQueue) queueExpanded = true;
  view = next === "import" || next === "live" || next === "history" || next === "queue" ? "new" : next;
  selected = null;
  if (view === "settings" && section) settingsSection = section;
  syncNavigation();
  render();
  content.scrollTop = 0;
  if (view === "settings" && section) focusSettingsSection();
  else if (view === "new" && (section === "import" || next === "import")) $("#media-url")?.focus();
  else content.focus({ preventScroll: true });
}
function render() {
  (
    ({
      new: renderNew,
      settings: renderSettings,
      session: renderSession,
    })[view] || renderNew
  )();
}
function page(html, extraClass = "") {
  closeCustomSelect(false);
  closeFooterMenus?.(false);
  if (view !== "settings" && authRecovery) {
    authRecovery = null;
    authOpen = false;
  }
  $("#session-tools").hidden = true;
  $("#session-tools").innerHTML = "";
  content.innerHTML = `<div class="page ${view === "new" ? "home-page" : view === "session" ? "session-page" : ""} ${extraClass}">${html}</div>`;
}
function rows(sessions, hitsById = new Map()) {
  return sessions.map((s) => {
    const hit = hitsById.get(s.id);
    const field = { title: "Title", folder: "Folder", tag: "Tags", notes: "Notes", summary: "Enhanced notes", transcript: "Transcript" }[hit?.matchField];
    const status = s.duration > 0 ? clock(s.duration) : { draft: "Draft", recording: "Recording", processing: "Processing", interrupted: "Interrupted" }[s.status] || "";
    const rowIcon = s.type === "meeting" ? "edit" : s.type === "live" ? "record" : s.type === "url" ? "link" : "file";
    const tags = Array.isArray(s.tags) ? s.tags.filter(Boolean).slice(0, 2) : [];
    return `<button class="session-row" data-open="${escape(s.id)}" title="${escape(s.title)}">
      <span class="row-icon">${icon(rowIcon)}</span>
      <span class="row-main">
        <span class="row-title"><strong>${escape(s.title)}</strong>${s.folder ? `<span class="folder-pill match-badge">${escape(s.folder)}</span>` : ""}${tags.map((tag) => `<span class="tag-pill">${escape(tag)}</span>`).join("")}</span>
        ${hit?.snippet ? `<span class="search-snippet">${field ? `<span class="match-badge">${field}</span>` : ""}${escape(hit.snippet)}</span>` : ""}
      </span>
      <span class="row-type">${escape(label(s.type))}</span>
      <span class="row-duration">${escape(status)}${s.status === "interrupted" && s.duration > 0 ? " · Interrupted" : ""}</span>
      <span class="date">${date(s.created)}</span></button>`;
  }).join("");
}
function bindRows() {
  content
    .querySelectorAll("[data-open]")
    .forEach((b) => (b.onclick = () => openSession(b.dataset.open)));
}
function sessionMatchesType(session, type) {
  return type === "all" || (type === "meetings" ? isMeetingSession(session) : !isMeetingSession(session));
}
function typeFilterButtons(attribute, value) {
  return [["all", "All"], ["meetings", "Meetings"], ["transcripts", "Transcripts"]].map(([id, label]) =>
    `<button type="button" class="filter-pill" ${attribute}="${id}" aria-pressed="${id === value}">${label}</button>`).join("");
}
function audioLevelWidth(level) {
  return Math.min(100, Math.round(Math.max(0, Number(level) || 0) * 400)) + "%";
}
function liveElapsed() {
  return Math.max(0, (Date.now() - new Date(state.live.started)) / 1000) || 0;
}
function microphoneOptions(value = "") {
  return '<option value="">Default microphone</option>' +
    (value && !state.audioDevices.some((device) => device.id === value) ? `<option value="${escape(value)}">${escape(value)}</option>` : "") +
    state.audioDevices.map(({ id, name }) => `<option value="${escape(id)}">${escape(name)}</option>`).join("");
}
let microphoneRequest;
async function loadMicrophones() {
  if (!microphoneRequest) {
    microphoneRequest = rpc("listMicrophones").then((devices) => {
      state.audioDevices = devices || [];
    }).finally(() => { microphoneRequest = null; });
  }
  await microphoneRequest;
}
function formatBytes(bytes) {
  let n = Math.max(0, Number(bytes) || 0), i = 0;
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${i ? n.toFixed(1) : Math.floor(n)} ${units[i]}`;
}
function modelStatus(id) {
  return state.modelInventory.statuses?.[id] || {};
}
function installedModels() {
  return state.modelCatalog.filter((m) => modelStatus(m.id).path);
}
function preferredModelId() {
  return state.modelCatalog.find((m) => m.id === state.settings.defaultModel)?.id || state.defaultModelId;
}
function selectedModel(kind) {
  const choice = modelChoices[kind];
  if (choice && modelStatus(choice).path) return choice;
  return !state.settings.askModel && state.model.path ? state.model.id || "" : "";
}
function canUseModel(kind) {
  return state.modelCatalog.length ? !!selectedModel(kind) : !!state.model.path;
}
function modelPicker(kind, disabled = false) {
  const installed = installedModels();
  if (!installed.length) return "";
  const selected = selectedModel(kind);
  return `<label class="model-picker"><span>Model</span><select id="${kind}-model" ${disabled ? "disabled" : ""}>
    <option value="" disabled ${selected ? "" : "selected"}>Choose a model</option>
    ${installed.map((m) => `<option value="${escape(m.id)}" ${m.id === selected ? "selected" : ""}>${escape(m.use)}${m.id === state.model.id ? " (default)" : ""}</option>`).join("")}
    </select></label>`;
}
function bindModelPicker(kind, button, ready) {
  const picker = $(`#${kind}-model`);
  if (!picker) return;
  picker.onchange = (event) => {
    modelChoices[kind] = event.target.value;
    if ($(button)) $(button).disabled = !ready() || !canUseModel(kind);
  };
}
function refreshModelPickers() {
  if (view !== "new") return;
  renderHomeRecording();
  renderFiles();
  renderURL();
}
function modelNotice() {
  if (state.model.path || installedModels().length) return "";
  const checking = state.model.state === "checking";
  const model = state.modelCatalog.find((m) => m.id === preferredModelId());
  const message = checking ? "Verifying transcription models…" : model
    ? `Download ${model.name} (${formatBytes(model.bytes)}) to record or import audio.`
    : "Download a model to record or import audio.";
  return `<div class="waiting-model">${escape(message)} <button class="text-button" id="open-model">Set up models</button></div>`;
}
// Recheck after users install tools outside the app; no restart is needed.

// Built-in dropdown options matching Tala's design tokens and color schemes.
let activeSelect = null,
  activeSelectIndex = -1,
  selectObserver = null,
  selectTypeahead = "",
  selectTypeaheadTimer = null,
  customSelectMenu = null;

function isCustomSelectTarget(node) {
  return !!node && String(node.tagName || "").toUpperCase() === "SELECT" && !node.multiple && !(Number(node.size) > 1);
}
function findCustomSelect(target) {
  if (!target) return null;
  if (isCustomSelectTarget(target)) return target;
  const control = target.closest?.(".inline-select-control, .group-by-control");
  if (control) {
    const select = control.querySelector?.("select");
    if (isCustomSelectTarget(select)) return select;
  }
  return null;
}
function customSelectOptions(select) {
  const raw = select.options ? [...select.options] : [...(select.querySelectorAll?.("option") || [])];
  return raw.map((opt, index) => {
    const rawValue = opt.getAttribute?.("value");
    const menuLabel = opt.dataset?.menuLabel || opt.getAttribute?.("data-menu-label");
    return {
      index,
      value: rawValue !== null && rawValue !== undefined ? rawValue : (opt.value || opt.textContent || ""),
      label: menuLabel || opt.textContent || "",
      disabled: !!opt.disabled,
      hidden: !!opt.hidden,
    };
  });
}
function ensureCustomSelectMenu() {
  if (customSelectMenu) return customSelectMenu;
  if (!document.body?.append) return null;
  customSelectMenu = document.createElement("div");
  customSelectMenu.id = "tala-select-menu";
  customSelectMenu.className = "tala-select-menu";
  customSelectMenu.setAttribute("role", "listbox");
  customSelectMenu.hidden = true;
  customSelectMenu.onmousedown = (event) => event.preventDefault();
  customSelectMenu.onclick = (event) => {
    const option = event.target?.closest?.(".tala-select-option");
    if (!option || option.disabled) return;
    commitCustomSelectOption(Number(option.dataset.optionIndex));
  };
  customSelectMenu.onmousemove = (event) => {
    const option = event.target?.closest?.(".tala-select-option");
    if (!option || option.disabled) return;
    const index = Number(option.dataset.optionIndex);
    if (index !== activeSelectIndex) setCustomSelectHighlight(index, false);
  };
  document.body.append(customSelectMenu);
  return customSelectMenu;
}
function enabledCustomSelectButtons() {
  return [...(customSelectMenu?.querySelectorAll?.(".tala-select-option") || [])].filter((button) => !button.disabled);
}
function setCustomSelectHighlight(index, scroll = true) {
  activeSelectIndex = index;
  if (!customSelectMenu) return;
  let activeButton = null;
  for (const button of customSelectMenu.querySelectorAll?.(".tala-select-option") || []) {
    const match = Number(button.dataset.optionIndex) === index;
    button.classList?.toggle("is-active", match);
    if (match) activeButton = button;
  }
  if (scroll) activeButton?.scrollIntoView?.({ block: "nearest" });
}
function moveCustomSelectHighlight(delta) {
  const buttons = enabledCustomSelectButtons();
  if (!buttons.length) return;
  const current = buttons.findIndex((button) => Number(button.dataset.optionIndex) === activeSelectIndex);
  const next = current < 0 ? (delta > 0 ? 0 : buttons.length - 1) : (current + delta + buttons.length) % buttons.length;
  setCustomSelectHighlight(Number(buttons[next].dataset.optionIndex), true);
}
function renderCustomSelectOptions() {
  if (!activeSelect || !customSelectMenu) return;
  const items = customSelectOptions(activeSelect).filter((item) => !item.hidden);
  if (!items.length) {
    closeCustomSelect(false);
    return;
  }
  const selectedIndex = typeof activeSelect.selectedIndex === "number" && activeSelect.selectedIndex >= 0
    ? activeSelect.selectedIndex
    : items.find((item) => item.value === String(activeSelect.value ?? ""))?.index ?? -1;
  customSelectMenu.innerHTML = items.map((item) => {
    const selected = item.index === selectedIndex;
    return `<button type="button" class="tala-select-option" role="option" data-option-index="${item.index}" aria-selected="${selected}"${item.disabled ? " disabled" : ""} title="${escape(item.label)}">
      <span class="tala-select-option-label">${escape(item.label)}</span>
      <span class="tala-select-option-check" aria-hidden="true">${icon("check")}</span>
    </button>`;
  }).join("");
  const current = items.find((item) => item.index === activeSelectIndex && !item.disabled)
    || items.find((item) => item.index === selectedIndex && !item.disabled)
    || items.find((item) => !item.disabled);
  setCustomSelectHighlight(current ? current.index : -1, true);
}
function positionCustomSelect() {
  if (!activeSelect || !customSelectMenu || customSelectMenu.hidden) return;
  const rect = activeSelect.getBoundingClientRect?.();
  if (!rect) return;
  const trigger = activeSelect.closest?.(".inline-select-control, .group-by-control") || activeSelect;
  const anchor = trigger.getBoundingClientRect?.() || rect;
  const vw = window.innerWidth || document.documentElement?.clientWidth || 980;
  const vh = window.innerHeight || document.documentElement?.clientHeight || 680;
  const gap = 4, margin = 8;
  const minW = Math.min(Math.max(anchor.width, 136), vw - margin * 2);
  const maxW = Math.min(Math.max(anchor.width, 300), vw - margin * 2);
  customSelectMenu.style.minWidth = `${Math.round(minW)}px`;
  customSelectMenu.style.maxWidth = `${Math.round(maxW)}px`;
  customSelectMenu.style.maxHeight = "280px";
  customSelectMenu.style.left = "0px";
  customSelectMenu.style.top = "0px";
  const naturalH = Math.min(customSelectMenu.scrollHeight + 2, 280);
  const spaceBelow = vh - anchor.bottom - gap - margin;
  const spaceAbove = anchor.top - gap - margin;
  const openBelow = spaceBelow >= naturalH || spaceBelow >= spaceAbove;
  const maxH = Math.max(80, Math.min(280, openBelow ? spaceBelow : spaceAbove));
  customSelectMenu.style.maxHeight = `${Math.floor(maxH)}px`;
  const renderedH = Math.min(customSelectMenu.scrollHeight + 2, maxH);
  const top = openBelow
    ? Math.min(vh - margin - renderedH, anchor.bottom + gap)
    : Math.max(margin, anchor.top - gap - renderedH);
  const menuW = customSelectMenu.offsetWidth || minW;
  let left = anchor.left;
  if (left + menuW > vw - margin) left = anchor.right - menuW;
  left = Math.max(margin, Math.min(vw - margin - menuW, left));
  customSelectMenu.dataset.placement = openBelow ? "bottom" : "top";
  customSelectMenu.style.left = `${Math.round(left)}px`;
  customSelectMenu.style.top = `${Math.round(top)}px`;
}
function openCustomSelect(select) {
  if (!isCustomSelectTarget(select) || select.disabled || select.hidden) return;
  const menu = ensureCustomSelectMenu();
  if (!menu) return;
  if (activeSelect && activeSelect !== select) closeCustomSelect(false);
  closeFooterMenus?.(false);
  const actions = $("#notebook-session-actions[open]");
  if (actions) actions.open = false;
  activeSelect = select;
  activeSelectIndex = -1;
  selectTypeahead = "";
  select.classList?.add("is-select-open");
  select.setAttribute?.("aria-expanded", "true");
  const ariaLabel = select.getAttribute?.("aria-label");
  if (ariaLabel) menu.setAttribute("aria-label", ariaLabel);
  else menu.removeAttribute("aria-label");
  renderCustomSelectOptions();
  if (!activeSelect) return;
  menu.hidden = false;
  positionCustomSelect();
  menu.querySelector?.(".tala-select-option.is-active")?.scrollIntoView?.({ block: "nearest" });
  if (typeof MutationObserver === "function") {
    selectObserver?.disconnect();
    selectObserver = new MutationObserver(() => {
      if (!activeSelect || activeSelect.isConnected === false || activeSelect.disabled || activeSelect.hidden) {
        closeCustomSelect(false);
        return;
      }
      renderCustomSelectOptions();
      positionCustomSelect();
    });
    selectObserver.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden"] });
  }
}
function closeCustomSelect(restoreFocus = false) {
  if (!activeSelect) return;
  const previous = activeSelect;
  activeSelect = null;
  activeSelectIndex = -1;
  selectTypeahead = "";
  clearTimeout(selectTypeaheadTimer);
  selectObserver?.disconnect();
  selectObserver = null;
  previous.classList?.remove("is-select-open");
  previous.removeAttribute?.("aria-expanded");
  if (customSelectMenu) {
    customSelectMenu.hidden = true;
    customSelectMenu.innerHTML = "";
  }
  if (restoreFocus && previous.isConnected !== false) previous.focus?.({ preventScroll: true });
}
function commitCustomSelectOption(index) {
  const select = activeSelect;
  if (!select) return;
  const chosen = customSelectOptions(select).find((item) => item.index === index);
  if (!chosen || chosen.disabled || chosen.hidden) return;
  const changed = String(select.value ?? "") !== chosen.value ||
    (typeof select.selectedIndex === "number" && select.selectedIndex !== chosen.index);
  select.value = chosen.value;
  if (typeof select.selectedIndex === "number") select.selectedIndex = chosen.index;
  closeCustomSelect(true);
  if (changed) {
    if (typeof select.dispatchEvent === "function" && typeof Event === "function") {
      select.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      select.onchange?.({ target: select, currentTarget: select });
    }
  }
}
function handleCustomSelectKeydown(event) {
  if (activeSelect) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation?.();
      closeCustomSelect(true);
      return true;
    }
    if (event.key === "Tab") {
      closeCustomSelect(false);
      return false;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveCustomSelectHighlight(1);
      return true;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveCustomSelectHighlight(-1);
      return true;
    }
    if (event.key === "Home") {
      event.preventDefault();
      const first = enabledCustomSelectButtons()[0];
      if (first) setCustomSelectHighlight(Number(first.dataset.optionIndex), true);
      return true;
    }
    if (event.key === "End") {
      event.preventDefault();
      const buttons = enabledCustomSelectButtons();
      const last = buttons[buttons.length - 1];
      if (last) setCustomSelectHighlight(Number(last.dataset.optionIndex), true);
      return true;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (activeSelectIndex >= 0) commitCustomSelectOption(activeSelectIndex);
      else closeCustomSelect(true);
      return true;
    }
    if (event.key?.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      clearTimeout(selectTypeaheadTimer);
      selectTypeahead += event.key.toLowerCase();
      selectTypeaheadTimer = setTimeout(() => { selectTypeahead = ""; }, 500);
      const buttons = enabledCustomSelectButtons();
      const match = buttons.find((b) => b.textContent.trim().toLowerCase().startsWith(selectTypeahead))
        || buttons.find((b) => b.textContent.trim().toLowerCase().startsWith(event.key.toLowerCase()));
      if (match) setCustomSelectHighlight(Number(match.dataset.optionIndex), true);
      return true;
    }
    return false;
  }
  const select = event.target;
  if (isCustomSelectTarget(select) && !select.disabled && !event.metaKey && !event.ctrlKey &&
      [" ", "Enter", "ArrowDown", "ArrowUp"].includes(event.key)) {
    event.preventDefault();
    openCustomSelect(select);
    return true;
  }
  return false;
}
