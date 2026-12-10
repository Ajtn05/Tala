function renderNew() {
  page(`
    <h1 class="visually-hidden">Home</h1>
    <div class="home-actions" role="group" aria-label="Start a session or import">
      <section id="action-new-meeting" class="home-action-card">
        <span class="home-choice-icon">${icon("edit")}</span><strong>Meeting note</strong>
        <div class="home-card-actions"><button id="start-blank-meeting">Blank note</button><button id="start-meeting" class="primary">Start + record</button></div>
      </section>
      <section id="action-record" class="home-action-card">
        <span class="home-choice-icon">${icon("mic")}</span><strong>Record transcript</strong>
        <div class="home-card-actions"><button id="start-recording" class="primary">Start recording</button></div>
      </section>
      <section id="action-import" class="home-action-card">
        <span class="home-choice-icon">${icon("import")}</span><strong>Import</strong>
        <div class="home-card-actions"><button id="show-import" aria-controls="home-import">Choose file or link</button></div>
      </section>
    </div>
    <div id="home-recording" class="capture-strip" aria-label="Recording options"></div>
    <div id="home-recording-live" hidden></div>
    <div id="home-model-notice" hidden></div>
    <section id="home-import" class="import-panel" aria-label="Import audio or video" hidden>
      <div class="import-sources">
        <button class="dropzone" id="choose-files" aria-label="Choose audio or video files">
          ${icon("import")}<span><strong>Choose files</strong><small>or drop audio or video</small></span>
        </button>
        <div class="url-row">
          <label for="media-url" class="visually-hidden">YouTube or direct media link</label>
          <span class="link-symbol">${icon("link")}</span>
          <input id="media-url" type="url" placeholder="YouTube or media link" autocomplete="off" aria-describedby="url-error" value="${escape(urlDraft)}">
          <button id="fetch-url">Fetch details</button>
        </div>
      </div>
      <p id="url-error" class="field-error" role="alert" hidden></p>
      <div id="files"></div><div id="file-actions"></div>
      <div id="url-details"></div>
      <p id="import-availability" class="import-availability" hidden></p>
    </section>
    <div class="workspace-overview">
      <section class="sessions-preview" aria-labelledby="sessions-heading">
        <div class="section-head"><h2 id="sessions-heading">Recent sessions</h2><button class="text-button" id="view-history" aria-label="View all sessions">View all</button></div>
        <div class="home-filter-bar" role="group" aria-label="Session type">${typeFilterButtons("data-home-filter", homeFilter)}</div>
        <div id="home-sessions"></div>
      </section>
      <section class="queue-preview" id="home-queue-preview" aria-labelledby="queue-heading" hidden>
        <span class="queue-pill" id="queue-heading">Queue</span>
        <div id="home-queue"></div>
        <button class="text-button" id="view-queue" aria-label="View full processing queue">Details</button>
      </section>
    </div>`);
  renderHomeRecording();
  syncHomeImport();
  $("#show-import").onclick = () => {
    homeImportOpen = $("#home-import").hidden;
    syncHomeImport();
  };
  $("#start-blank-meeting").onclick = startBlankMeeting;
  $("#start-meeting").onclick = () => startHomeRecording("startMeeting");
  $("#start-recording").onclick = () => startHomeRecording("start");
  content.querySelectorAll("[data-home-filter]").forEach((button) => {
    button.onclick = () => {
      homeFilter = button.dataset.homeFilter;
      renderHomeSessions();
    };
  });
  renderHomeQueue();
  renderHomeSessions();
  $("#view-queue").onclick = () => navigate("queue");
  $("#view-history").onclick = () => navigate("history");
  bindImportControls();
  updateImportAvailability();
  refreshDependencies();
  renderFiles();
  renderURL();
}
function renderHomeQueue() {
  if (view !== "new") return;
  const container = $("#home-queue");
  const active = state.jobs.filter((j) => !terminal.has(j.state));
  const recent = [...active, ...state.jobs.filter((j) => terminal.has(j.state)).reverse()];
  $("#home-queue-preview").hidden = recent.length === 0;
  container.innerHTML = recent.slice(0, 3).map((j) => `<button class="queue-item" data-queue-job="${escape(j.id)}" title="${escape(j.title)}">
        <strong>${escape(j.title)}</strong>
        <span class="queue-item-meta"><span class="${j.state === "failed" ? "job-error" : ""}">${escape(jobStates[j.state] || j.state)}</span>${j.state === "transcribing" || j.state === "paused" || j.state === "completed" ? `<span>${Math.floor((j.progress || 0) * 100)}%</span>` : ""}</span>
        ${j.state === "downloading" ? downloadProgressHTML(j) : ""}
        ${j.state === "transcribing" || j.state === "paused" ? `<progress max="1" value="${j.progress || 0}" aria-label="${escape(j.title)} transcription progress"></progress>` : ""}
      </button>`).join("");
  container.querySelectorAll("[data-queue-job]").forEach((b) => {
    b.onclick = () => navigate("queue");
  });
}
function renderHomeSessions() {
  if (view !== "new") return;
  content.querySelectorAll("[data-home-filter]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.homeFilter === homeFilter));
  });
  const sessions = state.sessions.filter((session) => sessionMatchesType(session, homeFilter)).slice(0, 6);
  $("#home-sessions").innerHTML = rows(sessions) || `<p class="sessions-empty">${homeFilter === "all" ? "No sessions yet." : "No " + homeFilter + " yet."}</p>`;
  bindRows();
}

function syncHomeImport() {
  const open = homeImportOpen || files.length > 0 || !!urlMeta;
  $("#home-import").hidden = !open;
  $("#show-import").setAttribute("aria-expanded", String(open));
}
let creatingBlankMeeting = false;
let loadingHomeMicrophones = false;

async function startBlankMeeting() {
  if (creatingBlankMeeting) return;
  const generation = sessionGeneration;
  creatingBlankMeeting = true;
  $("#start-blank-meeting").disabled = true;
  try {
    const meeting = await rpc("createMeetingNote", {});
    if (meeting?.id && generation === sessionGeneration) await openSession(meeting.id, "new");
  } catch (e) {
    error(e);
  } finally {
    creatingBlankMeeting = false;
    if (view === "new") $("#start-blank-meeting").disabled = false;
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
  record.disabled = meeting.disabled = startDisabled;
  record.textContent = startingCapture === "start" ? "Starting…" : "Start recording";
  meeting.textContent = startingCapture === "startMeeting" ? "Starting…" : "Start + record";
  $("#start-blank-meeting").disabled = creatingBlankMeeting;

  const notice = $("#home-model-notice");
  notice.innerHTML = modelNotice();
  notice.hidden = !notice.innerHTML;
  if (!notice.hidden) $("#open-model").onclick = () => navigate("settings", "models");

  $("#home-recording").innerHTML = `
    <select id="audio-source" aria-label="Audio source" ${disabled ? "disabled" : ""}>
      <option value="0">Mic + system</option><option value="1">Mic only</option><option value="2">System only</option>
    </select>
    <select id="mic-device" aria-label="Microphone" ${disabled || live.mode === 2 ? "disabled" : ""}>${microphoneOptions(state.settings.audioDevice)}</select>
    ${modelPicker("recording", disabled)}`;
  bindModelPicker("recording", "#start-recording", canStartCapture);
  const source = $("#audio-source");
  source.value = String(live.mode ?? 0);
  source.onchange = async () => {
    const next = Number(source.value);
    source.disabled = record.disabled = meeting.disabled = true;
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
