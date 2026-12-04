"use strict";

const byId = (id) => document.getElementById(id);
const make = (tag, content, className) => {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
};

const markdown = window.markdownit({ html: false, breaks: true }).disable(["image", "link", "autolink"]);
markdown.core.ruler.push("notes_provenance", (state) => {
  if (!state.env.typedLines) return;
  for (const token of state.tokens) {
    if (token.map && token.nesting === 1) {
      token.attrJoin("class", state.env.typedLines.has(token.map[0]) ? "typed" : "generated");
    }
  }
});

let lab;
let cursor = 0;
let results;
let saving = false;
let displayedCase;
const drafts = new Map();

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

const current = () => lab.comparisons[cursor];
const currentVote = () => lab.votes[current().id];

function typedLines(body, source) {
  const original = source.split("\n").filter((line) => line.trim());
  const typed = new Set();
  let index = 0;
  for (const [i, line] of body.split("\n").entries()) {
    if (line === original[index]) {
      typed.add(i);
      index++;
    }
  }
  return typed;
}

function setStatus(message, error = false) {
  const status = byId("saved");
  status.textContent = message;
  status.toggleAttribute("data-error", error);
}

function hasEditedComment() {
  const vote = currentVote();
  return vote && byId("comment").value.trim() !== (vote.comment || "");
}

function drawSource(meeting) {
  byId("case-title").textContent = meeting.title;
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
  byId("case-meta").textContent = meeting.scenario + " · " + date.format(new Date(meeting.date));
  byId("case-select").value = meeting.id;
  byId("typed-notes").innerHTML = markdown.render(meeting.notes);
  byId("transcript-details").open = false;
  byId("rubric-details").open = false;
  byId("transcript").replaceChildren(...meeting.transcript.split("\n").map((line) => {
    const row = make("li");
    row.dataset.line = line;
    row.tabIndex = -1;
    const match = line.match(/^\[([^\]]+)]\s*(.*)$/);
    if (match) {
      const stamp = match[1].split(" · ")[0];
      const time = make("time", stamp);
      const units = stamp.split(":").map(Number);
      const seconds = units.reduce((total, unit) => total * 60 + unit, 0);
      time.dateTime = `PT${seconds}S`;
      row.append(time, document.createTextNode(match[2]));
    } else {
      row.textContent = line;
    }
    return row;
  }));
  byId("rubric").replaceChildren(...meeting.rubric.map((point) => make("li", point)));
}

function showQuote(quote) {
  const transcript = byId("transcript");
  transcript.querySelector(".matched")?.classList.remove("matched");
  const firstLine = quote.trim().split("\n")[0];
  const row = Array.from(transcript.children).find((item) => item.dataset.line.includes(firstLine));
  byId("transcript-details").open = true;
  if (row) {
    row.classList.add("matched");
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  } else {
    byId("transcript-details").querySelector("summary").focus();
  }
}

function candidate(side, letter, meeting) {
  const pair = current();
  const item = byId("candidate-template").content.firstElementChild.cloneNode(true);
  const output = pair[side];
  item.dataset.side = side;
  item.querySelector(".candidate-letter").textContent = letter;
  const identity = results?.prompts.find((prompt) => prompt.id === results.outcomes[pair.id]?.[side]);
  item.querySelector("h2").textContent = identity?.name || `Output ${letter}`;

  const notebook = item.querySelector(".notebook");
  if (output.error) {
    notebook.append(make("p", "No notes were generated.", "generation-error"));
    notebook.append(make("p", output.error, "generation-error"));
  } else {
    notebook.innerHTML = markdown.render(output.markdown, { typedLines: typedLines(output.markdown, meeting.notes) });
  }

  const evidence = item.querySelector(".evidence");
  evidence.hidden = !output.evidence?.length;
  for (const entry of output.evidence || []) {
    const li = make("li");
    const quote = make("button", entry.quote, "quote");
    quote.type = "button";
    quote.title = "Show this quote in the transcript";
    quote.addEventListener("click", () => showQuote(entry.quote));
    li.append(make("p", entry.text), quote);
    evidence.querySelector("ul").append(li);
  }

  const vote = item.querySelector(".vote-button");
  vote.dataset.choice = side;
  vote.dataset.label = letter;
  vote.addEventListener("click", () => saveVote(side));
  return item;
}

function drawControls() {
  const vote = currentVote();
  const total = lab.comparisons.length;
  const voted = Object.keys(lab.votes).length;
  byId("progress").max = total;
  byId("progress").value = voted;
  byId("progress-text").textContent = `${voted} of ${total} voted`;
  byId("previous").disabled = saving || cursor === 0;
  byId("next").disabled = saving || cursor >= total - 1;
  byId("next-unreviewed").disabled = saving || voted === total;
  byId("case-select").disabled = saving;
  byId("comment").disabled = saving;
  byId("save-comment").hidden = !hasEditedComment();
  byId("save-comment").disabled = saving;
  byId("results-button").disabled = saving || !lab.canReveal;
  byId("results-button").title = lab.canReveal ? "" : "Vote on all comparisons to reveal the prompts";
  document.querySelectorAll("[data-choice]").forEach((button) => {
    const selected = button.dataset.choice === vote?.choice;
    button.setAttribute("aria-pressed", selected);
    button.disabled = saving;
    if (button.classList.contains("vote-button")) {
      button.textContent = selected ? `Voted for ${button.dataset.label}` : `Vote for ${button.dataset.label}`;
      button.closest(".candidate").toggleAttribute("data-selected", selected);
    }
  });
}

