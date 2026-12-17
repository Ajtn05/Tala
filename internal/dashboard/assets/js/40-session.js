async function openSession(id, returnView = view) {
  id = typeof id === "object" ? id?.id : id;
  if (!id) return;
  const generation = ++sessionGeneration;
  try {
    const session = await rpc("get", id);
    if (generation !== sessionGeneration) return;
    if (!session) throw Error("Session could not be opened.");
    if (view === "settings") captureSettingsDrafts();
    if (returnView !== "session") sessionReturnView = returnView;
    const previousMeeting = selected?.id === id ? selected.meeting : null;
    selected = session;
    applyMeeting(id, previousMeeting);
    selected.segments ??= [];
    selected.corrections ??= {};
    selected.suggestions ??= {};
    view = "session";
    storage.setItem("selectedSession", id);
    syncNavigation();
    renderSession();
    content.scrollTop = 0;
  } catch (e) {
    if (generation === sessionGeneration) {
      if (storage.getItem("selectedSession") === id && !selected) storage.removeItem("selectedSession");
      error(e);
    }
  }
}
function renameSession() {
  const title = $("#session-title");
  const session = selected;
  const original = session.title;
  title.innerHTML =
    '<span class="inline-title"><input aria-label="Session title"><button>Save</button></span>';
  const input = title.querySelector("input");
  input.value = original;
  input.focus();
  const save = async () => {
    try {
      const name = input.value;
      await rpc("rename", { id: session.id, title: name });
      if (selected === session) {
        selected.title = name;
        title.textContent = name;
      }
      refreshSessions();
    } catch (e) {
      error(e);
    }
  };
  title.querySelector("button").onclick = save;
  input.onkeydown = (e) => {
    if (e.key === "Enter") save();
    if (e.key === "Escape") title.textContent = original;
  };
}

function sessionModelName(session) {
  return state.modelCatalog.find((model) => model.id === session.modelId)?.name || "";
}
function sessionSourceLabel(session) {
  return session.mediaPath ? "Open media"
    : /^https?:\/\//.test(session.source) ? "Open media URL" : "Open transcript folder";
}
function syncSessionMedia() {
  $("#review-media").hidden = !selected.mediaPath;
  $("#open-source").textContent = sessionSourceLabel(selected);
  content.querySelectorAll(".segment .timestamp").forEach((button) => {
    const start = button.closest(".segment").dataset.start;
    button.disabled = !selected.mediaPath;
    button.title = selected.mediaPath ? "Play media at " + clock(start) : "Segment start: " + clock(start);
  });
}
function isMeetingSession(session = selected) {
  return !!session && session.type === "meeting";
}

const sessionViewModes = ["notes", "split", "transcript"];
const savingSessionView = new Map();
function sessionViewMode(session) {
  return sessionViewOverrides.get(session.id) || session.preferredView || (isMeetingSession(session) ? "notes" : "transcript");
}
function transcriptIsVisible() {
  return !!selected && sessionViewMode(selected) !== "notes";
}
function syncSessionView() {
  closeFooterMenus(false);
  const current = sessionViewMode(selected);
  const page = content.querySelector?.(".session-page") || $(".session-page");
  for (const mode of sessionViewModes) {
    page?.classList.toggle(`mode-${mode}`, mode === current);
    $("#session-tools")?.classList?.toggle(`mode-${mode}`, mode === current);
    $(`#view-mode-${mode}`).setAttribute("aria-pressed", String(mode === current));
  }
  $("#notebook-pane").hidden = current === "transcript";
  $("#transcript-pane").hidden = current === "notes";
  syncSessionTools();
  syncMeetingWorkspace();
}
function setSessionViewMode(nextMode) {
  if (!selected || !sessionViewModes.includes(nextMode) || nextMode === sessionViewMode(selected)) return;
  const { id } = selected;
  sessionViewOverrides.set(id, nextMode);
  syncSessionView();
  const request = (savingSessionView.get(id) || Promise.resolve())
    .then(() => rpc("updateSessionMeta", { id, preferredView: nextMode }))
    .catch(() => {});
  savingSessionView.set(id, request);
  void request.then(() => {
    if (savingSessionView.get(id) === request) savingSessionView.delete(id);
  });
}

