function setFont(delta) {
  font = Math.max(12, Math.min(28, font + delta));
  $("#transcript").style.setProperty("--transcript-size", font + "px");
  storage.setItem("fontSize", font);
}
function segmentNode(seg) {
  const node = document.createElement("article");
  node.className = "segment";
  node.dataset.id = seg.id;
  node.dataset.start = seg.start;
  const corrected = Object.hasOwn(selected.corrections, seg.id);
  const suggestion = !corrected && selected.suggestions[seg.id];
  node.classList.toggle("corrected", corrected);
  node.innerHTML = `<div class="segment-meta"><span class="source"></span>${seg.untimed ? "" : `<button class="timestamp" title="Seek media to this timestamp">${clock(seg.start)}</button>`}</div><p class="segment-text"></p><div class="segment-tools"><button class="edit-segment">Edit</button>${corrected ? '<button class="restore-segment">Restore original</button>' : ""}<span class="edited">Edited</span></div>`;
  node.querySelector(".source").textContent = seg.source;
  const text = corrected ? selected.corrections[seg.id] : seg.text;
  node.querySelector(".segment-text").textContent = text + " ";
  if (suggestion) {
    const review = document.createElement("div");
    review.className = "segment-suggestion";
    review.innerHTML = '<strong>Review suggestion</strong><span class="suggestion-text"></span><button class="accept-suggestion">Accept</button><button class="dismiss-suggestion">Dismiss</button>';
    review.querySelector(".suggestion-text").textContent = suggestion;
    const id = selected.id;
    const buttons = review.querySelectorAll("button");
    buttons.forEach((button) => {
      button.onclick = async () => {
        buttons.forEach((control) => (control.disabled = true));
        await action("resolveReviewSuggestion", { id, segment: seg.id, accept: button.classList.contains("accept-suggestion") });
        buttons.forEach((control) => (control.disabled = false));
      };
    });
    node.append(review);
  }
  node.tabIndex = 0;
  const seek = node.querySelector(".timestamp");
  if (seek) {
    seek.disabled = !selected.mediaPath;
    seek.title = selected.mediaPath
      ? "Play media at " + clock(seg.start)
      : "Segment start: " + clock(seg.start);
    seek.onclick = () =>
      action("play", { id: selected.id, seconds: seg.start });
  }
  node.querySelector(".edit-segment").onclick = () => editSegment(seg, node);
  const restore = node.querySelector(".restore-segment");
  if (restore)
    restore.onclick = () =>
      action("correct", { id: selected.id, segment: seg.id, text: null });
  return node;
}
function insertSegment(seg, sync = true) {
  const transcript = $("#transcript");
  if (!transcript) return;
  if (sync && transcript.querySelector(`[data-id="${seg.id}"]`)) return;
  $("#transcript-empty")?.remove?.();
  const node = segmentNode(seg);
  if (!sync) {
    transcript.append(node);
    return;
  }
  const next = [...transcript.children].find(
    (n) => Number(n.dataset.start) > seg.start,
  );
  transcript.insertBefore(node, next || null);
  syncSessionTools();
  syncMeetingWorkspace();
  refreshTranscriptSearch(node);
}
function replaceSegment(id) {
  const old = $(`#transcript [data-id="${id}"]`);
  const seg = selected.segments.find((s) => s.id === id);
  if (old && seg) {
    const replacement = segmentNode(seg);
    old.replaceWith(replacement);
    refreshTranscriptSearch(replacement);
  }
  syncReviewBatchBar();
}
function editSegment(seg, node) {
  if (node.querySelector("textarea")) return;
  const text = Object.hasOwn(selected.corrections, seg.id)
    ? selected.corrections[seg.id]
    : seg.text;
  node.innerHTML =
    '<textarea aria-label="Edit transcript segment"></textarea><div class="edit-actions"><button class="primary save-edit">Save correction</button><button class="cancel-edit">Cancel</button></div>';
  node.classList.add("editing");
  refreshTranscriptSearch(node);
  const input = node.querySelector("textarea");
  input.value = text;
  input.focus();
  const id = selected.id;
  node.querySelector(".save-edit").onclick = async () => {
    const button = node.querySelector(".save-edit");
    button.disabled = true;
    try {
      await rpc("correct", { id, segment: seg.id, text: input.value });
      if (selected?.id === id) {
        selected.corrections[seg.id] = input.value;
        replaceSegment(seg.id);
      }
    } catch (e) {
      error(e);
      button.disabled = false;
    }
  };
  node.querySelector(".cancel-edit").onclick = () => replaceSegment(seg.id);
  input.onkeydown = (e) => {
    if (e.key === "Escape") replaceSegment(seg.id);
    if (e.metaKey && e.key === "Enter")
      node.querySelector(".save-edit").click();
  };
}

