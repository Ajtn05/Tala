$("#dismiss-error").onclick = () => ($("#error").hidden = true);
document
  .querySelectorAll("[data-nav]")
  .forEach((b) => (b.onclick = () => navigate(b.dataset.nav === "settings" && view === "settings" ? "new" : b.dataset.nav)));
if ($("#nav-settings")) {
  $("#nav-settings").onclick = () => navigate(view === "settings" ? "new" : "settings");
}
$("#active-recording").onclick = () => openSession(state.live.sessionId);
$("#pin").onclick = async () => {
  try {
    await rpc("top", !pinned);
    pinned = !pinned;
    $("#pin").setAttribute("aria-pressed", String(pinned));
  } catch (e) {
    error(e);
  }
};
// WebKit owns the inner drag destination. Resolve paths natively from its drag
// pasteboard instead of relying on nonstandard browser File.path properties.
let fileDragDepth = 0;
const isFileDrag = (event) => [...(event.dataTransfer?.types || [])].includes("Files");
function clearFileDrag() {
  fileDragDepth = 0;
  document.body.classList.remove("file-drag");
}
document.addEventListener("dragenter", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  fileDragDepth++;
  document.body.classList.add("file-drag");
});
document.addEventListener("dragover", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
document.addEventListener("dragleave", (event) => {
  if (isFileDrag(event) && --fileDragDepth <= 0) clearFileDrag();
});
document.addEventListener("drop", (event) => {
  const fileDrop = isFileDrag(event);
  clearFileDrag();
  if (!fileDrop) return;
  event.preventDefault();
  action("droppedFiles");
});
window.addEventListener("blur", () => {
  clearFileDrag();
  closeCustomSelect(false);
  closeFooterMenus(false);
});
window.addEventListener("resize", () => {
  closeCustomSelect(false);
  closeFooterMenus(false);
});
document.addEventListener("mousedown", (event) => {
  if (event.button && event.button !== 0) return;
  if (customSelectMenu && !customSelectMenu.hidden && customSelectMenu.contains?.(event.target)) return;
  const select = findCustomSelect(event.target);
  if (select && !select.disabled) {
    event.preventDefault();
    select.focus?.({ preventScroll: true });
    if (activeSelect === select) closeCustomSelect(false);
    else openCustomSelect(select);
    return;
  }
  if (activeSelect) closeCustomSelect(false);
});
document.addEventListener("scroll", (event) => {
  if (activeSelect && (!customSelectMenu || !customSelectMenu.contains?.(event.target))) closeCustomSelect(false);
}, true);
document.addEventListener("pointerdown", (event) => {
  const actions = $("#notebook-session-actions[open]");
  if (actions && !actions.contains(event.target)) actions.open = false;
  if (openFooterMenuKind) {
    const wrap = $(`#footer-${openFooterMenuKind}-wrap`);
    if (wrap && !wrap.contains(event.target)) closeFooterMenus(false);
  }
});
document.addEventListener("keydown", (e) => {
  if ($("#walkthrough")?.open) return;
  if (handleCustomSelectKeydown(e)) return;
  if (handleFooterMenuKeydown(e)) return;
  if (e.metaKey && e.key.toLowerCase() === "n") {
    e.preventDefault();
    navigate("new");
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
    e.preventDefault();
    if (view === "session") {
      if (!transcriptIsVisible()) setSessionViewMode("split");
      $("#transcript-search").focus();
    }
    else {
      if (view !== "new") navigate("new");
      $("#history-query")?.focus();
    }
  }
  if (e.key === "Escape") {
    const actions = $("#notebook-session-actions");
    if (actions?.open) closeNotebookActions(actions);
    if (queueExpanded) {
      queueExpanded = false;
      renderQueueDock();
    }
    $("#error").hidden = true;
  }
});
setInterval(() => {
  if (!state.live.active) return;
  for (const selector of ["#live-clock", "#home-live-clock"]) {
    const timer = $(selector);
    if (timer) timer.textContent = clock(liveElapsed());
  }
  syncActiveRecording();
}, 1000);

function showFirstRunWalkthrough(snapshot) {
  const dialog = $("#walkthrough");
  if (view !== "new" || files.length || state.live.active || !snapshot ||
      snapshot.hasSavedSettings || snapshot.sessions?.length || snapshot.jobs?.length ||
      Object.keys(preferences).length || typeof dialog?.showModal !== "function" || dialog.open) return;

  const steps = [
    ["mic", "Record or take meeting notes", "Start a transcript, open a blank meeting note, or take notes while recording."],
    ["import", "Import audio or video", "Choose a file, paste a link, or drop media onto Tala."],
    ["file", "Find your work", "Search, filter, and group all of your transcripts and meeting notes right from Home."],
  ];
  const previousFocus = document.activeElement;
  const heading = $("#walkthrough-step-title");
  const skip = $("#walkthrough-skip");
  const back = $("#walkthrough-back");
  const next = $("#walkthrough-next");
  let step = 0;

  const isLast = () => step === steps.length - 1;
  function renderStep() {
    const [symbol, title, copy] = steps[step];
    $("#walkthrough-icon").innerHTML = icon(symbol);
    $("#walkthrough-progress").textContent = `Step ${step + 1} of ${steps.length}`;
    heading.textContent = title;
    $("#walkthrough-step-copy").textContent = copy;
    back.hidden = step === 0;
    next.textContent = isLast() ? "Get started" : "Next";
  }
  function finish(outcome) {
    storage.setItem("walkthrough", outcome);
    dialog.close();
    const focus = previousFocus?.isConnected && previousFocus !== document.body ? previousFocus : content;
    focus.focus({ preventScroll: true });
  }

  skip.onclick = () => finish("skipped");
  dialog.oncancel = (e) => {
    e.preventDefault();
    finish("skipped");
  };
  dialog.onkeydown = (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    // Keep these controls reachable when macOS skips buttons during Tab traversal.
    const controls = back.hidden ? [skip, next] : [skip, back, next];
    if (e.shiftKey) controls.reverse();
    const index = controls.indexOf(document.activeElement);
    controls[(index + 1) % controls.length].focus();
  };
  back.onclick = () => {
    step--;
    renderStep();
    heading.focus();
  };
  next.onclick = () => {
    if (isLast()) {
      finish("completed");
      return;
    }
    step++;
    renderStep();
    heading.focus();
  };

  renderStep();
  dialog.showModal();
  heading.focus();
}

syncNavigation();
render();
if (window.webkit?.messageHandlers?.tala)
  rpc("snapshot").then((snapshot) => {
    applySnapshot(snapshot);
    showFirstRunWalkthrough(snapshot);
  }).catch(error);