function sessionMetaLabel(session) {
  const prefix = `${label(session.type)} · ${date(session.created)} · `;
  if (state.live.active && state.live.sessionId === session.id) {
    return prefix + (state.live.paused ? "Paused" : "Recording");
  }
  const status = session.status === "draft" ? "Draft" : duration(session.duration);
  const model = sessionModelName(session);
  const source = isMeetingSession(session) ? "" : [session.source, model].filter(Boolean).map((part) => "\n" + part).join("");
  const range = rangeLabel(session.range);
  return prefix + status + source + (range ? "\nSelected range: " + range : "");
}
function updateRecordingBanner() {
  const target = $("#recording-banner");
  if (!target || !selected) return;
  const live = state.live, active = live.active && selected.id === live.sessionId;
  const stateLabel = live.paused ? "Paused" : { loading: "Loading model", recording: "Recording", stopping: "Finishing transcript" }[live.state] || live.state;
  const meters = [["mic", "Mic"], ["system", "Sys"]].map(([source, name]) => `
    <div class="level-meter-group"><span>${name}</span><div class="level-meter"><div id="level-${source}" class="level-fill" style="width:${audioLevelWidth(state.audioLevels[source])}"></div></div></div>`
  ).join("");
  target.innerHTML = active ? `<div class="live-notice">
    <span><span class="dot"></span> <strong id="live-clock">${clock(liveElapsed())}</strong> ${escape(stateLabel)}
      ${live.review ? `<small class="live-review-status" role="status">${escape(live.review)}</small>` : ""}</span>
    <div class="level-meters" aria-hidden="true">${meters}</div>
    <div class="controls"><button id="pause-recording" ${live.state === "recording" ? "" : "disabled"}>${live.paused ? "Resume" : "Pause"}</button>
    <button id="stop-recording" ${live.state === "stopping" ? "disabled" : ""}>Stop recording</button></div>
  </div>` : "";
  if (active) {
    $("#stop-recording").onclick = stopLiveRecording;
    $("#pause-recording").onclick = toggleRecordingPause;
  }
  $("#session-meta").textContent = sessionMetaLabel(selected);
  const start = $("#start-session-recording");
  start.hidden = live.active || selected.status === "processing" || !isMeetingSession(selected);
  start.disabled = !canStartCapture();
  const empty = $("#transcript-empty");
  if (empty) empty.textContent = active || selected.status === "processing" ? "Waiting for speech…" : "No transcript segments.";
  syncSessionTools();
  syncMeetingWorkspace();
  if (!active && live.error && selected.id === live.sessionId) error(live.error);
}
function syncSessionFolder() {
  const pill = $("#session-folder-pill");
  if (pill && selected) {
    pill.textContent = selected.folder || "+ Folder";
    pill.dataset.empty = String(!selected.folder);
  }
}
function showSessionFolderEditor(open) {
  const pill = $("#session-folder-pill"), form = $("#session-folder-form"), input = $("#session-folder-input");
  pill.hidden = open;
  form.hidden = !open;
  if (open) {
    input.value = selected.folder || "";
    input.focus();
    input.select?.();
  } else pill.focus();
}
async function changeSessionFolder() {
  const session = selected;
  const input = $("#session-folder-input"), button = $("#save-session-folder");
  if (button.disabled) return;
  const folder = input.value.trim();
  if (folder === (session.folder || "")) {
    showSessionFolderEditor(false);
    return;
  }
  button.disabled = input.disabled = true;
  try {
    const updated = await rpc("updateSessionMeta", { id: session.id, folder });
    if (selected === session) {
      session.folder = updated?.folder ?? folder;
      syncSessionFolder();
      showSessionFolderEditor(false);
    }
  } catch (e) {
    error(e);
  } finally {
    button.disabled = input.disabled = false;
  }
}
async function startSessionRecording() {
  const session = selected;
  if (!isMeetingSession(session) || session.status === "processing" || !canStartCapture()) return;
  startingCapture = "startInSession";
  updateRecordingBanner();
  try {
    await rpc("startInSession", { id: session.id, modelId: selectedModel("recording") || null, mode: state.live.mode });
  } catch (e) {
    error(e);
  } finally {
    startingCapture = "";
    if (selected === session) updateRecordingBanner();
    else if (view === "new") renderHomeRecording();
  }
}
function renderSession() {
  if (!selected) return;
  const s = selected;
  const modeSwitch = sessionViewModes.map((mode) =>
    `<button id="view-mode-${mode}" type="button" aria-pressed="false">${mode[0].toUpperCase() + mode.slice(1)}</button>`).join("");
  page(`<div class="session-top-bar">
      <button id="back-from-transcript" class="text-button">${icon("back")} Back</button>
      <div class="view-mode-switch" role="group" aria-label="Session view">${modeSwitch}</div>
      <details class="notebook-session-actions" id="notebook-session-actions">
        <summary aria-label="Session actions" title="Session actions">${icon("more")}</summary>
        <div class="notebook-action-list">
          <div><button id="copy-meeting-action">Copy notes</button><button id="export-meeting-action">Export notes…</button></div>
          <div><button id="review-media" ${s.mediaPath ? "" : "hidden"}>Play media</button><button id="open-source">${sessionSourceLabel(s)}</button><button id="notebook-settings">Meeting notes settings</button><button id="notebook-usage" hidden>Manage usage</button></div>
          <div><button id="delete-session" class="danger">Delete session</button></div>
        </div>
      </details>
    </div>
    <div id="recording-banner"></div>
    <div class="session-heading"><h1 id="session-title">${escape(s.title)}</h1><button id="rename-session" class="icon-button" aria-label="Rename session" title="Rename session">${icon("edit")}</button></div>
    <div class="session-meta-row">
      <div class="session-meta" id="session-meta" title="${escape([s.source, sessionModelName(s)].filter(Boolean).join(" · "))}">${escape(sessionMetaLabel(s))}</div>
      <button id="session-folder-pill" type="button"></button>
      ${(Array.isArray(s.tags) ? s.tags.filter(Boolean) : []).map((tag) => `<span class="tag-pill">${escape(tag)}</span>`).join("")}
      <form class="inline-title" id="session-folder-form" hidden>
        <input id="session-folder-input" aria-label="Session folder" placeholder="Folder name">
        <button id="save-session-folder" type="submit">Save</button><button id="cancel-session-folder" type="button">Cancel</button>
      </form>
      <button id="start-session-recording" class="primary" hidden>${icon("mic")} Start recording</button>
    </div>
    <div class="session-workspace">${notebookHTML()}${transcriptHTML(s)}</div>`,
    `mode-${sessionViewMode(s)}${isMeetingSession(s) ? " notebook-session" : ""}`);

  $("#back-from-transcript").onclick = () => navigate(sessionReturnView);
  for (const mode of sessionViewModes) $(`#view-mode-${mode}`).onclick = () => setSessionViewMode(mode);
  $("#session-folder-pill").onclick = () => showSessionFolderEditor(true);
  $("#session-folder-form").onsubmit = (event) => {
    event.preventDefault();
    return changeSessionFolder();
  };
  $("#session-folder-input").onkeydown = (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    showSessionFolderEditor(false);
  };
  $("#cancel-session-folder").onclick = () => showSessionFolderEditor(false);
  $("#start-session-recording").onclick = startSessionRecording;
  $("#review-media").onclick = () => action("play", { id: s.id, seconds: 0 });
  $("#open-source").onclick = () => action("reveal", s.id);
  $("#delete-session").onclick = async () => {
    if (!window.confirm("Delete this session and its saved notes and corrections?")) return;
    try {
      await rpc("delete", s.id);
      clearNotebookDrafts(s.id);
      sessionViewOverrides.delete(s.id);
      if (selected?.id === s.id) navigate(sessionReturnView);
      await refreshSessions();
    } catch (e) { error(e); }
  };
  $("#rename-session").onclick = renameSession;
  const actions = $("#notebook-session-actions");
  $("#notebook-settings").onclick = openMeetingSettings;
  $("#notebook-usage").onclick = () => action("manageChatGPTUsage");
  actions.onclick = (event) => {
    if (event.target.closest?.("button") && actions.isConnected !== false) closeNotebookActions(actions);
  };
  actions.onfocusout = (event) => {
    if (event.relatedTarget && !actions.contains(event.relatedTarget)) actions.open = false;
  };
  renderSessionFooter();
  syncSessionFolder();
  bindMeetingWorkspace();
  bindTranscript(s);
  updateRecordingBanner();
  syncSessionView();
}
function closeNotebookActions(actions) {
  actions.open = false;
  actions.querySelector?.("summary")?.focus();
}
function openMeetingSettings() {
  navigate("settings", "meetings");
}
