function applyMeeting(id, meeting) {
  if (!meeting || selected?.id !== id) return false;
  if ((meeting.revision || 0) < (selected.meeting?.revision || 0)) return false;
  selected.meeting = meeting;
  return true;
}
function meetingNotes(id = selected?.id) {
  return meetingDrafts.has(id) ? meetingDrafts.get(id) : selected?.id === id ? selected.meeting?.notes || "" : "";
}
function meetingNotesDirty() {
  return !!selected && meetingNotes() !== (selected.meeting?.notes || "");
}
function notebookTab(id = selected?.id) {
  return notebookTabs.get(id) || "notes";
}
function enhancedMeetingNotes(id = selected?.id) {
  return enhancedMeetingDrafts.has(id) ? enhancedMeetingDrafts.get(id) : selected?.id === id ? selected.meeting?.summary || "" : "";
}
function enhancedNotesDirty() {
  return !!selected && enhancedMeetingNotes() !== (selected.meeting?.summary || "");
}
function selectNotebookTab(tab) {
  if (!selected) return;
  notebookTabs.set(selected.id, tab);
  if (tab === "enhanced" && enhancedNotesReady.delete(selected.id)) meetingSummaryNotices.delete(selected.id);
  if (tab === "enhanced" && enhancedMeetingDrafts.has(selected.id)) editingEnhancedNotes.add(selected.id);
  syncMeetingWorkspace();
}
async function summarizeMeeting() {
  if (!selected) return;
  const id = selected.id;
  const templateId = $("#notebook-template-select").value;
  const isCloud = !!state.meetingSummary.provider;
  const localBlocked = !isCloud && (state.live.active || state.modelInventory.busy || state.jobs.some((job) => ["preparing", "transcribing"].includes(job.state)));
  if (enhancedNotesDirty() || savingEnhancedNotes.has(id) || revertingNotebookVersions.has(id) || generatingMeetingSummaries.size || state.meetingSummary.busy || !state.meetingSummary.ready || selected.status === "processing" || localBlocked) return;
  const { provider, providerName, modelId, account, accountLabel } = state.meetingSummary;
  if (provider && !state.settings.skipCloudConfirm) {
    const usage = provider === "chatgpt" ? `This uses the ChatGPT plan or credits for ${accountLabel}.` : "This uses your API quota and may incur charges." +
      (provider === "gemini" ? " Tala may retry if Gemini reports the service is unavailable." : "");
    if (!window.confirm(`Enhance notes with ${providerName} (${modelId})? Tala will send this meeting’s notes and transcript text to ${providerName}. ${usage}`)) return;
  }
  generatingMeetingSummaries.add(id);
  meetingSummaryNotices.delete(id);
  enhancedNotesReady.delete(id);
  syncMeetingWorkspace();
  try {
    await saveMeetingNotes();
    if (selected?.id !== id) return;
    if (meetingNotesDirty()) throw Error("Your notes changed while saving. Save the latest notes, then enhance again.");
    const sourceAtRequest = meetingNotes();
    const meeting = await rpc("summarizeMeeting", { id, provider: provider || "", model: provider ? modelId : "", account: account || "", templateId });
    applyMeeting(id, meeting);
    if (selected?.id === id && meeting?.summary) {
      const typing = document.activeElement === $("#meeting-notes");
      if (!typing && !meetingNotesDirty() && meetingNotes() === sourceAtRequest) {
        notebookTabs.set(id, "enhanced");
        editingEnhancedNotes.delete(id);
      } else {
        enhancedNotesReady.add(id);
        meetingSummaryNotices.set(id, meetingNotesDirty() ? "Enhanced notes are ready. Your newer original draft is still here." : meetingNotes() !== sourceAtRequest || selected.meeting?.summaryStale ? "Enhanced notes are ready. Your notes changed. Re-enhance to include the latest details." : "Enhanced notes are ready. Open Enhanced notes when you’re ready.");
      }
    }
  } catch (e) {
    if (/(context cancel+ed|summary cancel+ed)/i.test(e.message)) meetingSummaryNotices.set(id, "Enhancement canceled. Your notes and transcript are saved.");
    else if (e.message === "ChatGPT plan usage limit reached") meetingSummaryNotices.delete(id);
    else meetingSummaryNotices.set(id, `Enhancement failed. ${e.message}`);
  } finally {
    generatingMeetingSummaries.delete(id);
    syncMeetingWorkspace();
    if (view === "new") renderHomeRecording();
  }
}
const notebookMarkdown = globalThis.markdownit({ html: false, breaks: true });
notebookMarkdown.validateLink = (url) => {
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    return !parsed.username && !parsed.password;
  } catch {
    return false;
  }
};
// The session title is the page heading. Notes start one level below it.
for (const rule of ["heading_open", "heading_close"]) {
  notebookMarkdown.renderer.rules[rule] = (tokens, index, options, _env, renderer) => {
    const token = tokens[index];
    token.tag = `h${Math.min(6, Number(token.tag.slice(1)) + 1)}`;
    return renderer.renderToken(tokens, index, options);
  };
}
// Display the image description without loading a resource from the notes.
notebookMarkdown.renderer.rules.image = (tokens, index, options, env, renderer) =>
  escape(renderer.renderInlineAsText(tokens[index].children, options, env));