function transcriptHTML(session) {
  const empty = session.status === "processing" || (state.live.active && session.id === state.live.sessionId)
    ? "Waiting for speech…" : "No transcript segments.";
  return `<section id="transcript-pane" class="meeting-transcript" aria-label="Transcript">
    <div class="viewer-toolbar" role="toolbar" aria-label="Transcript display">
      <select id="display-mode" aria-label="Transcript display"><option value="clean">Text only · paragraphs</option><option value="continuous">Text only · single line</option><option value="timestamps">Timestamps</option><option value="sources">Sources + timestamps</option></select>
      <span class="toolbar-sep" aria-hidden="true"></span>
      <div class="font-controls"><button id="font-less" type="button" aria-label="Decrease font size">A−</button><button id="font-more" type="button" aria-label="Increase font size">A+</button></div>
      <span class="toolbar-sep" aria-hidden="true"></span>
      <label class="viewer-check"><input id="auto-scroll" type="checkbox" ${autoScroll ? "checked" : ""}>Auto-scroll</label>
      <div class="search-box">
        <span class="search-icon" aria-hidden="true">${icon("search")}</span>
        <input id="transcript-search" type="search" placeholder="Find in transcript" aria-label="Find in transcript">
        <span id="search-match-count" role="status"></span>
        <button id="search-prev" type="button" aria-label="Previous match">↑</button><button id="search-next" type="button" aria-label="Next match">↓</button>
      </div>
    </div>
    <div id="review-batch-bar" hidden><span id="review-batch-count"></span><div class="controls">
      <button id="accept-all-suggestions">Accept all</button><button id="dismiss-all-suggestions">Dismiss all</button>
    </div></div>
    <div id="transcript-scroll">
      <div id="transcript" class="transcript ${mode}" style="--transcript-size:${font}px"><div class="transcript-empty" id="transcript-empty">${empty}</div></div>
      <div id="no-matches" class="empty" role="status" hidden>No matching text.</div>
    </div>
  </section>`;
}
const transcriptExportFormats = [
  ["txt", "Plain text (.txt)…"],
  ["md", "Markdown (.md)…"],
  ["srt", "SubRip (.srt)…"],
  ["vtt", "WebVTT (.vtt)…"],
];
let openFooterMenuKind = null;
function footerMenuParts(kind) {
  return {
    button: $(`#footer-${kind}-btn`),
    menu: $(`#footer-${kind}-menu`),
  };
}
function footerMenuItems(menu) {
  if (!menu) return [];
  return [...(menu.querySelectorAll?.('[role="menuitem"]') || [])].filter((item) => {
    const group = item.closest?.(".footer-menu-group");
    return !item.hidden && !item.disabled && !group?.hidden;
  });
}
function openFooterMenu(kind, focusEdge = null) {
  const { button, menu } = footerMenuParts(kind);
  if (!button || !menu || button.disabled || button.getAttribute?.("aria-haspopup") !== "menu") return;
  closeCustomSelect(false);
  const actions = $("#notebook-session-actions[open]");
  if (actions) actions.open = false;
  if (openFooterMenuKind && openFooterMenuKind !== kind) closeFooterMenus(false);
  openFooterMenuKind = kind;
  menu.hidden = false;
  button.setAttribute("aria-expanded", "true");
  if (focusEdge) {
    const items = footerMenuItems(menu);
    const target = focusEdge === "last" ? items[items.length - 1] : items[0];
    target?.focus?.({ preventScroll: true });
  }
}
function closeFooterMenus(restoreFocus = false) {
  if (!openFooterMenuKind) return;
  const { button, menu } = footerMenuParts(openFooterMenuKind);
  openFooterMenuKind = null;
  if (menu) menu.hidden = true;
  if (button && button.getAttribute?.("aria-haspopup") === "menu") button.setAttribute("aria-expanded", "false");
  if (restoreFocus && button && button.isConnected !== false) button.focus?.({ preventScroll: true });
}
function handleFooterMenuKeydown(event) {
  if (openFooterMenuKind) {
    const { menu } = footerMenuParts(openFooterMenuKind);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation?.();
      closeFooterMenus(true);
      return true;
    }
    if (event.key === "Tab") {
      closeFooterMenus(false);
      return false;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const items = footerMenuItems(menu);
      if (!items.length) return true;
      const index = items.indexOf(document.activeElement);
      const next = event.key === "Home" ? 0
        : event.key === "End" ? items.length - 1
        : event.key === "ArrowDown" ? (index < 0 ? 0 : (index + 1) % items.length)
        : (index <= 0 ? items.length - 1 : index - 1);
      items[next]?.focus?.({ preventScroll: true });
      return true;
    }
    return false;
  }
  const target = event.target;
  const kind = target?.id === "footer-copy-btn" ? "copy" : target?.id === "footer-export-btn" ? "export" : null;
  if (kind && !target.disabled && target.getAttribute?.("aria-haspopup") === "menu" &&
      (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    openFooterMenu(kind, event.key === "ArrowUp" ? "last" : "first");
    return true;
  }
  return false;
}
function syncFooterMenus() {
  if (!selected || !$("#footer-copy-btn")) return;
  const current = sessionViewMode(selected);
  const notesHeading = notebookTab(selected.id) === "enhanced" ? "Enhanced notes" : "Your notes";
  const notesAvailable = notebookCanShare(selected.id);
  const transcriptAvailable = (selected.segments?.length || 0) > 0;

  $("#copy-notes-heading").textContent = notesHeading;
  $("#export-notes-heading").textContent = notesHeading;

  const copyNotesGroup = $("#copy-notes-group"), copyTranscriptGroup = $("#copy-transcript-group");
  const exportNotesGroup = $("#export-notes-group"), exportTranscriptGroup = $("#export-transcript-group");
  copyNotesGroup.hidden = current === "transcript";
  copyTranscriptGroup.hidden = current === "notes";
  exportNotesGroup.hidden = current === "transcript";
  exportTranscriptGroup.hidden = current === "notes";

  copyNotesGroup.classList?.toggle("is-disabled", !notesAvailable);
  exportNotesGroup.classList?.toggle("is-disabled", !notesAvailable);
  copyTranscriptGroup.classList?.toggle("is-disabled", !transcriptAvailable);
  exportTranscriptGroup.classList?.toggle("is-disabled", !transcriptAvailable);

  const copyBtn = $("#footer-copy-btn"), exportBtn = $("#footer-export-btn");
  const copyHasMenu = current !== "transcript";
  const exportHasMenu = current !== "notes";

  $("#footer-copy-label").textContent = copyHasMenu ? "Copy" : "Copy transcript";
  $("#footer-copy-chevron").hidden = !copyHasMenu;
  if (copyHasMenu) {
    copyBtn.setAttribute("aria-haspopup", "menu");
    copyBtn.setAttribute("aria-controls", "footer-copy-menu");
    copyBtn.setAttribute("aria-expanded", String(openFooterMenuKind === "copy"));
  } else {
    copyBtn.removeAttribute("aria-haspopup");
    copyBtn.removeAttribute("aria-controls");
    copyBtn.removeAttribute("aria-expanded");
  }
  copyBtn.disabled = current === "notes" ? !notesAvailable
    : current === "transcript" ? !transcriptAvailable
    : (!notesAvailable && !transcriptAvailable);

  $("#footer-export-label").textContent = exportHasMenu ? "Export" : "Export Markdown…";
  $("#footer-export-chevron").hidden = !exportHasMenu;
  if (exportHasMenu) {
    exportBtn.setAttribute("aria-haspopup", "menu");
    exportBtn.setAttribute("aria-controls", "footer-export-menu");
    exportBtn.setAttribute("aria-expanded", String(openFooterMenuKind === "export"));
  } else {
    exportBtn.removeAttribute("aria-haspopup");
    exportBtn.removeAttribute("aria-controls");
    exportBtn.removeAttribute("aria-expanded");
  }
  exportBtn.disabled = current === "notes" ? !notesAvailable
    : current === "transcript" ? !transcriptAvailable
    : (!notesAvailable && !transcriptAvailable);

  if (openFooterMenuKind === "copy" && (!copyHasMenu || copyBtn.disabled)) closeFooterMenus(false);
  if (openFooterMenuKind === "export" && (!exportHasMenu || exportBtn.disabled)) closeFooterMenus(false);
}
function renderSessionFooter() {
  openFooterMenuKind = null;
  const footer = $("#session-tools");
  footer.innerHTML = `<div class="page session-page session-footer-bar">
      <div class="session-footer-actions" role="toolbar" aria-label="Copy and export">
        <div class="footer-menu-wrap" id="footer-copy-wrap">
          <button id="footer-copy-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="footer-copy-menu">
            ${icon("copy")}<span id="footer-copy-label">Copy</span><span class="footer-chevron" id="footer-copy-chevron" aria-hidden="true">${icon("chevronUp")}</span>
          </button>
          <div id="footer-copy-menu" class="footer-menu" role="menu" aria-label="Copy options" hidden>
            <div class="footer-menu-group" id="copy-notes-group">
              <div class="footer-menu-heading" id="copy-notes-heading">Your notes</div>
              <button id="copy-meeting-rich" type="button" role="menuitem">Rich text</button>
              <button id="copy-meeting" type="button" role="menuitem">Markdown</button>
            </div>
            <div class="footer-menu-group" id="copy-transcript-group">
              <div class="footer-menu-heading">Transcript</div>
              <button id="copy-transcript" type="button" role="menuitem">Plain text</button>
            </div>
          </div>
        </div>
        <div class="footer-menu-wrap" id="footer-export-wrap">
          <button id="footer-export-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="footer-export-menu">
            ${icon("file")}<span id="footer-export-label">Export</span><span class="footer-chevron" id="footer-export-chevron" aria-hidden="true">${icon("chevronUp")}</span>
          </button>
          <div id="footer-export-menu" class="footer-menu" role="menu" aria-label="Export options" hidden>
            <div class="footer-menu-group" id="export-notes-group">
              <div class="footer-menu-heading" id="export-notes-heading">Your notes</div>
              <button id="export-meeting" type="button" role="menuitem">Markdown (.md)…</button>
            </div>
            <div class="footer-menu-group" id="export-transcript-group">
              <div class="footer-menu-heading">Transcript</div>
              ${transcriptExportFormats.map(([fmt, text]) =>
                `<button id="export-transcript-${fmt}" type="button" role="menuitem" data-export-format="${fmt}">${text}</button>`).join("")}
            </div>
          </div>
        </div>
      </div>
      <span id="segment-count" class="export-status"></span>
    </div>`;
  footer.hidden = false;
  $("#footer-copy-menu").hidden = $("#footer-export-menu").hidden = true;
}
function bindTranscript(session) {
  if (!$("#footer-copy-btn")) renderSessionFooter();
  $("#display-mode").value = mode;
  $("#display-mode").onchange = (e) => {
    mode = e.target.value;
    storage.setItem("displayMode", mode);
    $("#transcript").className = "transcript " + mode;
  };
  $("#font-less").onclick = () => setFont(-1);
  $("#font-more").onclick = () => setFont(1);
  $("#auto-scroll").onchange = (e) => { autoScroll = e.target.checked; };
  $("#transcript-search").oninput = filterSegments;
  $("#transcript-search").onkeydown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    stepTranscriptSearch(e.shiftKey ? -1 : 1);
  };
  $("#search-prev").onclick = () => stepTranscriptSearch(-1);
  $("#search-next").onclick = () => stepTranscriptSearch(1);
  $("#footer-copy-btn").onclick = () => {
    if ($("#footer-copy-btn").disabled) return;
    if (sessionViewMode(selected) === "transcript") {
      closeFooterMenus(false);
      return action("copy", { id: session.id, format: "txt", mode });
    }
    if (openFooterMenuKind === "copy") closeFooterMenus(false);
    else openFooterMenu("copy");
  };
  $("#footer-export-btn").onclick = () => {
    if ($("#footer-export-btn").disabled) return;
    if (sessionViewMode(selected) === "notes") {
      closeFooterMenus(false);
      return shareNotebook(session.id, "export");
    }
    if (openFooterMenuKind === "export") closeFooterMenus(false);
    else openFooterMenu("export");
  };
  $("#copy-transcript").onclick = () => {
    closeFooterMenus(false);
    return action("copy", { id: session.id, format: "txt", mode });
  };
  for (const [fmt] of transcriptExportFormats) {
    $(`#export-transcript-${fmt}`).onclick = () => {
      closeFooterMenus(false);
      return action("export", { id: session.id, format: fmt, mode });
    };
  }
  $("#accept-all-suggestions").onclick = () => resolveReviewBatch(true);
  $("#dismiss-all-suggestions").onclick = () => resolveReviewBatch(false);
  for (const segment of session.segments) insertSegment(segment, false);
  filterSegments();
  syncReviewBatchBar();
}
function syncSessionTools() {
  if (!selected || !$("#copy-transcript")) return;
  $("#session-tools").hidden = false;
  const count = selected.segments?.length || 0;
  const segments = `${count} segment${count === 1 ? "" : "s"}`;
  const active = state.live.active && selected.id === state.live.sessionId;
  $("#segment-count").textContent = segments;
  $("#copy-transcript").disabled = count === 0;
  for (const [fmt] of transcriptExportFormats) {
    $(`#export-transcript-${fmt}`).disabled = count === 0;
  }
  $("#delete-session").disabled = active || selected.status === "processing";
  $("#delete-session").title = active ? "Stop recording before deleting this session"
    : selected.status === "processing" ? "Cancel processing before deleting this session" : "";
  syncFooterMenus();
}

