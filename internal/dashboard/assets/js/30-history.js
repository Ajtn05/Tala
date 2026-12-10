function renderHistory() {
  const folders = [...new Set(state.sessions.map((session) => session.folder).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  if (!folders.includes(historyFolder)) historyFolder = "";
  page(`<h1 class="visually-hidden">Session history</h1>
    <section class="collection-panel" aria-label="Session history">
      <div class="history-toolbar">
        <input id="history-query" type="search" class="history-search" placeholder="Search titles and transcripts" aria-label="Search session history" value="${escape(historyQuery)}">
        <label class="filter-control">Sort by<select id="history-sort"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option><option value="title-desc">Title Z–A</option><option value="longest">Longest first</option><option value="shortest">Shortest first</option></select></label>
        <label class="filter-control">Group by<select id="history-group"><option value="none">None</option><option value="day">Day</option><option value="month">Month</option><option value="type">Source</option><option value="status">Status</option></select></label>
      </div>
      <div class="history-filters">
        ${typeFilterButtons("data-history-type", historyType)}
        <label class="filter-control">Folder<select id="history-folder"><option value="">All folders</option>
          ${folders.map((folder) => `<option value="${escape(folder)}">${escape(folder)}</option>`).join("")}</select></label>
      </div>
      <div id="history-results" aria-live="polite"></div>
    </section>`);
  $("#history-folder").value = historyFolder;
  $("#history-folder").onchange = (e) => {
    historyFolder = e.target.value;
    filterHistory();
  };
  content.querySelectorAll("[data-history-type]").forEach((button) => {
    button.onclick = () => {
      historyType = button.dataset.historyType;
      content.querySelectorAll("[data-history-type]").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      filterHistory();
    };
  });
  $("#history-sort").value = historySort;
  $("#history-group").value = historyGroup;
  filterHistory();
  $("#history-query").oninput = (e) => {
    historyQuery = e.target.value;
    historyGeneration++;
    clearTimeout(renderHistory.timer);
    renderHistory.timer = setTimeout(filterHistory, 180);
  };
  $("#history-sort").onchange = (e) => {
    historySort = e.target.value;
    storage.setItem("historySort", historySort);
    filterHistory();
  };
  $("#history-group").onchange = (e) => {
    historyGroup = e.target.value;
    storage.setItem("historyGroup", historyGroup);
    filterHistory();
  };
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
  const calendarGroup = group === "day" || group === "month";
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
      if (generation !== historyGeneration || view !== "history") return;
      if (!Array.isArray(hits)) hits = await rpc("search", q);
      if (generation !== historyGeneration || view !== "history") return;
      for (const hit of hits || []) {
        const id = typeof hit === "string" ? hit : hit.sessionId;
        if (!hitsById.has(id)) hitsById.set(id, hit);
      }
      items = items.filter((session) => hitsById.has(session.id));
    } catch (e) {
      if (generation !== historyGeneration || view !== "history") return;
      error(e);
      return;
    }
  }
  if (view !== "history" || !$("#history-results")) return;
  $("#history-results").innerHTML = items.length
    ? `<p class="result-count">${items.length} session${items.length === 1 ? "" : "s"}</p>` + organizeSessions(items, historySort, historyGroup).map((g) => `<section class="history-group">${g.title ? `<h2>${escape(g.title)} <span>${g.sessions.length}</span></h2>` : ""}${rows(g.sessions, hitsById)}</section>`).join("")
    : `<div class="collection-empty"><span>${icon("file")}</span><h2>${q || historyFolder || historyType !== "all" ? "No matching sessions" : "Your transcripts, all together"}</h2><p>${q || historyFolder || historyType !== "all" ? "Try another search or filter." : "Start a recording or import media. Your saved sessions will appear here."}</p></div>`;
  bindRows();
}