const taskMarker = /(?:^|[ \t])(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\](?=[ \t]|$)/;
notebookMarkdown.core.ruler.after("text_join", "notebook_tasks", ({ tokens, src, env }) => {
  const lines = src.split("\n");
  env.taskLocations = [];
  for (let i = 2; i < tokens.length; i++) {
    const item = tokens[i - 2], paragraph = tokens[i - 1], inline = tokens[i];
    if (item.type !== "list_item_open" || paragraph.type !== "paragraph_open" || inline.type !== "inline") continue;
    const marker = /^\[([ xX])\](?:[ \t]+|$)/.exec(inline.content);
    const first = inline.children[0];
    if (!marker || first?.type !== "text" || !first.content.startsWith(marker[0])) continue;
    const line = item.map?.[0];
    const location = taskMarker.exec(lines[line] || "");
    if (!location) continue;
    const index = env.taskLocations.length;
    env.taskLocations.push({ line, column: location.index + location[0].lastIndexOf("[") + 1 });
    const checkbox = new globalThis.markdownit.Token("notebook_task_checkbox", "input", 0);
    checkbox.meta = { checked: marker[1] !== " ", index };
    first.content = first.content.slice(marker[0].length);
    inline.children.unshift(checkbox);
    item.attrSet("class", "notebook-task");
  }
});
notebookMarkdown.renderer.rules.notebook_task_checkbox = (tokens, index, _options, env) => {
  const task = tokens[index].meta;
  if (env.staticTasks) return task.checked ? "☑ " : "☐ ";
  return `<input type="checkbox" data-task-index="${task.index}"${task.checked ? " checked" : ""} aria-label="${task.checked ? "Completed task" : "Open task"}"> `;
};

