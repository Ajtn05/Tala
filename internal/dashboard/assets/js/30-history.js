function normalizedHistoryGroup(group = historyGroup) {
  if (group === "month" || group === "day") return "date";
  return ["none", "date", "type", "tag"].includes(group) ? group : "none";
}
function syncHomeSessionControls() {
  if (view !== "new") return;
  const folderSelect = $("#history-folder");
  if (folderSelect) {
    const folders = [...new Set(state.sessions.map((session) => session.folder).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    if (!folders.includes(historyFolder)) historyFolder = "";
    folderSelect.innerHTML = `<option value="">All folders</option>` +
      folders.map((folder) => `<option value="${escape(folder)}">${escape(folder)}</option>`).join("");
    folderSelect.value = historyFolder;
  }
  content.querySelectorAll("[data-history-type]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.historyType === historyType));
  });
  const sortSelect = $("#history-sort");
  if (sortSelect) sortSelect.value = historySort;
  const groupSelect = $("#history-group");
  const normalized = normalizedHistoryGroup(historyGroup);
  if (groupSelect) groupSelect.value = normalized;
  const groupWrap = $("#history-group-wrap");
  if (groupWrap) groupWrap.dataset.active = String(normalized !== "none");
}
function bindHomeSessions() {
  const folderSelect = $("#history-folder");
  if (folderSelect) {
    folderSelect.onchange = (e) => {
      historyFolder = e.target.value;
      filterHistory();
    };
  }
  content.querySelectorAll("[data-history-type]").forEach((button) => {
    button.onclick = () => {
      historyType = button.dataset.historyType;
      content.querySelectorAll("[data-history-type]").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      filterHistory();
    };
  });
  const queryInput = $("#history-query");
  if (queryInput) {
    queryInput.oninput = (e) => {
      historyQuery = e.target.value;
      historyGeneration++;
      clearTimeout(bindHomeSessions.timer);
      bindHomeSessions.timer = setTimeout(filterHistory, 180);
    };
  }
  const sortSelect = $("#history-sort");
  if (sortSelect) {
    sortSelect.onchange = (e) => {
      historySort = e.target.value;
      storage.setItem("historySort", historySort);
      filterHistory();
    };
  }
  const groupSelect = $("#history-group");
  if (groupSelect) {
    groupSelect.onchange = (e) => {
      historyGroup = e.target.value;
      storage.setItem("historyGroup", historyGroup);
      const wrap = $("#history-group-wrap");
      if (wrap) wrap.dataset.active = String(historyGroup !== "none");
      filterHistory();
    };
  }
}
function renderHistory() {
  if (view !== "new") navigate("new");
  else renderHomeSessions();
}
function organizeSessions(items, sort, group) {
  const byDate = (a, b) => new Date(a.created) - new Date(b.created);
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });
  const compare = {
    newest: (a, b) => byDate(b, a), oldest: byDate, title: byTitle,
    "title-desc": (a, b) => byTitle(b, a),
    longest: (a, b) => (b.duration || 0) - (a.duration || 0),
    shortest: (a, b) => (a.duration || 0) - (b.duration || 0),
  }[sort] || ((a, b) => byDate(b, a));
  const sorted = [...items].sort((a, b) => compare(a, b) || byDate(b, a) || byTitle(a, b));
  const groups = new Map();
  const calendarGroup = group === "day" || group === "month" || group === "date";
  if (group === "tag") {
    const untagged = [];
    for (const session of sorted) {
      const tags = Array.isArray(session.tags) ? [...new Set(session.tags.map((t) => String(t || "").trim()).filter(Boolean))] : [];
      if (!tags.length) {
        untagged.push(session);
        continue;
      }
      for (const tag of tags) {
        if (!groups.has(tag)) groups.set(tag, { key: tag, title: tag, sessions: [] });
        groups.get(tag).sessions.push(session);
      }
    }
    const result = [...groups.values()].sort((a, b) => a.title.localeCompare(b.title));
    if (untagged.length) result.push({ key: "__untagged__", title: "Untagged", sessions: untagged });
    return result;
  }
  for (const session of sorted) {
    const created = new Date(session.created);
    const key = calendarGroup ? `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, "0")}${group === "day" ? `-${String(created.getDate()).padStart(2, "0")}` : ""}`
      : group === "type" ? label(session.type)
      : group === "status" ? ({ completed: "Completed", processing: "In progress", recording: "Recording", interrupted: "Interrupted", cancelled: "Cancelled", failed: "Failed" }[session.status] || session.status || "Other") : "";
    if (!groups.has(key)) groups.set(key, { key, title: calendarGroup ? created.toLocaleDateString(undefined, { month: "long", ...(group === "day" ? { day: "numeric" } : {}), year: "numeric" }) : key, sessions: [] });
    groups.get(key).sessions.push(session);
  }
  const result = [...groups.values()];
  if (calendarGroup) result.sort((a, b) => sort === "oldest" ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key));
  else if (group === "type" || group === "status") result.sort((a, b) => a.title.localeCompare(b.title));
  return result;
}
async function filterHistory() {
  const generation = ++historyGeneration;
  let items = state.sessions.filter((session) =>
    sessionMatchesType(session, historyType) && (!historyFolder || session.folder === historyFolder));
  const q = historyQuery.trim();
  const hitsById = new Map();
  if (q) {
    try {
      let hits;
      try {
        hits = await rpc("searchRich", q);
      } catch {}
      if (generation !== historyGeneration || view !== "new") return;
      if (!Array.isArray(hits)) hits = await rpc("search", q);
      if (generation !== historyGeneration || view !== "new") return;
      for (const hit of hits || []) {
        const id = typeof hit === "string" ? hit : hit.sessionId;
        if (!hitsById.has(id)) hitsById.set(id, hit);
      }
      items = items.filter((session) => hitsById.has(session.id));
    } catch (e) {
      if (generation !== historyGeneration || view !== "new") return;
      error(e);
      return;
    }
  }
  if (view !== "new" || !$("#history-results")) return;
  const count = $("#sessions-count");
  if (count) count.textContent = items.length ? String(items.length) : "";
  $("#history-results").innerHTML = items.length
    ? organizeSessions(items, historySort, historyGroup).map((g) => `<section class="history-group">${g.title ? `<h3 class="history-group-head"><span>${escape(g.title)}</span><span class="group-count">${g.sessions.length}</span></h3>` : ""}${rows(g.sessions, hitsById)}</section>`).join("")
    : `<div class="collection-empty"><span>${icon("file")}</span><h2>${q || historyFolder || historyType !== "all" ? "No matching sessions" : "No sessions yet"}</h2><p>${q || historyFolder || historyType !== "all" ? "Try another search or filter." : "Start a meeting, record live audio, or import media above."}</p></div>`;
  bindRows();
}
