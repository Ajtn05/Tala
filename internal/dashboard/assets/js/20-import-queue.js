function downloadProgressHTML(job) {
  const p = job.download || {}, known = p.total > 0;
  const fraction = known ? (p.status === "finished" ? 1 : Math.max(0, Math.min(.999, (p.downloaded || 0) / p.total))) : 0;
  const percent = known ? `${p.estimated ? "~" : ""}${Math.floor(fraction * 100)}%` : "Downloading…";
  const detail = [formatBytes(p.downloaded || 0) + (known ? ` / ${p.estimated ? "~" : ""}${formatBytes(p.total)}` : " downloaded")];
  if (p.speed > 0) detail.push(`${formatBytes(p.speed)}/s`);
  if (p.eta > 0) detail.push(`ETA ${clock(p.eta)}`);
  return `<span class="job-progress download-progress"><progress max="1" ${known ? `value="${fraction}"` : ""} aria-label="Download progress"></progress><span>${percent}</span></span><small class="job-timing">${detail.join(" · ")}</small>`;
}
function renderDependencyChecks() {
  const container = $("#dependency-checks");
  if (!container) return;
  const report = state.dependencies;
  if (report.file?.ready && report.url?.ready) {
    container.textContent = "File and link imports are ready.";
    return;
  }
  const rows = ["ffmpeg", "ffprobe", "yt-dlp"]
    .map((name) => {
      const tool = report.tools?.[name];
      const status = tool
        ? tool.available
          ? "Ready"
          : "Missing"
        : "Checking…";
      const detail =
        view === "settings" && tool?.available ? tool.path : status;
      return `<div class="dependency"><span>${escape(name)}</span><small>${escape(detail)}</small></div>`;
    })
    .join("");
  const workflows = [
    ["Local files", report.file],
    ["Media URLs", report.url],
  ]
    .map(([name, flow]) => {
      if (!flow) return "";
      if (flow.ready) return `<p>${name}: ready</p>`;
      return `<p>${name}: missing ${escape(flow.missing.join(", "))}.<br>Install with <code>${escape(flow.installCommand)}</code></p>`;
    })
    .join("");
  const recheck = report.file && report.url ? '<button id="recheck-dependencies">Check again</button>' : "";
  container.innerHTML = `${rows}<div class="model-status">${workflows || "Checking media tools…"}<small>Live recording works without these tools.</small></div>${recheck}`;
  if ($("#recheck-dependencies")) $("#recheck-dependencies").onclick = () => refreshDependencies(true);
  updateImportAvailability();
}
function updateImportAvailability() {
  const report = state.dependencies;
  if (view === "new" && $("#import-availability")) {
    const ready = report.file?.ready && report.url?.ready;
    $("#import-availability").hidden = !!ready;
    $("#import-availability").innerHTML = report.file || report.url
      ? `Some imports need media tools. <button class="text-button" id="import-settings">Set up in Settings</button>`
      : "Checking import availability…";
    if ($("#import-settings")) $("#import-settings").onclick = () => navigate("settings", "media");
    syncHomeImport();
  }
  if ($("#choose-files")) $("#choose-files").disabled = !report.file?.ready;
  syncURLButton();
  if ($("#enqueue-url")) $("#enqueue-url").disabled = !report.url?.ready || enqueuingURL || !canUseModel("url");
}