function openNotebookLink(event) {
  const link = event.target.closest?.("a[href]");
  if (!link) return;
  event.preventDefault();
  const url = link.getAttribute("href");
  if (notebookMarkdown.validateLink(url)) return action("openSignIn", { url, browser: "other" });
}
function showNotebookPreview(node, source, placeholder, staticTasks = false) {
  const empty = !source.trim();
  if (node.dataset.source === source && node.dataset.staticTasks === String(staticTasks) &&
      (!empty || node.textContent === placeholder)) return;
  node.dataset.source = source;
  node.dataset.staticTasks = String(staticTasks);
  node.classList.toggle("is-empty", empty);
  if (empty) node.textContent = placeholder;
  else node.innerHTML = notebookMarkdown.render(source, { staticTasks });
}
function notebookCanShare(id = selected?.id) {
  if (!selected || selected.id !== id) return false;
  const tab = notebookTab(id);
  const summary = state.meetingSummary || {};
  const currentBusy = generatingMeetingSummaries.has(id) || (!!summary.busy && summary.sessionId === id);
  return tab === "enhanced" ? !currentBusy && !!enhancedMeetingNotes(id).trim() : !!meetingNotes(id).trim();
}
function syncMeetingWorkspace() {
  if (view !== "session" || !selected || !$("#meeting-notes")) return;
  const id = selected.id, meeting = selected.meeting || {};
  const notes = $("#meeting-notes"), enhanced = $("#enhanced-meeting-notes");
  if (notes.value !== meetingNotes()) notes.value = meetingNotes();
  if (enhanced.value !== enhancedMeetingNotes()) enhanced.value = enhancedMeetingNotes();
  const saving = savingMeetingNotes.has(id), dirty = meetingNotesDirty();
  const enhancedSaving = savingEnhancedNotes.has(id), enhancedDirty = enhancedNotesDirty();
  const reverting = revertingNotebookVersions.has(id);
  $("#meeting-notes-status").textContent = noteSaveStatus(id, false);
  $("#enhanced-notes-status").textContent = noteSaveStatus(id, true);
  const summary = state.meetingSummary || {};
  const streaming = !!summary.busy && summary.sessionId === id;
  const currentBusy = generatingMeetingSummaries.has(id) || streaming;
  const tab = notebookTab(id), editing = !currentBusy && editingEnhancedNotes.has(id);
  const anyBusy = generatingMeetingSummaries.size > 0 || summary.busy;
  const importBusy = state.jobs.some((job) => ["preparing", "transcribing"].includes(job.state));
  const modelsBusy = !!state.modelInventory.busy;
  const active = state.live.active, processing = selected.status === "processing";
  const isCloud = !!summary.provider;
  const localBlocked = !isCloud && (active || importBusy || modelsBusy);
  const generate = $("#summarize-meeting");
  generate.disabled = !summary.ready || anyBusy || processing || localBlocked || saving || enhancedSaving || enhancedDirty || reverting || (!selected.segments.length && !meetingNotes().trim());
  generate.textContent = currentBusy ? "Enhancing…" : summary.provider ? `Enhance with ${summary.providerName}` : meeting.summary ? "Re-enhance notes" : "Enhance notes";
  const transfer = state.modelInventory.download;
  const model = summary.modelId === state.cleanupModel?.id ? state.cleanupModel : null;
  const downloading = !!summary.modelId && transfer?.id === summary.modelId;
  const usingChatGPT = summary.provider === "chatgpt";
  const notebookUsage = $("#notebook-usage");
  if (notebookUsage) notebookUsage.hidden = !usingChatGPT;
  generate.title = summary.ready && summary.provider
    ? usingChatGPT ? `Using ChatGPT plan · ${summary.modelId}` : `Uses ${summary.modelId} to process your notes and transcript text online.`
    : "";
  const setup = usingChatGPT ? "Choose a connected ChatGPT account and model in Meeting notes settings." : summary.provider ? `Save an API key for ${summary.providerName} in Meeting notes settings.` : downloading
    ? `Downloading notes model · ${formatBytes(transfer.bytes)}${model ? " of " + formatBytes(model.bytes) : ""}`
    : `Download the local notes model${model ? " · " + formatBytes(model.bytes) : ""} to get started.`;
  const needsSetup = !currentBusy && (!summary.ready || summary.usageLimited) && (!active || isCloud);
  const summaryStatus = currentBusy ? (tab === "notes" ? "Enhancing… Open Enhanced notes to watch the draft update." : "Enhancing… This preview updates as notes are generated.")
    : anyBusy ? "Another meeting’s notes are being enhanced."
    : summary.usageLimited ? "ChatGPT plan usage limit reached. Review your limits, then refresh your account in Meeting notes settings."
    : enhancedDirty ? (enhancedSaveErrors.has(id) ? "Retry saving your enhanced notes before enhancing again." : "Saving your enhanced edits…")
    : meetingSummaryNotices.has(id) ? meetingSummaryNotices.get(id)
    : active && !isCloud ? ""
    : processing || (importBusy && !isCloud) ? "Wait for transcription to finish."
    : modelsBusy && !isCloud ? "Wait for the model operation to finish."
    : !summary.available ? "Choose a provider in Meeting notes settings."
    : !summary.ready ? setup
    : meeting.summaryStale || (meeting.summary && dirty) ? "Your notes or transcript changed. Re-enhance to include the latest details."
    : !selected.segments.length && !meetingNotes().trim() && !meeting.summary ? "Add notes or record a transcript to enhance."
    : "";
  const statusNode = $("#meeting-summary-status");
  if (statusNode.textContent !== summaryStatus) statusNode.textContent = summaryStatus;
  $("#meeting-summary-setup").hidden = !needsSetup;
  $("#manage-meeting-usage").hidden = !usingChatGPT || !summary.usageLimited;
  $("#manage-meeting-usage").classList.toggle("primary", !!summary.usageLimited);
  const download = $("#download-meeting-model");
  download.hidden = !!summary.provider || !summary.available || !summary.modelId;
  download.disabled = !!state.modelInventory.busy || active || anyBusy;
  download.textContent = downloading ? "Downloading…" : "Download notes model";
  $("#cancel-meeting-summary").hidden = !currentBusy || !summary.busy;
  const previewing = previewingMeetingNotes.has(id);
  $("#your-notes-panel").hidden = tab !== "notes";
  $("#your-notes-panel").tabIndex = previewing ? 0 : -1;
  $("#enhanced-notes-panel").hidden = tab !== "enhanced";
  $("#enhanced-notes-panel").tabIndex = editing ? -1 : 0;
  for (const [value, selector] of [["notes", "#your-notes-tab"], ["enhanced", "#enhanced-notes-tab"]]) {
    $(selector).setAttribute("aria-selected", String(value === tab));
    $(selector).tabIndex = value === tab ? 0 : -1;
  }
  $("#enhanced-notes-tab").textContent = currentBusy ? "Enhanced notes · live" : enhancedDirty ? "Enhanced notes · unsaved" : enhancedNotesReady.has(id) ? "Enhanced notes · ready" : "Enhanced notes";
  const originalPreview = $("#meeting-notes-preview");
  notes.hidden = previewing;
  originalPreview.hidden = !previewing;
  $("#preview-meeting-notes").hidden = tab !== "notes";
  $("#preview-meeting-notes").textContent = previewing ? "Edit Markdown" : "Preview Markdown";
  $("#preview-meeting-notes").disabled = !previewing && !meetingNotes().trim();
  if (tab === "notes" && previewing) showNotebookPreview(originalPreview, meetingNotes(), "Write some notes to preview them here.");
  $("#edit-enhanced-notes").hidden = tab !== "enhanced" || editing || !meeting.summary;
  $("#edit-enhanced-notes").disabled = currentBusy || reverting || !meeting.summary;
  $("#preview-enhanced-notes").hidden = !editing;
  $("#discard-enhanced-notes").hidden = !enhancedDirty;
  $("#discard-enhanced-notes").disabled = enhancedSaving || currentBusy;
  enhanced.hidden = !editing;
  enhanced.disabled = currentBusy || reverting;
  const summaryNode = $("#meeting-summary");
  summaryNode.hidden = editing;
  if (tab === "enhanced" && !editing) {
    const preview = streaming ? summary.preview || "" : "";
    showNotebookPreview(summaryNode, currentBusy ? preview : enhancedMeetingNotes(), currentBusy
      ? "Waiting for the first notes…"
      : "Your enhanced notes will appear here.", currentBusy || reverting);
  }
  const canShare = notebookCanShare(id);
  for (const selector of ["#copy-meeting", "#copy-meeting-rich", "#export-meeting",
    "#copy-meeting-action", "#export-meeting-action"]) {
    $(selector).disabled = !canShare;
  }
  const retry = $("#retry-save-notes"), enhancedTab = tab === "enhanced";
  retry.hidden = !(enhancedTab ? enhancedSaveErrors : meetingSaveErrors).has(id);
  retry.disabled = enhancedTab ? enhancedSaving || currentBusy : saving;
  $("#insert-timestamp").hidden = !active || state.live.sessionId !== id || (enhancedTab ? !editing : previewing);
  syncNotebookVersions(currentBusy || enhancedSaving || enhancedDirty);
  syncMeetingCitations(enhancedTab && !currentBusy ? meeting.evidence || [] : []);
  syncAskPanel();
  syncFooterMenus();
}