function draw(focus = false) {
  const pair = current();
  const meeting = lab.cases.find((item) => item.id === pair.caseId);
  if (displayedCase !== meeting.id) {
    drawSource(meeting);
    displayedCase = meeting.id;
  } else {
    byId("transcript").querySelector(".matched")?.classList.remove("matched");
  }
  byId("pair-number").textContent = `Comparison ${cursor + 1} of ${lab.comparisons.length}`;
  byId("candidates").replaceChildren(candidate("left", "A", meeting), candidate("right", "B", meeting));
  byId("comment").value = drafts.get(pair.id) ?? currentVote()?.comment ?? "";
  setStatus(currentVote() ? "Vote saved" : "");
  drawControls();
  if (focus) {
    byId("case-title").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

async function saveVote(choice) {
  if (saving) return false;
  const id = current().id;
  const comment = byId("comment").value;
  saving = true;
  setStatus("Saving vote…");
  drawControls();
  try {
    const data = await request("/api/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, choice, comment, runId: lab.id }),
    });
    lab.votes[id] = data.vote;
    lab.canReveal = data.canReveal;
    drafts.delete(id);
    setStatus(lab.canReveal ? "Vote saved. Results are ready." : "Vote saved");
    return true;
  } catch (error) {
    setStatus(error.message, true);
    return false;
  } finally {
    saving = false;
    drawControls();
    const selected = document.querySelector(`[data-choice="${choice}"][aria-pressed="true"]`);
    if (document.activeElement === document.body) selected?.focus();
  }
}

async function navigate(index) {
  if (saving || index < 0 || index >= lab.comparisons.length || index === cursor) return;
  const comment = byId("comment").value;
  const vote = currentVote();
  if (hasEditedComment()) {
    if (!await saveVote(vote.choice)) return;
  } else if (!vote) {
    drafts.set(current().id, comment);
  }
  cursor = index;
  draw(true);
}

function nextUnreviewed() {
  const afterCurrent = lab.comparisons.findIndex((pair, i) => i > cursor && !lab.votes[pair.id]);
  const first = lab.comparisons.findIndex((pair) => !lab.votes[pair.id]);
  navigate(afterCurrent < 0 ? first : afterCurrent);
}

function resultsContent(data) {
  const body = byId("results-body");
  const table = make("table", undefined, "results-table");
  const tableRegion = make("div", undefined, "results-table-region");
  tableRegion.append(table);
  const labels = ["Prompt", "Wins", "Losses", "Ties", "Neither", "Errors"];
  const head = table.createTHead().insertRow();
  for (const label of labels) {
    const th = make("th", label);
    th.scope = "col";
    head.append(th);
  }
  const rows = table.createTBody();
  const prompts = [...data.prompts].sort((a, b) => b.wins - a.wins || a.losses - b.losses);
  for (const prompt of prompts) {
    const row = rows.insertRow();
    const title = make("th", prompt.name);
    title.scope = "row";
    row.append(title);
    for (const key of ["wins", "losses", "ties", "neithers", "errors"]) {
      row.insertCell().textContent = prompt[key];
    }
  }
  body.replaceChildren(make("p", `${data.total} comparisons. Output labels now show the prompt names.`), tableRegion);
  for (const prompt of prompts) {
    const details = make("details", undefined, "results-prompt");
    const content = make("div", undefined, "results-prompt-content");
    const copy = make("button", "Copy prompt", "outline-button");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(prompt.instructions);
        copy.textContent = "Copied";
      } catch {
        copy.textContent = "Could not copy";
      }
    });
    content.append(make("p", prompt.description), make("pre", prompt.instructions), copy);
    details.append(make("summary", prompt.name), content);
    body.append(details);
  }
}

async function reveal() {
  if (hasEditedComment() && !await saveVote(currentVote().choice)) return;
  const button = byId("results-button");
  button.disabled = true;
  try {
    results = await request("/api/results");
    draw();
    resultsContent(results);
    byId("results").showModal();
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    drawControls();
  }
}

async function load() {
  try {
    lab = await request("/api/lab");
    const first = lab.comparisons.findIndex((pair) => !lab.votes[pair.id]);
    if (first >= 0) cursor = first;
    for (const meeting of lab.cases) {
      const option = make("option", meeting.title);
      option.value = meeting.id;
      byId("case-select").append(option);
    }
    byId("model").textContent = lab.model;
    draw();
    byId("review").hidden = false;
    byId("load-status").hidden = true;
  } catch (error) {
    byId("load-status").textContent = `The round could not be loaded. ${error.message}`;
  }
}

byId("case-select").addEventListener("change", async (event) => {
  const meeting = event.target.value;
  const index = lab.comparisons.findIndex((pair) => pair.caseId === meeting && !lab.votes[pair.id]);
  await navigate(index < 0 ? lab.comparisons.findIndex((pair) => pair.caseId === meeting) : index);
  event.target.value = current().caseId;
});
byId("previous").addEventListener("click", () => navigate(cursor - 1));
byId("next").addEventListener("click", () => navigate(cursor + 1));
byId("next-unreviewed").addEventListener("click", nextUnreviewed);
byId("results-button").addEventListener("click", reveal);
byId("comment").addEventListener("input", () => {
  byId("save-comment").hidden = !hasEditedComment();
});
byId("save-comment").addEventListener("click", () => saveVote(currentVote().choice));
document.querySelectorAll(".neutral-votes [data-choice]").forEach((button) => {
  button.addEventListener("click", () => saveVote(button.dataset.choice));
});
load();
