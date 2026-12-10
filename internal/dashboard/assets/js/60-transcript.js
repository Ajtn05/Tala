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
      <div class="font-controls"><button id="font-less" aria-label="Decrease font size">A−</button><button id="font-more" aria-label="Increase font size">A+</button></div>
      <label><input id="auto-scroll" type="checkbox" ${autoScroll ? "checked" : ""}>Auto-scroll</label>
      <div class="search-box">
        <input id="transcript-search" type="search" placeholder="Find in transcript" aria-label="Find in transcript">
        <span id="search-match-count" role="status"></span>
        <button id="search-prev" aria-label="Previous match">↑</button><button id="search-next" aria-label="Next match">↓</button>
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
function bindTranscript(session) {
  const footer = $("#session-tools");
  footer.innerHTML = `<div class="page session-page transcript-drawer-heading" id="notes-transcript-tools">
      <span id="transcript-capture-status" role="status"></span>
      <div class="controls"><button id="open-split-view">${icon("split")} Split view</button><button id="open-transcript-view">View transcript</button></div>
    </div>
    <div class="page session-page transcript-tools" id="transcript-export-tools" role="toolbar" aria-label="Transcript export">
      <span id="segment-count" class="export-status"></span>
      <div class="export-controls"><button id="copy-transcript">Copy transcript</button><label for="export-format">Format</label>
        <select id="export-format"><option value="txt">TXT</option><option value="md">Markdown</option><option value="srt">SRT</option><option value="vtt">VTT</option></select>
        <button id="export-transcript">Export transcript…</button>
      </div>
    </div>`;
  footer.hidden = false;
  $("#open-split-view").onclick = () => setSessionViewMode("split");
  $("#open-transcript-view").onclick = () => setSessionViewMode("transcript");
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
  $("#copy-transcript").onclick = () => action("copy", { id: session.id, format: "txt", mode });
  $("#export-transcript").onclick = () => action("export", { id: session.id, format: $("#export-format").value, mode });
  $("#accept-all-suggestions").onclick = () => resolveReviewBatch(true);
  $("#dismiss-all-suggestions").onclick = () => resolveReviewBatch(false);
  for (const segment of session.segments) insertSegment(segment, false);
  filterSegments();
  syncReviewBatchBar();
}
function syncSessionTools() {
  if (!selected || !$("#copy-transcript")) return;
  const notes = !transcriptIsVisible();
  $("#notes-transcript-tools").hidden = !notes;
  $("#transcript-export-tools").hidden = notes;
  const count = selected.segments?.length || 0;
  const segments = `${count} segment${count === 1 ? "" : "s"}`;
  const active = state.live.active && selected.id === state.live.sessionId;
  $("#transcript-capture-status").textContent = active
    ? `${state.live.paused ? "Paused" : "Capturing transcript"} · ${segments}`
    : selected.status === "processing" ? "Transcription in progress" : segments;
  $("#segment-count").textContent = segments;
  $("#copy-transcript").disabled = $("#export-transcript").disabled = count === 0;
  $("#delete-session").disabled = active || selected.status === "processing";
  $("#delete-session").title = active ? "Stop recording before deleting this session"
    : selected.status === "processing" ? "Cancel processing before deleting this session" : "";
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