function notebookHTML() {
  return `<section id="notebook-pane" class="meeting-notebook" aria-label="Meeting notes">
    <div class="notebook-toolbar">
      <div class="notebook-tabs" role="tablist" aria-label="Notes version">
        <button id="your-notes-tab" role="tab" aria-controls="your-notes-panel">Your notes</button>
        <button id="enhanced-notes-tab" role="tab" aria-controls="enhanced-notes-panel">Enhanced notes</button>
      </div>
      <div class="notebook-toolbar-actions">
        <button id="preview-meeting-notes">Preview Markdown</button>
        <button id="edit-enhanced-notes" hidden>Edit enhanced notes</button>
        <select id="notebook-template-select" aria-label="Meeting template"></select>
        <select id="notebook-version-select" aria-label="Enhanced notes version" hidden></select>
        <button id="summarize-meeting" class="primary">Enhance notes</button>
      </div>
    </div>
    <div class="enhancement-feedback">
      <p id="meeting-summary-status" class="meeting-status" role="status"></p>
      <div class="meeting-setup" id="meeting-summary-setup" hidden>
        <button id="download-meeting-model">Download notes model</button><button id="manage-meeting-usage" hidden>Manage usage</button><button id="meeting-model-settings" class="text-button">Meeting notes settings</button>
      </div>
      <button id="cancel-meeting-summary" hidden>Cancel enhancement</button>
    </div>
    <div id="your-notes-panel" class="notebook-canvas" role="tabpanel" aria-labelledby="your-notes-tab">
      <textarea id="meeting-notes" aria-label="Your meeting notes" aria-describedby="meeting-notes-status" placeholder="Write your notes…"></textarea>
      <div id="meeting-notes-preview" class="meeting-summary" hidden></div>
      <p id="meeting-notes-status" class="meeting-status" role="status"></p>
    </div>
    <div id="enhanced-notes-panel" class="notebook-canvas" role="tabpanel" aria-labelledby="enhanced-notes-tab" hidden>
      <div id="meeting-citations" class="citations-bar" aria-label="Transcript citations" hidden></div>
      <div id="meeting-summary" class="meeting-summary"></div>
      <textarea id="enhanced-meeting-notes" aria-label="Edit enhanced meeting notes" aria-describedby="enhanced-notes-status" hidden></textarea>
      <div class="enhanced-note-actions">
        <p id="enhanced-notes-status" class="meeting-status" role="status"></p>
        <button id="preview-enhanced-notes" hidden>Preview Markdown</button><button id="discard-enhanced-notes" hidden>Discard edits</button>
      </div>
    </div>
    <div class="editor-mini-bar">
      <button id="insert-timestamp" hidden>${icon("clock")} Insert timestamp</button><button id="retry-save-notes" hidden>Retry save</button>
    </div>
    <details id="ask-meeting-panel" class="ask-panel">
      <summary>${icon("sparkle")}<span>Ask Tala</span></summary>
      <div class="ask-recipes">${state.askRecipes.map((recipe) =>
        `<button type="button" class="ask-recipe-chip" data-ask-recipe="${escape(recipe.id)}" title="${escape(recipe.description)}">${escape(recipe.label)}</button>`).join("")}</div>
      <form class="ask-input-row" id="ask-meeting-form">
        <input id="ask-meeting-input" aria-label="Question about this meeting" placeholder="Ask about this meeting">
        <button id="ask-meeting-submit" type="submit">Ask</button><button id="ask-meeting-cancel" type="button" hidden>Cancel</button>
      </form>
      <p id="ask-meeting-status" role="status" hidden></p>
      <div id="ask-meeting-output" class="meeting-summary" hidden></div>
      <button id="copy-ask-answer" hidden>Copy answer</button>
    </details>
  </section>`;
}
function bindMeetingWorkspace() {
  const id = selected.id;
  const notes = $("#meeting-notes"), enhanced = $("#enhanced-meeting-notes");
  for (const [editor, isEnhanced] of [[notes, false], [enhanced, true]]) {
    editor.oninput = (event) => updateMeetingDraft(id, event.target.value, isEnhanced);
    editor.onkeydown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        return saveNotebookDraft(id, isEnhanced).catch(() => {});
      } else {
        handleOutlinerKeydown(event, editor);
      }
    };
  }
  for (const [tab, selector] of [["notes", "#your-notes-tab"], ["enhanced", "#enhanced-notes-tab"]]) {
    $(selector).onclick = () => selectNotebookTab(tab);
    $(selector).onkeydown = (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? "notes" : event.key === "End" ? "enhanced" : tab === "notes" ? "enhanced" : "notes";
      selectNotebookTab(next);
      $(next === "notes" ? "#your-notes-tab" : "#enhanced-notes-tab").focus();
    };
  }
  $("#retry-save-notes").onclick = () => saveNotebookDraft(id, notebookTab(id) === "enhanced").catch(() => {});
  $("#insert-timestamp").onclick = () => insertNotebookTimestamp(notebookTab(id) === "enhanced" ? enhanced : notes);
  $("#preview-meeting-notes").onclick = () => {
    const editing = previewingMeetingNotes.delete(id);
    if (!editing) previewingMeetingNotes.add(id);
    syncMeetingWorkspace();
    if (editing) notes.focus();
  };
  $("#meeting-notes-preview").onclick = (event) => toggleNotebookTask(event, false);
  $("#meeting-summary").onclick = (event) => toggleNotebookTask(event, true);
  $("#edit-enhanced-notes").onclick = () => {
    editingEnhancedNotes.add(id);
    syncMeetingWorkspace();
    enhanced.focus();
  };
  $("#preview-enhanced-notes").onclick = () => {
    editingEnhancedNotes.delete(id);
    syncMeetingWorkspace();
    $("#edit-enhanced-notes").focus();
  };
  $("#discard-enhanced-notes").onclick = () => {
    if (!window.confirm("Discard your unsaved enhanced edits?")) return;
    clearNotebookSaveTimer(id, true);
    enhancedSaveErrors.delete(id);
    enhancedMeetingDrafts.delete(id);
    persistEnhancedMeetingDrafts();
    editingEnhancedNotes.delete(id);
    syncMeetingWorkspace();
  };
  $("#summarize-meeting").onclick = summarizeMeeting;
  $("#cancel-meeting-summary").onclick = async (event) => {
    const button = event?.currentTarget || $("#cancel-meeting-summary");
    button.disabled = true;
    try {
      await rpc("cancelMeetingSummary", id);
      meetingSummaryNotices.set(id, "Enhancement canceled. Your notes and transcript are saved.");
    } catch (e) { error(e); }
    finally { button.disabled = false; syncMeetingWorkspace(); }
  };
  $("#download-meeting-model").onclick = async () => {
    const modelId = state.meetingSummary.modelId;
    if (!modelId) return;
    await changeInstalledModel($("#download-meeting-model"), "downloadModel", modelId);
    syncMeetingWorkspace();
  };
  $("#meeting-model-settings").onclick = openMeetingSettings;
  $("#manage-meeting-usage").onclick = () => action("manageChatGPTUsage");
  $("#notebook-template-select").onchange = (event) => notebookTemplates.set(id, event.target.value);
  $("#notebook-version-select").onchange = revertNotebookVersion;
  $("#meeting-citations").onclick = (event) => {
    const chip = event.target.closest?.("[data-cite-segment]");
    if (!chip) return;
    if (!transcriptIsVisible()) setSessionViewMode("split");
    highlightTranscriptSegment(chip.dataset.citeSegment, chip.dataset.citeStart);
  };
  for (const [selector, operation] of [
    ["#copy-meeting-rich", "copyRich"], ["#copy-meeting-action", "copyRich"], ["#copy-meeting", "copy"],
    ["#export-meeting", "export"], ["#export-meeting-action", "export"],
  ]) $(selector).onclick = () => {
    closeFooterMenus(false);
    return shareNotebook(id, operation);
  };
  bindAskPanel(id);
  if (meetingDrafts.has(id) && !meetingSaveErrors.has(id)) queueNotebookSave(id, false);
  if (enhancedMeetingDrafts.has(id) && !enhancedSaveErrors.has(id)) {
    if (notebookTab(id) === "enhanced") editingEnhancedNotes.add(id);
    queueNotebookSave(id, true);
  }
  syncMeetingWorkspace();
}

