function renderNew() {
  page(`
    <h1 class="visually-hidden">Home</h1>
    <section class="command-bar" aria-label="Start a session or import">
      <div class="command-bar-main">
        <div class="command-bar-actions" role="group" aria-label="Capture">
          <button id="start-meeting" class="primary command-btn" type="button" title="Open a meeting notepad">${icon("edit")}<span>Meeting</span></button>
          <button id="start-recording" class="command-btn" type="button" title="Start a live transcript recording">${icon("mic")}<span>Record</span></button>
        </div>
        <span class="command-bar-divider" aria-hidden="true"></span>
        <div class="command-bar-import" role="group" aria-label="Import audio or video">
          <div class="command-url-field">
            <label for="media-url" class="visually-hidden">YouTube or direct media link</label>
            <span class="link-symbol">${icon("link")}</span>
            <input id="media-url" type="url" placeholder="Paste media link or drop audio/video…" autocomplete="off" aria-describedby="url-error" value="${escape(urlDraft)}">
            <button id="fetch-url" class="command-inline-btn" type="button">Fetch</button>
          </div>
          <button id="choose-files" class="command-files-btn" type="button" aria-label="Choose audio or video files">${icon("import")}<span>Files</span></button>
        </div>
      </div>
      <div class="command-bar-footer">
        <div id="home-recording" class="capture-strip" aria-label="Recording options"></div>
        <span id="home-capture-status" class="command-bar-status" aria-live="polite"></span>
      </div>
    </section>
    <div id="home-recording-live" hidden></div>
    <div id="home-model-notice" hidden></div>
    <section id="home-import" class="import-panel" aria-label="Import details" hidden>
      <p id="url-error" class="field-error" role="alert" hidden></p>
      <div id="files"></div><div id="file-actions"></div>
      <div id="url-details"></div>
      <p id="import-availability" class="import-availability" hidden></p>
    </section>
    <div class="workspace-overview">
      <section class="sessions-section" aria-labelledby="sessions-heading">
        <div class="sessions-head">
          <div class="sessions-title-group">
            <h2 id="sessions-heading">Sessions</h2>
            <span id="sessions-count" class="sessions-count"></span>
          </div>
          <div class="sessions-search-wrap">
            <span class="search-icon" aria-hidden="true">${icon("search")}</span>
            <input id="history-query" type="search" class="history-search" placeholder="Search titles and transcripts" aria-label="Search titles and transcripts" value="${escape(historyQuery)}">
            <kbd class="search-kbd" aria-hidden="true">⌘F</kbd>
          </div>
        </div>
        <div class="sessions-toolbar">
          <div class="home-filter-bar" role="group" aria-label="Session type">${typeFilterButtons("data-history-type", historyType)}</div>
          <div class="sessions-controls">
            <label class="inline-select-control">
              <span class="control-icon" aria-hidden="true">${icon("folder")}</span>
              <select id="history-folder" aria-label="Folder filter"></select>
            </label>
            <span class="toolbar-sep" aria-hidden="true"></span>
            <label class="inline-select-control">
              <span class="control-icon" aria-hidden="true">${icon("sort")}</span>
              <select id="history-sort" aria-label="Sort sessions">
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="title">Title A–Z</option>
                <option value="title-desc">Title Z–A</option>
                <option value="longest">Longest first</option>
                <option value="shortest">Shortest first</option>
              </select>
            </label>
            <label id="history-group-wrap" class="group-by-control" data-active="false">
              <span class="control-icon" aria-hidden="true">${icon("queue")}</span>
              <select id="history-group" aria-label="Group sessions">
                <option value="none" data-menu-label="None">Group by</option>
                <option value="date">Group by date</option>
                <option value="type">Group by type</option>
                <option value="tag">Group by tag</option>
              </select>
            </label>
          </div>
        </div>
        <div id="history-results" aria-live="polite"></div>
      </section>
    </div>`);
  renderHomeRecording();
  $("#start-meeting").onclick = startBlankMeeting;
  $("#start-recording").onclick = () => startHomeRecording("start");
  bindHomeSessions();
  renderHomeSessions();
  $("#url-error").hidden = true;
  $("#import-availability").hidden = true;
  bindImportControls();
  updateImportAvailability();
  refreshDependencies();
  renderFiles();
  renderURL();
  syncHomeImport();
  renderQueueDock();
}
function renderHomeQueue() {
  renderQueueDock();
}
function renderHomeSessions() {
  if (view !== "new") return;
  syncHomeSessionControls();
  filterHistory();
}

function syncHomeImport() {
  if (view !== "new" || !$("#home-import")) return;
  const open =
    files.length > 0 ||
    !!urlMeta ||
    !$("#url-error").hidden ||
    !$("#import-availability").hidden;
  $("#home-import").hidden = !open;
}
let creatingBlankMeeting = false;
let loadingHomeMicrophones = false;

async function startBlankMeeting() {
  if (creatingBlankMeeting) return;
  const generation = sessionGeneration;
  creatingBlankMeeting = true;
  const button = $("#start-meeting");
  if (button) {
    button.disabled = true;
    button.innerHTML = `${icon("edit")}<span>Opening…</span>`;
  }
  try {
    const meeting = await rpc("createMeetingNote", {});
    if (meeting?.id && generation === sessionGeneration) await openSession(meeting.id, "new");
  } catch (e) {
    error(e);
  } finally {
    creatingBlankMeeting = false;
    if (view === "new" && $("#start-meeting")) {
      $("#start-meeting").disabled = false;
      $("#start-meeting").innerHTML = `${icon("edit")}<span>Meeting</span>`;
    }
  }
}