async function refreshDependencies(retryFiles = false) {
  const button = $("#recheck-dependencies");
  if (button) button.disabled = true;
  try {
    state.dependencies = await rpc("dependencies");
    if (view === "settings") renderDependencyChecks();
    if (view === "new") updateImportAvailability();
    if (view === "new") {
      if (retryFiles && state.dependencies.file.ready) {
        for (const file of files.filter((file) => file.error)) {
          file.pending = true;
          file.error = "";
          renderFiles();
          try {
            file.meta = await rpc("probe", file.path);
          } catch (e) {
            file.error = e.message;
          }
          file.pending = false;
        }
      }
      renderFiles();
    }
  } catch (e) {
    error(e);
  } finally {
    if ($("#recheck-dependencies")) $("#recheck-dependencies").disabled = false;
  }
}
function bindImportControls() {
  $("#choose-files").onclick = () => action("pickFiles");
  $("#fetch-url").onclick = fetchURL;
  $("#media-url").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      fetchURL();
    }
  };
  $("#media-url").oninput = (e) => {
    urlDraft = e.target.value;
    urlVersion++;
    urlMeta = null;
    urlRange = { start: "", end: "" };
    urlTitle = null;
    modelChoices.url = "";
    retainMedia = false;
    $("#url-details").innerHTML = "";
    $("#url-error").hidden = true;
    $("#media-url").setAttribute("aria-invalid", "false");
    syncURLButton();
    syncHomeImport();
  };
}
async function setFiles(paths) {
  if (!Array.isArray(paths) || !paths.length) return;
  const additions = [...new Set(paths)]
    .filter((path) => !files.some((file) => file.path === path))
    .map((path) => ({ path, pending: true, rangeDraft: { start: "", end: "" } }));
  files.push(...additions);
  navigate("new", "import");
  for (const file of additions) {
    try {
      file.meta = await rpc("probe", file.path);
    } catch (e) {
      file.error = e.message;
    }
    file.pending = false;
    if (view === "new") renderFiles();
  }
}
function filesReady() {
  return !enqueuingFiles && files.length > 0 && !files.some((f) => f.pending || f.error) && state.dependencies.file?.ready;
}
function renderFiles() {
  if (!$("#files")) return;
  $("#files").innerHTML = files
    .map(
      (f, i) =>
        `<div class="file-item"><div><strong>${escape(f.path.split("/").pop())}</strong><small ${f.error ? 'class="job-error"' : ""}>${escape(f.pending ? "Inspecting audio…" : f.error || `${duration(f.meta.duration)} · ${f.meta.format}`)}</small>${f.meta && !f.error ? rangeFields(`file-range-${i}`, f.rangeDraft) : ""}</div><button class="icon-button" data-remove="${i}" aria-label="Remove file" ${enqueuingFiles ? "disabled" : ""}>×</button></div>`,
    )
    .join("");
  $("#files")
    .querySelectorAll("[data-remove]")
    .forEach(
      (b) =>
        (b.onclick = () => {
          files.splice(Number(b.dataset.remove), 1);
          renderFiles();
        }),
    );
  syncHomeImport();
  $("#file-actions").innerHTML = files.length
    ? `<div class="import-actions"><span class="muted">${files.length} file${files.length === 1 ? "" : "s"} selected</span>${modelPicker("files", enqueuingFiles)}<button id="enqueue-files" class="primary" ${!filesReady() || !canUseModel("files") ? "disabled" : ""}>${enqueuingFiles ? "Adding…" : "Add to queue"}</button></div>`
    : "";
  files.forEach((f, i) => {
    if (f.meta && !f.error) bindRange(`file-range-${i}`, f.rangeDraft, f.meta.duration);
  });
  bindModelPicker("files", "#enqueue-files", filesReady);
  if ($("#enqueue-files"))
    $("#enqueue-files").onclick = async () => {
      if (!filesReady() || !canUseModel("files")) return;
      const modelId = selectedModel("files");
      enqueuingFiles = true;
      try {
        // Validate every selection first. Remove only successfully queued files,
        // so a later error cannot cause duplicate jobs on the next attempt.
        const entries = files.map((file) => ({ file, range: readRange(file.rangeDraft, file.meta.duration) }));
        renderFiles();
        for (const { file, range } of entries) {
          await rpc("enqueue", { sources: [file.path], kind: "file", range, ...(modelId ? { modelId } : {}) });
          files = files.filter((f) => f !== file);
        }
        if (!files.length) {
          modelChoices.files = "";
          queueExpanded = true;
          renderQueueDock();
        }
      } catch (e) {
        error(e);
      } finally {
        enqueuingFiles = false;
        if (view === "new") renderFiles();
      }
    };
}
async function fetchURL() {
  if (!state.dependencies.url?.ready || fetchURL.pending) return;
  const raw = $("#media-url").value.trim();
  if (!raw) return;
  if (!/^https?:\/\/\S+$/i.test(raw)) {
    $("#url-error").textContent = "Enter a full link starting with https:// or http://.";
    $("#url-error").hidden = false;
    $("#media-url").setAttribute("aria-invalid", "true");
    syncHomeImport();
    $("#media-url").focus();
    return;
  }
  const version = urlVersion;
  fetchURL.pending = true;
  syncURLButton();
  try {
    if (view === "new") {
      $("#url-error").hidden = true;
      syncHomeImport();
    }
    const result = await rpc("metadata", raw);
    if (version !== urlVersion) return;
    urlMeta = result;
    if (view === "new") syncHomeImport();
    if (urlTitle === null) urlTitle = result.title || "";
    if (view === "new") renderURL();
  } catch (e) {
    if (version === urlVersion) {
      if (e.code === "urlSignInRequired") {
        if (view === "new") openURLSignIn(raw, e.message);
        else error(e, () => openURLSignIn(raw, e.message));
      } else if (view === "new") {
        $("#url-error").textContent = e.message;
        $("#url-error").hidden = false;
        syncHomeImport();
      } else error(e);
    }
  } finally {
    fetchURL.pending = false;
    syncURLButton();
  }
}
function syncURLButton() {
  const button = $("#fetch-url");
  if (!button) return;
  button.disabled = !state.dependencies.url?.ready || !!fetchURL.pending || !urlDraft.trim();
  button.textContent = fetchURL.pending ? "Fetching…" : "Fetch";
}
function renderURL() {
  if (!urlMeta || !$("#url-details")) return;
  $("#url-details").innerHTML =
    `<div class="metadata"><label class="field"><span>Transcript name</span><input id="url-title" maxlength="200" value="${escape(urlTitle ?? urlMeta.title)}" placeholder="${escape(urlMeta.title)}" aria-describedby="url-title-help"></label><p id="url-title-help" class="range-help">Leave blank to use the source title.</p><small>${duration(urlMeta.duration)}</small>${rangeFields("url-range", urlRange)}</div><div class="import-actions"><label><input id="retain-media" type="checkbox" ${retainMedia ? "checked" : ""}>Keep downloaded media for playback</label>${modelPicker("url", enqueuingURL)}<button class="primary" id="enqueue-url" ${state.dependencies.url?.ready && !enqueuingURL && canUseModel("url") ? "" : "disabled"}>${enqueuingURL ? "Adding…" : "Add to queue"}</button></div>`;
  bindRange("url-range", urlRange, urlMeta.duration);
  $("#url-title").oninput = (e) => { urlTitle = e.target.value; };
  $("#retain-media").onchange = (e) => (retainMedia = e.target.checked);
  bindModelPicker("url", "#enqueue-url", () => state.dependencies.url?.ready && !enqueuingURL);
  $("#enqueue-url").onclick = async () => {
    if (enqueuingURL || !urlMeta || !canUseModel("url")) return;
    const modelId = selectedModel("url");
    const version = urlVersion;
    enqueuingURL = true;
    const b = $("#enqueue-url");
    b.disabled = true;
    try {
      await rpc("enqueue", {
        sources: [urlMeta.url],
        kind: "url",
        retain: $("#retain-media").checked,
        range: readRange(urlRange, urlMeta.duration),
        title: (urlTitle || "").trim(),
        ...(modelId ? { modelId } : {}),
      });
      if (version === urlVersion) {
        urlMeta = null;
        urlDraft = "";
        urlTitle = null;
        urlRange = { start: "", end: "" };
        urlVersion++;
        modelChoices.url = "";
        retainMedia = false;
        queueExpanded = true;
        renderQueueDock();
      }
    } catch (e) {
      error(e);
    } finally {
      enqueuingURL = false;
      b.disabled = false;
      if (view === "new") renderURL();
    }
  };
}