const notebookSaves = [
  { drafts: meetingDrafts, timers: meetingNotesAutosaveTimers, errors: meetingSaveErrors, pending: savingMeetingNotes,
    persist: persistMeetingDrafts, action: "saveMeetingNotes", field: "notes", savedField: "notes" },
  { drafts: enhancedMeetingDrafts, timers: enhancedNotesAutosaveTimers, errors: enhancedSaveErrors, pending: savingEnhancedNotes,
    persist: persistEnhancedMeetingDrafts, action: "saveEnhancedNotes", field: "text", savedField: "summary" },
];
function notebookSaveState(enhanced) {
  return notebookSaves[Number(enhanced)];
}
function noteSaveStatus(id, enhanced) {
  const { drafts, timers, errors, pending, savedField } = notebookSaveState(enhanced);
  if (errors.has(id)) return errors.get(id);
  if (timers.has(id) || pending.has(id) || drafts.has(id)) return "Saving…";
  return selected?.meeting?.[savedField] ? "Saved" : "";
}
function clearNotebookSaveTimer(id, enhanced) {
  const { timers } = notebookSaveState(enhanced);
  clearTimeout(timers.get(id));
  timers.delete(id);
}
function queueNotebookSave(id, enhanced) {
  const { timers } = notebookSaveState(enhanced);
  clearNotebookSaveTimer(id, enhanced);
  timers.set(id, setTimeout(() => {
    timers.delete(id);
    saveNotebookDraft(id, enhanced).catch(() => {});
  }, 600));
}
function updateMeetingDraft(id, text, enhanced) {
  const { drafts, errors, persist } = notebookSaveState(enhanced);
  drafts.set(id, text);
  errors.delete(id);
  persist();
  queueNotebookSave(id, enhanced);
  syncMeetingWorkspace();
}
function clearNotebookDrafts(id) {
  for (const enhanced of [false, true]) {
    const { drafts, errors, persist } = notebookSaveState(enhanced);
    clearNotebookSaveTimer(id, enhanced);
    errors.delete(id);
    if (drafts.delete(id)) persist();
  }
  previewingMeetingNotes.delete(id);
  editingEnhancedNotes.delete(id);
}
async function saveNotebookDraft(id, enhanced) {
  const { drafts, errors, pending, persist, action, field, savedField } = notebookSaveState(enhanced);
  clearNotebookSaveTimer(id, enhanced);
  while (pending.has(id)) {
    await pending.get(id).catch(() => {});
  }
  if (!drafts.has(id)) return selected?.id === id ? selected.meeting : undefined;
  const before = selected?.id === id ? selected.meeting : undefined;
  const text = drafts.get(id);
  if (selected?.id === id && text === (before?.[savedField] || "")) {
    drafts.delete(id);
    errors.delete(id);
    persist();
    syncMeetingWorkspace();
    return before;
  }
  errors.delete(id);
  const request = (async () => {
    try {
      const meeting = await rpc(action, { id, [field]: text });
      if (drafts.get(id) === text) {
        drafts.delete(id);
        clearNotebookSaveTimer(id, enhanced);
        persist();
      }
      applyMeeting(id, meeting || { ...before, [savedField]: text });
      return meeting;
    } catch (e) {
      errors.set(id, e.message);
      throw e;
    } finally {
      pending.delete(id);
      if (selected?.id === id) syncMeetingWorkspace();
    }
  })();
  pending.set(id, request);
  if (selected?.id === id) syncMeetingWorkspace();
  return request;
}
function saveMeetingNotes() {
  return selected && saveNotebookDraft(selected.id, false);
}
async function shareNotebook(id, operation) {
  const enhanced = notebookTab(id) === "enhanced";
  try {
    await saveNotebookDraft(id, enhanced);
    if (selected?.id !== id) return;
    if (enhanced ? enhancedNotesDirty() : meetingNotesDirty()) throw Error("Wait for the latest edits to save, then try again.");
    const source = enhanced ? enhancedMeetingNotes() : meetingNotes();
    if (operation === "copyRich") {
      await rpc(operation, {
        html: notebookMarkdown.render(source),
        plain: source,
        toast: enhanced ? "Enhanced notes copied" : "Notes copied",
      });
    } else {
      await rpc(operation, { id, format: "md", mode: enhanced ? "meeting" : "meeting-original" });
    }
  } catch (e) { error(e); }
}