function canStartCapture() {
  const localSummaryBusy = (state.meetingSummary.busy || generatingMeetingSummaries.size > 0) && !state.meetingSummary.provider;
  return !startingCapture && !state.live.active && !localSummaryBusy;
}
async function startHomeRecording(operation) {
  if (!canStartCapture() || !canUseModel("recording")) return;
  const modelId = selectedModel("recording");
  startingCapture = operation;
  renderHomeRecording();
  try {
    await rpc(operation, modelId || null);
    modelChoices.recording = "";
  } catch (e) {
    error(e);
  } finally {
    startingCapture = "";
    renderHomeRecording();
  }
}
async function toggleRecordingPause(event) {
  const button = event.currentTarget;
  button.disabled = true;
  await action(state.live.paused ? "resume" : "pause");
  button.disabled = false;
}
async function stopLiveRecording(event) {
  const button = event.currentTarget;
  button.disabled = true;
  await action("stop");
  button.disabled = false;
}
function renderHomeRecording() {
  if (view !== "new") return;
  const live = state.live;
  const disabled = live.active || !!startingCapture;
  const startDisabled = !canStartCapture() || !canUseModel("recording");
  const record = $("#start-recording"), meeting = $("#start-meeting");
  record.disabled = startDisabled;
  record.innerHTML = `${icon("mic")}<span>${startingCapture === "start" ? "Starting…" : "Record"}</span>`;
  meeting.disabled = creatingBlankMeeting;
  meeting.innerHTML = `${icon("edit")}<span>${creatingBlankMeeting ? "Opening…" : "Meeting"}</span>`;

  const notice = $("#home-model-notice");
  notice.innerHTML = modelNotice();
  notice.hidden = !notice.innerHTML;
  if (!notice.hidden) $("#open-model").onclick = () => navigate("settings", "models");

  const status = $("#home-capture-status");
  if (status) {
    if (live.active) {
      status.innerHTML = `<span class="status-dot is-live"></span>${live.paused ? "Paused" : "Recording"}`;
    } else if (state.model.state === "checking") {
      status.innerHTML = `<span class="status-dot is-checking"></span>Checking`;
    } else if (canUseModel("recording")) {
      status.innerHTML = `<span class="status-dot is-ready"></span>Ready`;
    } else {
      status.innerHTML = "";
    }
  }

  const picker = modelPicker("recording", disabled);
  $("#home-recording").innerHTML = `
    <select id="audio-source" aria-label="Audio source" ${disabled ? "disabled" : ""}>
      <option value="0">Mic + system</option><option value="1">Mic only</option><option value="2">System only</option>
    </select>
    <span class="capture-sep" aria-hidden="true"></span>
    <select id="mic-device" aria-label="Microphone" ${disabled || live.mode === 2 ? "disabled" : ""}>${microphoneOptions(state.settings.audioDevice)}</select>
    ${picker ? `<span class="capture-sep" aria-hidden="true"></span>${picker}` : ""}`;
  bindModelPicker("recording", "#start-recording", canStartCapture);
  const source = $("#audio-source");
  source.value = String(live.mode ?? 0);
  source.onchange = async () => {
    const next = Number(source.value);
    source.disabled = record.disabled = true;
    try {
      await rpc("mode", next);
      state.live.mode = next;
    } catch (e) {
      error(e);
    } finally {
      renderHomeRecording();
    }
  };
  const microphone = $("#mic-device");
  microphone.value = state.settings.audioDevice || "";
  const discover = async () => {
    if (loadingHomeMicrophones || state.audioDevices.length || microphone.discovered) return;
    microphone.discovered = true;
    loadingHomeMicrophones = true;
    try {
      await loadMicrophones();
      const control = view === "new" && $("#mic-device");
      if (control) {
        control.innerHTML = microphoneOptions(state.settings.audioDevice);
        control.value = state.settings.audioDevice || "";
      }
    } catch (e) {
      error(e);
    } finally {
      loadingHomeMicrophones = false;
    }
  };
  microphone.onfocus = microphone.onmousedown = discover;
  microphone.onchange = async () => {
    const audioDevice = microphone.value;
    microphone.disabled = true;
    try {
      await saveAudioSettings({ audioDevice });
    } catch (e) {
      error(e);
    } finally {
      renderHomeRecording();
    }
  };

  const banner = $("#home-recording-live");
  banner.hidden = !live.active;
  const stopping = live.state === "stopping";
  banner.innerHTML = live.active ? `<div class="live-notice">
    <span><span class="dot"></span> ${live.paused ? "Paused" : "Recording"} <strong id="home-live-clock">${clock(liveElapsed())}</strong></span>
    <div class="controls"><button id="home-pause-recording" ${live.state === "recording" ? "" : "disabled"}>${live.paused ? "Resume" : "Pause"}</button>
    <button id="home-stop-recording" ${stopping ? "disabled" : ""}>${stopping ? "Finishing…" : "Stop recording"}</button></div>
  </div>` : "";
  if (live.active) {
    $("#home-pause-recording").onclick = toggleRecordingPause;
    $("#home-stop-recording").onclick = stopLiveRecording;
  }
}