function parseTimestamp(raw) {
  raw = raw.trim();
  if (!raw) return 0;
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(raw))
    throw Error("Use seconds, MM:SS, or HH:MM:SS (optional milliseconds).");
  const parts = raw.split(":").map(Number);
  if (parts.slice(1).some((n) => n >= 60))
    throw Error("Minutes and seconds after a colon must be below 60.");
  const seconds = parts.reduce((total, n) => total * 60 + n, 0);
  if (!Number.isFinite(seconds) || seconds > 9223372036) throw Error("Timestamp is too large.");
  return seconds;
}
function readRange(draft, total = 0) {
  const start = parseTimestamp(draft.start), end = parseTimestamp(draft.end);
  if (draft.end.trim() && end <= start) throw Error("End time must be after start time.");
  if (total > 0 && start >= total) throw Error("Start time must be before the end of the media.");
  if (total > 0 && end > total) throw Error("End time must not exceed the media duration.");
  return { start, end };
}
function rangeFields(id, draft) {
  return `<fieldset class="time-range"><legend>Time range <span class="muted">(optional)</span></legend><div class="range-inputs"><label>Start<input id="${id}-start" type="text" placeholder="00:00" value="${escape(draft.start)}" aria-describedby="${id}-help ${id}-status" ${enqueuingFiles && id.startsWith("file-") ? "disabled" : ""}></label><label>End<input id="${id}-end" type="text" placeholder="End of media" value="${escape(draft.end)}" aria-describedby="${id}-help ${id}-status" ${enqueuingFiles && id.startsWith("file-") ? "disabled" : ""}></label></div><p id="${id}-help" class="range-help">Seconds, MM:SS, or HH:MM:SS. Blank fields use the full audio. Transcript timestamps match the original media.</p><p id="${id}-status" class="range-help" aria-live="polite"></p></fieldset>`;
}
function bindRange(id, draft, total) {
  const update = () => {
    const status = $(`#${id}-status`);
    try {
      const range = readRange(draft, total);
      status.textContent = range.start || range.end ? `Selected: ${rangeLabel(range)}` : "Entire recording";
      status.classList.remove("field-error");
    } catch (e) {
      status.textContent = e.message;
      status.classList.add("field-error");
    }
  };
  for (const side of ["start", "end"]) {
    $(`#${id}-${side}`).oninput = (e) => { draft[side] = e.target.value; update(); };
  }
  update();
}
function rangeLabel(range) {
  if (!range || (!range.start && !range.end)) return "";
  const stamp = (value) => clock(value) + (value % 1 ? (value % 1).toFixed(3).slice(1) : "");
  return `${stamp(range.start || 0)} – ${range.end ? stamp(range.end) : "end"}`;
}
function usesCookieFile(browser) { return browser === "dia" || browser === "other"; }
function signInURL() { return authRecovery?.url || urlDraft.trim() || "https://www.youtube.com/"; }
function jobNeedsURLSignIn(job) {
  return job.kind === "url" && job.state === "failed" && job.source &&
    (job.urlSignInRequired || job.error?.includes("\nUse the URL sign-in helper"));
}
function openURLSignIn(url, message, jobId) {
  $("#error").hidden = true;
  authRecovery = { url, message: message?.split("\nUse the URL sign-in helper")[0], jobId };
  authOpen = true;
  navigate("settings", "media");
  $("#url-sign-in-error")?.focus();
}
function cookieModeHelp(browser) {
  if (browser === "zen") return "Zen uses its own profile. Leave the field blank for automatic selection, or open about:support in Zen and paste the Profile Folder path.";
  if (usesCookieFile(browser)) return "Sign in and export this site's cookies in Netscape cookies.txt format, then choose the file below. A URL alone does not share your signed-in session. Keep cookie files private: they grant account access.";
  return "Use a profile name or path, such as Default or Profile 1. Switch to that profile in the browser before signing in. Leave blank for the most recently used profile.";
}
function syncCookieFields(auth) {
  const fileMode = usesCookieFile(auth.browser);
  $("#cookie-profile-field").hidden = fileMode;
  $("#cookie-file-field").hidden = !fileMode;
  $("#cookie-profile").disabled = fileMode || !auth.browser || auth.browser === "safari";
  $("#cookie-mode-help").textContent = cookieModeHelp(auth.browser);
  $("#open-sign-in").disabled = !auth.browser;
}
function signInHelper() {
  const a = authDraft || state.settings.urlAuth || {};
  const browsers = [["", "Off — public links"], ["zen", "Zen"], ["dia", "Dia (cookies.txt)"], ["chrome", "Chrome"], ["firefox", "Firefox"], ["safari", "Safari"], ["edge", "Edge"], ["brave", "Brave"], ["chromium", "Chromium"], ["opera", "Opera"], ["vivaldi", "Vivaldi"], ["whale", "Whale"], ["other", "Other browser (cookies.txt)"]];
  return `<details id="url-sign-in" class="sign-in-helper" ${authOpen ? "open" : ""}>
    <summary>URL sign-in helper${state.settings.urlAuth?.browser ? ` · ${escape(state.settings.urlAuth.browser)}` : ""}</summary>
    ${authRecovery?.message ? `<p id="url-sign-in-error" class="field-error" role="alert" tabindex="-1">${escape(authRecovery.message)}</p>` : ""}
    <p>Choose the browser where you can play the media. Sign in there, save your settings, and retry the ${authRecovery?.jobId ? "import from the queue" : "link"}.</p>
    <div class="auth-fields">
      <label class="field"><span>Signed-in browser</span><select id="cookie-browser">${browsers.map(([value, name]) => `<option value="${value}" ${a.browser === value || (!a.browser && !value) ? "selected" : ""}>${name}</option>`).join("")}</select></label>
      <label class="field" id="cookie-profile-field" ${usesCookieFile(a.browser) ? "hidden" : ""}><span>Browser profile (optional)</span><input id="cookie-profile" value="${escape(a.profile || "")}" placeholder="Automatic, or profile path" ${!a.browser || a.browser === "safari" ? "disabled" : ""}></label>
      <div class="field" id="cookie-file-field" ${usesCookieFile(a.browser) ? "" : "hidden"}><label for="cookie-file">Cookies.txt file</label><input id="cookie-file" value="${escape(a.cookiesFile || "")}" placeholder="Choose a local Netscape cookie export"><div class="controls"><button id="choose-cookies">Choose file…</button><button id="cookie-export-help">How to export cookies</button></div></div>
    </div>
    <p id="cookie-mode-help" class="range-help">${cookieModeHelp(a.browser)}</p>
    <label class="field sign-in-url"><span>Sign-in URL — copy and paste into any browser</span><input id="sign-in-url" readonly value="${escape(signInURL())}"></label>
    <div class="controls"><button id="open-sign-in" ${!a.browser ? "disabled" : ""}>Open site to sign in</button><button id="copy-sign-in-url">Copy URL</button><button id="save-url-auth" ${savingAuth ? "disabled" : ""}>${savingAuth ? "Saving…" : "Save sign-in settings"}</button>${authRecovery ? `<button id="url-sign-in-return">${authRecovery.jobId ? "Back to queue" : "Back to import"}</button>` : ""}</div>
    <p class="range-help">Tala saves only the browser/profile selection or cookie-file path. Browser cookies are read locally. Imported cookie files are used through a private temporary copy and the original is preserved.</p>
    <p class="range-help">If cookies cannot be read, close the browser and retry, or use a fresh cookies.txt export. macOS may request Keychain or file access. Access still depends on the site and installed yt-dlp.</p>
  </details>`;
}
function bindSignInHelper() {
  const helper = $("#url-sign-in");
  helper.ontoggle = () => {
    if (helper === $("#url-sign-in")) authOpen = helper.open;
  };
  if (authRecovery) {
    $("#url-sign-in-return").onclick = () => {
      const jobId = authRecovery.jobId;
      if (jobId) {
        queueExpanded = true;
        navigate("new");
        renderQueueDock();
        [...($("#queue-dock")?.querySelectorAll("[data-retry]") || [])].find((button) => button.dataset.retry === jobId)?.focus();
      } else {
        navigate("new", "import");
        $("#media-url").focus();
      }
    };
  }
  const capture = () => {
    const browser = $("#cookie-browser").value;
    authDraft = { browser, profile: $("#cookie-profile").value.trim() };
    if (!browser || browser === "safari" || usesCookieFile(browser)) {
      authDraft.profile = "";
      $("#cookie-profile").value = "";
    }
    if (usesCookieFile(browser)) authDraft.cookiesFile = $("#cookie-file").value.trim();
    else $("#cookie-file").value = "";
    syncCookieFields(authDraft);
    return { ...authDraft };
  };
  $("#cookie-browser").onchange = capture;
  $("#cookie-profile").oninput = capture;
  $("#cookie-file").oninput = capture;
  $("#choose-cookies").onclick = () => { capture(); action("pickCookies"); };
  $("#cookie-export-help").onclick = () => action("openSignIn", { browser: "other", url: "https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp" });
  $("#copy-sign-in-url").onclick = () => action("copySignInURL", signInURL());
  $("#open-sign-in").onclick = () => {
    const a = capture();
    action("openSignIn", { url: signInURL(), browser: a.browser });
  };
  $("#save-url-auth").onclick = async () => {
    if (savingAuth) return;
    const auth = capture();
    if (usesCookieFile(auth.browser) && !auth.cookiesFile) {
      error("Choose a Netscape cookies.txt export from your signed-in browser first.");
      $("#cookie-file").focus();
      return;
    }
    savingAuth = true;
    $("#save-url-auth").disabled = true;
    try {
      await rpc("urlAuth", auth);
      state.settings.urlAuth = auth;
      if ($("#url-sign-in summary")) $("#url-sign-in summary").textContent = `URL sign-in helper${auth.browser ? " · " + auth.browser : ""}`;
      urlVersion++;
      urlMeta = null;
      if (view === "new") $("#url-details").innerHTML = "";
      toast(auth.browser ? "Sign-in settings saved" : "Browser sign-in disabled");
    } catch (e) {
      error(e);
    } finally {
      savingAuth = false;
      if ($("#save-url-auth")) {
        $("#save-url-auth").disabled = false;
        $("#save-url-auth").textContent = "Save sign-in settings";
      }
    }
  };
}
function jobProgressFraction(job) {
  if (job.state === "downloading") {
    const p = job.download || {};
    if (p.status === "finished") return 1;
    return p.total > 0 ? Math.max(0, Math.min(0.999, (p.downloaded || 0) / p.total)) : null;
  }
  if (job.state === "transcribing" || job.state === "paused") {
    return Math.max(0, Math.min(1, Number(job.progress) || 0));
  }
  if (job.state === "completed") return 1;
  return null;
}
function jobDockDetail(job) {
  if (job.state === "downloading") {
    const p = job.download || {};
    if (p.total > 0) {
      const prefix = p.estimated ? "~" : "";
      const parts = [`Downloading · ${formatBytes(p.downloaded || 0)} of ${prefix}${formatBytes(p.total)}`];
      if (p.speed > 0) parts.push(`${formatBytes(p.speed)}/s`);
      if (p.eta > 0) parts.push(`ETA ${clock(p.eta)}`);
      return parts.join(" · ");
    }
    return p.downloaded > 0 ? `Downloading · ${formatBytes(p.downloaded)}` : "Downloading audio…";
  }
  if (job.state === "transcribing" || job.state === "paused") {
    const base = jobStates[job.state] || job.state;
    return job.processed > 0 ? `${base} · ${clock(job.processed)}` : base;
  }
  return jobStates[job.state] || job.state;
}
function renderQueueDock() {
  const dock = $("#queue-dock");
  if (!dock) return;
  const jobs = state.jobs || [];
  if (!jobs.length) {
    dock.hidden = true;
    dock.innerHTML = "";
    return;
  }
  dock.hidden = false;
  const active = jobs.filter((j) => !terminal.has(j.state));
  const finished = jobs.filter((j) => terminal.has(j.state)).reverse();
  const ordered = [...active, ...finished];
  const badgeCount = active.length || jobs.length;
  const current = active[0] || finished[0];
  const frac = current ? jobProgressFraction(current) : null;
  const pct = frac === null ? null : Math.floor(frac * 100);
  const failedAny = !active.length && finished.some((j) => j.state === "failed");

  if (!queueExpanded) {
    const statusText = active.length
      ? pct !== null ? `${pct}%` : (jobStates[current.state] || "Active")
      : failedAny ? "Failed" : "Done";
    const statusClass = failedAny ? "is-error" : !active.length ? "is-done" : "";
    dock.innerHTML = `<div class="queue-dock-pill">
      <button type="button" id="queue-toggle" class="queue-pill-btn" aria-expanded="false" aria-label="Expand processing queue">
        <span class="queue-dock-icon">${icon("queue")}</span>
        <strong>Queue</strong>
        <span id="queue-count" class="queue-badge">${badgeCount}</span>
        <span class="queue-pill-status ${statusClass}">${escape(statusText)}</span>
        <span class="queue-dock-chevron">${icon("chevronUp")}</span>
      </button>
      ${active.length && pct !== null ? `<div class="queue-dock-track"><div class="queue-dock-fill" style="width:${pct}%"></div></div>` : ""}
    </div>`;
  } else {
    dock.innerHTML = `<div class="queue-dock-panel">
      <div class="queue-dock-head">
        <span class="queue-dock-icon">${icon("queue")}</span>
        <strong>Queue</strong>
        <span id="queue-count" class="queue-badge">${badgeCount}</span>
        <div class="queue-dock-head-actions">
          <button type="button" id="clear-queue" class="text-button queue-clear-btn" ${clearingQueue ? "disabled" : ""}>${clearingQueue ? "Clearing…" : "Clear"}</button>
          <button type="button" id="queue-toggle" class="queue-icon-btn" aria-label="Minimize queue" title="Minimize queue" aria-expanded="true">${icon("minus")}</button>
        </div>
      </div>
      <div class="queue-dock-list">${ordered.map((j) => {
        const jf = jobProgressFraction(j);
        const jpct = jf === null ? null : Math.floor(jf * 100);
        const isActive = !terminal.has(j.state);
        const stateClass = j.state === "failed" ? "is-error" : j.state === "completed" ? "is-done" : "";
        return `<article class="queue-dock-item" data-state="${escape(j.state)}">
          <span class="queue-item-icon">${icon(j.kind === "url" ? "link" : "file")}</span>
          <div class="queue-item-body">
            <div class="queue-item-top">
              <strong title="${escape(j.title)}">${escape(j.title)}</strong>
              ${isActive && jpct !== null ? `<span class="queue-item-pct">${jpct}%</span>` : ""}
            </div>
            <div class="queue-item-sub ${stateClass}">${escape(jobDockDetail(j))}</div>
            ${isActive && (j.state === "downloading" || j.state === "transcribing" || j.state === "paused")
              ? `<div class="queue-item-track"><div class="queue-item-fill${jpct === null ? " is-indeterminate" : ""}" style="width:${jpct === null ? 35 : jpct}%"></div></div>`
              : ""}
            ${j.error ? `<p class="queue-item-error">${escape(j.error)}</p>` : ""}
            ${j.sessionId || jobNeedsURLSignIn(j) ? `<div class="queue-item-links">${j.sessionId ? `<button type="button" class="text-button" data-open="${escape(j.sessionId)}">Open transcript</button>` : ""}${jobNeedsURLSignIn(j) ? `<button type="button" class="text-button" data-repair-sign-in="${escape(j.id)}">URL sign-in settings</button>` : ""}</div>` : ""}
          </div>
          <div class="queue-item-action">
            ${isActive
              ? `<button type="button" class="queue-icon-btn" data-cancel="${escape(j.id)}" aria-label="Cancel ${escape(j.title)}" title="Cancel">${icon("close")}</button>`
              : j.state !== "completed"
                ? `<button type="button" class="queue-icon-btn" data-retry="${escape(j.id)}" aria-label="Retry ${escape(j.title)}" title="Retry">${icon("retry")}</button>`
                : `<span class="queue-done-mark" aria-label="Completed">${icon("check")}</span>`}
          </div>
        </article>`;
      }).join("")}</div>
    </div>`;
  }

  const toggle = $("#queue-toggle");
  if (toggle) {
    toggle.onclick = () => {
      queueExpanded = !queueExpanded;
      renderQueueDock();
    };
  }
  const clearBtn = $("#clear-queue");
  if (clearBtn) clearBtn.onclick = clearQueue;
  dock.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => openSession(b.dataset.open)));
  dock.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = () => action("cancel", b.dataset.cancel)));
  dock.querySelectorAll("[data-retry]").forEach((b) => (b.onclick = () => action("retry", b.dataset.retry)));
  dock.querySelectorAll("[data-repair-sign-in]").forEach((button) => {
    button.onclick = () => {
      const job = state.jobs.find((entry) => entry.id === button.dataset.repairSignIn);
      if (job && jobNeedsURLSignIn(job)) openURLSignIn(job.source, job.error, job.id);
    };
  });
}
function renderQueue() {
  queueExpanded = true;
  renderQueueDock();
}
async function clearQueue() {
  if (clearingQueue || !state.jobs.length) return;
  const active = state.jobs.some((j) => !terminal.has(j.state));
  if (active && !window.confirm("Cancel all queued and active imports and clear the queue? Saved transcripts and original media will remain available.")) return;
  clearingQueue = true;
  renderQueueDock();
  try {
    await rpc("clearQueue");
    const snapshot = await rpc("snapshot");
    state.jobs = snapshot.jobs || [];
    if (!state.jobs.length) queueExpanded = false;
    syncNavigation();
    toast("Queue cleared");
  } catch (e) {
    error(e);
  } finally {
    clearingQueue = false;
    renderQueueDock();
  }
}