function replaceNotebookSelection(editor, text, start, end, selectionStart, selectionEnd = selectionStart) {
  editor.value = editor.value.slice(0, start) + text + editor.value.slice(end);
  editor.setSelectionRange?.(selectionStart, selectionEnd);
  editor.oninput?.({ target: editor });
}
function notebookTimestamp(time) {
  const seconds = Math.max(0, Math.floor(time || 0));
  return `[${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}]`;
}
function insertNotebookTimestamp(editor) {
  const live = state.live.active && state.live.sessionId === selected?.id;
  const stamp = notebookTimestamp(live ? liveElapsed() + (selected.duration || 0) : 0) + " ";
  const start = editor.selectionStart ?? editor.value.length;
  const end = editor.selectionEnd ?? start;
  editor.focus();
  replaceNotebookSelection(editor, stamp, start, end, start + stamp.length);
}
function handleOutlinerKeydown(event, editor = event.currentTarget || event.target) {
  if (event.isComposing) return;
  const modified = event.metaKey || event.ctrlKey;
  if (modified && event.key.toLowerCase() === "t") {
    event.preventDefault();
    insertNotebookTimestamp(editor);
    return;
  }
  if (modified || event.altKey || (event.key !== "Tab" && event.key !== "Enter")) return;
  const text = editor.value, start = editor.selectionStart ?? 0, end = editor.selectionEnd ?? start;
  const lineStart = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  if (event.key === "Tab") {
    event.preventDefault();
    const nextLine = text.indexOf("\n", end > start && text[end - 1] === "\n" ? end - 1 : end);
    const lineEnd = nextLine < 0 ? text.length : nextLine;
    const block = text.slice(lineStart, lineEnd);
    const lines = block.split("\n");
    const indentation = lines.map((line) => event.shiftKey ? /^ {1,2}|^\t/.exec(line)?.[0] || "" : "  ");
    const replacement = lines.map((line, index) => event.shiftKey ? line.slice(indentation[index].length) : indentation[index] + line).join("\n");
    const shift = indentation[0].length;
    const nextStart = event.shiftKey ? Math.max(lineStart, start - shift) : start + shift;
    let nextEnd = Math.min(end, lineEnd) + replacement.length - block.length;
    if (end > lineEnd) nextEnd++;
    replaceNotebookSelection(editor, replacement, lineStart, lineEnd, nextStart, Math.max(nextStart, nextEnd));
    return;
  }
  const lineEnd = text.indexOf("\n", start);
  const line = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
  const item = /^([ \t]*)([-*]|\d+[.)])([ \t]+)(\[[ xX]\](?:[ \t]+|$))?(.*)$/.exec(line);
  if (!item || end > lineStart + line.length || start < lineStart + line.length - item[5].length) return;
  event.preventDefault();
  if (!item[5].trim()) {
    replaceNotebookSelection(editor, item[1], lineStart, lineStart + line.length, lineStart + item[1].length);
    return;
  }
  const bullet = item[2].replace(/^\d+/, (n) => String(Number(n) + 1).padStart(n.length, "0"));
  const prefix = "\n" + item[1] + bullet + item[3] + (item[4]?.replace(/[xX]/, " ") || "");
  replaceNotebookSelection(editor, prefix, start, end, start + prefix.length);
}
function toggleNotebookTask(event, enhanced) {
  const checkbox = event.target;
  if (!checkbox.matches?.('input[type="checkbox"][data-task-index]')) return openNotebookLink(event);
  if (!selected) return;
  const { id } = selected;
  const source = enhanced ? enhancedMeetingNotes() : meetingNotes();
  const env = {};
  notebookMarkdown.parse(source, env);
  const task = env.taskLocations[Number(checkbox.dataset.taskIndex)];
  if (!task) return;
  const lines = source.split(/(\r\n|\r|\n)/), line = task.line * 2;
  const text = lines[line], column = task.column;
  lines[line] = text.slice(0, column) + (text[column] === " " ? "x" : " ") + text.slice(column + 1);
  updateMeetingDraft(id, lines.join(""), enhanced);
  const preview = enhanced ? $("#meeting-summary") : $("#meeting-notes-preview");
  preview.querySelector?.(`[data-task-index="${checkbox.dataset.taskIndex}"]`)?.focus();
  saveNotebookDraft(id, enhanced).catch(() => {});
}