function markTranscriptMatches(text, pattern) {
  for (const mark of text.querySelectorAll("mark.search-hit")) {
    mark.replaceWith(document.createTextNode(mark.textContent));
  }
  text.normalize?.();
  if (!pattern) return;
  const nodes = [];
  function collect(node) {
    if (node.nodeType === 3) nodes.push(node);
    else for (const child of node.childNodes || []) collect(child);
  }
  collect(text);
  for (const node of nodes) {
    const source = node.nodeValue;
    pattern.lastIndex = 0;
    const matches = [...source.matchAll(pattern)];
    if (!matches.length) continue;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of matches) {
      fragment.append(document.createTextNode(source.slice(offset, match.index)));
      const mark = document.createElement("mark");
      mark.className = "search-hit";
      mark.textContent = match[0];
      fragment.append(mark);
      offset = match.index + match[0].length;
    }
    fragment.append(document.createTextNode(source.slice(offset)));
    node.replaceWith(fragment);
  }
}
function transcriptSearchQuery() {
  return $("#transcript-search")?.value.trim() || "";
}
function transcriptSearchPattern(query) {
  return query ? new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu") : null;
}
function filterSegments() {
  const query = transcriptSearchQuery(), pattern = transcriptSearchPattern(query);
  $("#transcript").querySelectorAll(".segment-text").forEach((text) => markTranscriptMatches(text, pattern));
  collectTranscriptMatches(null, !!query, true);
}
function refreshTranscriptSearch(segment) {
  const query = transcriptSearchQuery();
  if (!query) return;
  const active = transcriptSearchMatches[transcriptSearchIndex];
  const text = segment.querySelector(".segment-text");
  if (text) markTranscriptMatches(text, transcriptSearchPattern(query));
  collectTranscriptMatches(active, true, false);
}
function collectTranscriptMatches(active, searching, scroll) {
  transcriptSearchMatches = [...$("#transcript").querySelectorAll("mark.search-hit")];
  transcriptSearchIndex = transcriptSearchMatches.length ? Math.max(0, transcriptSearchMatches.indexOf(active)) : -1;
  syncTranscriptSearchControls(scroll);
  $("#no-matches").hidden = !searching || transcriptSearchMatches.length > 0;
}
function syncTranscriptSearchControls(scroll = false) {
  const length = transcriptSearchMatches.length;
  const active = transcriptSearchMatches[transcriptSearchIndex];
  transcriptSearchMatches.forEach((mark) => mark.classList.toggle("search-hit-active", mark === active));
  $("#search-match-count").textContent = length ? `${transcriptSearchIndex + 1} / ${length}` : "";
  $("#search-prev").disabled = $("#search-next").disabled = length === 0;
  if (scroll) active?.scrollIntoView?.({ block: "nearest" });
}
function stepTranscriptSearch(delta) {
  const length = transcriptSearchMatches.length;
  if (!length) return;
  transcriptSearchIndex = (transcriptSearchIndex + delta + length) % length;
  syncTranscriptSearchControls(true);
}
let highlightedTranscriptSegment, transcriptHighlightTimer;
function highlightTranscriptSegment(segmentId, start) {
  const segments = [...$("#transcript").querySelectorAll(".segment")];
  const at = Number(start);
  const segment = segments.find((node) => node.dataset.id === segmentId) ||
    (Number.isFinite(at) ? segments.reduce((best, node) =>
      !best || Math.abs(Number(node.dataset.start) - at) < Math.abs(Number(best.dataset.start) - at) ? node : best, null) : null);
  if (!segment) return;
  clearTimeout(transcriptHighlightTimer);
  highlightedTranscriptSegment?.classList.remove("segment-highlight");
  highlightedTranscriptSegment = segment;
  segment.classList.add("segment-highlight");
  segment.scrollIntoView?.({ block: "center" });
  transcriptHighlightTimer = setTimeout(() => {
    segment.classList.remove("segment-highlight");
    highlightedTranscriptSegment = null;
  }, 1600);
}

const applyingReviewBatch = new Set();
function syncReviewBatchBar() {
  const bar = $("#review-batch-bar");
  if (view !== "session" || !bar) return;
  const count = Object.keys(selected?.suggestions || {}).length;
  bar.hidden = count < 2;
  $("#review-batch-count").textContent = `${count} review suggestions`;
  $("#accept-all-suggestions").disabled = $("#dismiss-all-suggestions").disabled = applyingReviewBatch.has(selected.id);
}
async function resolveReviewBatch(accept) {
  const { id, suggestions } = selected;
  if (applyingReviewBatch.has(id)) return;
  applyingReviewBatch.add(id);
  syncReviewBatchBar();
  try {
    for (const segment of Object.keys(suggestions)) {
      if (Object.hasOwn(suggestions, segment)) await action("resolveReviewSuggestion", { id, segment, accept });
    }
  } finally {
    applyingReviewBatch.delete(id);
    syncReviewBatchBar();
  }
}