const notebookTemplates = new Map(), revertingNotebookVersions = new Set();
function syncNotebookVersions(busy) {
  const { id, meeting } = selected;
  const template = $("#notebook-template-select"), version = $("#notebook-version-select");
  const templateOptions = '<option value="">Use settings default</option>' + state.meetingTemplates.map(({ id, name }) =>
    `<option value="${escape(id)}">${escape(name)}</option>`).join("");
  if (template.dataset.options !== templateOptions) {
    template.innerHTML = templateOptions;
    template.dataset.options = templateOptions;
  }
  const candidate = notebookTemplates.get(id) ?? meeting?.templateId;
  const defaultTemplate = state.meetingTemplates.find((t) => t.id === "topic-refined")?.id || "";
  template.value = candidate === "" || state.meetingTemplates.some((t) => t.id === candidate) ? candidate : defaultTemplate;
  template.hidden = state.meetingTemplates.length === 0;
  template.disabled = generatingMeetingSummaries.has(id) || revertingNotebookVersions.has(id);

  const history = meeting?.history || [];
  version.hidden = !history.length;
  const versionOptions = '<option value="">Current version</option>' + history.map((entry, index) =>
    `<option value="${index}">${entry.updated ? date(entry.updated) + " · " : ""}Version ${history.length - index}</option>`).join("");
  if (version.dataset.options !== versionOptions) {
    version.innerHTML = versionOptions;
    version.dataset.options = versionOptions;
  }
  version.disabled = busy || revertingNotebookVersions.has(id);
}
async function revertNotebookVersion(event) {
  const { id } = selected;
  const value = event.target.value;
  event.target.value = "";
  if (value === "" || event.target.disabled || revertingNotebookVersions.has(id)) return;
  revertingNotebookVersions.add(id);
  syncMeetingWorkspace();
  try {
    const meeting = await rpc("revertMeetingSummary", { id, index: Number(value) });
    applyMeeting(id, meeting);
    notebookTemplates.delete(id);
    editingEnhancedNotes.delete(id);
    if (selected?.id === id) selectNotebookTab("enhanced");
  } catch (e) {
    error(e);
  } finally {
    revertingNotebookVersions.delete(id);
    syncMeetingWorkspace();
  }
}
function syncMeetingCitations(evidence) {
  const target = $("#meeting-citations");
  const seen = new Set(), citations = [];
  for (const item of evidence) {
    const { segmentId = "", start } = item;
    if (!segmentId && start == null) continue;
    const key = segmentId || String(start);
    if (seen.has(key)) continue;
    seen.add(key);
    const quote = item.quote || item.text || "";
    const snippet = quote.length > 72 ? quote.slice(0, 69).trimEnd() + "…" : quote;
    citations.push(`<button class="citation-chip" data-cite-segment="${escape(segmentId)}" data-cite-start="${escape(start ?? 0)}" title="${escape(quote)}">${notebookTimestamp(start)} ${escape(snippet)}</button>`);
    if (citations.length === 10) break;
  }
  target.hidden = citations.length === 0;
  const html = citations.join("");
  if (target.dataset.citations !== html) {
    target.innerHTML = html;
    target.dataset.citations = html;
  }
}

const askDrafts = new Map(), askingMeetings = new Set(), cancellingMeetingAsks = new Set();
function bindAskPanel(id) {
  const input = $("#ask-meeting-input");
  input.value = askDrafts.get(id) || "";
  input.oninput = () => {
    askDrafts.set(id, input.value);
    syncAskPanel();
  };
  $("#ask-meeting-form").onsubmit = (event) => {
    event.preventDefault();
    return askMeeting(id, input.value);
  };
  content.querySelectorAll("[data-ask-recipe]").forEach((button) => {
    button.onclick = () => askMeeting(id, input.value, button.dataset.askRecipe);
  });
  $("#ask-meeting-cancel").onclick = async () => {
    if (cancellingMeetingAsks.has(id)) return;
    cancellingMeetingAsks.add(id);
    syncAskPanel();
    try { await rpc("cancelMeetingAsk", id); }
    catch (e) { error(e); }
    finally {
      cancellingMeetingAsks.delete(id);
      syncAskPanel();
    }
  };
  $("#ask-meeting-output").onclick = openNotebookLink;
  $("#copy-ask-answer").onclick = () => {
    const plain = state.meetingAsk[id]?.text || "";
    if (plain) return action("copyRich", {
      html: notebookMarkdown.render(plain, { staticTasks: true }), plain, toast: "Answer copied",
    });
  };
}
async function askMeeting(id, question, recipe = "") {
  question = question.trim();
  if ((!question && !recipe) || askingMeetings.has(id) || state.meetingAsk[id]?.busy) return;
  const { provider = "", modelId, account = "", providerName } = state.meetingSummary;
  if (provider && !state.settings.skipCloudConfirm && !window.confirm(
    `Ask ${providerName || provider}? Tala will send this meeting’s notes, transcript text, and your question.`,
  )) return;
  askingMeetings.add(id);
  state.meetingAsk[id] = {};
  syncAskPanel();
  try {
    await saveNotebookDraft(id, false);
    const text = await rpc("askMeeting", { sessionId: id, question, recipe, provider, model: provider ? modelId || "" : "", account });
    state.meetingAsk[id] = { text: text ?? state.meetingAsk[id]?.text };
  } catch (e) {
    state.meetingAsk[id] = { error: /cancel+ed/i.test(e.message) ? "Question canceled." : e.message };
  } finally {
    askingMeetings.delete(id);
    syncAskPanel();
  }
}
function syncAskPanel() {
  if (view !== "session" || !selected || !$("#ask-meeting-panel")) return;
  const { id } = selected, result = state.meetingAsk[id] || {};
  const busy = !!result.busy || askingMeetings.has(id);
  const input = $("#ask-meeting-input");
  const canAsk = !!(meetingNotes().trim() || selected.segments?.length);
  input.disabled = busy;
  $("#ask-meeting-submit").disabled = busy || !canAsk || !input.value.trim();
  content.querySelectorAll("[data-ask-recipe]").forEach((button) => { button.disabled = busy || !canAsk; });
  const cancel = $("#ask-meeting-cancel");
  cancel.hidden = !busy;
  cancel.disabled = cancellingMeetingAsks.has(id) || (!result.busy && askingMeetings.has(id));
  const status = $("#ask-meeting-status");
  status.textContent = result.error || (busy && !result.text ? "Thinking…" : "");
  status.hidden = !status.textContent;
  const output = $("#ask-meeting-output");
  output.hidden = !result.text;
  showNotebookPreview(output, result.text || "", "", true);
  $("#copy-ask-answer").hidden = busy || !result.text;
}
