// A local sample of Tala's TranscriptPane. Matches are counted by segment.
const demo = document.querySelector("#demo");
const motionOff = matchMedia("(prefers-reduced-motion: reduce)");
const lines = demo.querySelector(".lines");
const sessions = demo.querySelector(".sessions");
const rows = [...sessions.querySelectorAll("button")];
const samples = { lecture: lines.cloneNode(true) };
for (const template of demo.querySelectorAll("template")) samples[template.id] = template.content;
let currentRow = rows[0];
const back = demo.querySelector("#back");
const find = demo.querySelector("#find");
const box = demo.querySelector(".search-box");
const input = box.querySelector("input");
const count = box.querySelector("output");
const [prev, next, closeSearch] = box.querySelectorAll("button");
const [format, size] = demo.querySelectorAll("select");
const replay = demo.querySelector("#replay");
const tryDemo = document.querySelector("#try-demo");
let hits = [];
let active = 0;

function centerHit() {
  const hit = hits[active];
  if (!hit) return;
  const top = hit.offsetTop + (hit.offsetHeight - lines.clientHeight) / 2;
  lines.scrollTo({ top, behavior: motionOff.matches ? "instant" : "smooth" });
}

function step(delta) {
  lines.querySelector(".active")?.classList.remove("active");
  if (hits.length) {
    active = (active + delta + hits.length) % hits.length;
    hits[active].querySelector("mark").classList.add("active");
    count.value = (active + 1) + "/" + hits.length;
    centerHit();
  } else {
    count.value = input.value.trim() ? "0" : "";
  }
  prev.hidden = next.hidden = hits.length < 2;
}

function search() {
  const query = input.value.trim();
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  hits = [];
  for (const p of lines.children) {
    const span = p.querySelector("span");
    const text = span.textContent;
    span.textContent = text;
    if (!query) continue;
    let start = 0;
    for (const match of text.matchAll(pattern)) {
      if (!start) {
        hits.push(p);
        span.replaceChildren();
      }
      const mark = document.createElement("mark");
      mark.textContent = match[0];
      span.append(text.slice(start, match.index), mark);
      start = match.index + match[0].length;
    }
    if (start) span.append(text.slice(start));
  }
  active = 0;
  step(0);
}

function showSearch(open) {
  find.hidden = open;
  box.hidden = !open;
}
function showHome() {
  back.hidden = true;
  sessions.hidden = false;
}
function openSession(row) {
  currentRow = row;
  const title = row.querySelector("strong").textContent;
  demo.querySelector(".session h3").textContent = title;
  demo.querySelector(".session p").replaceChildren(
    row.querySelector("small").textContent + " ", row.querySelector("span").cloneNode(true)
  );
  lines.replaceChildren(...samples[row.dataset.session].cloneNode(true).childNodes);
  const highlight = lines.querySelector("mark");
  if (highlight) highlight.replaceWith(highlight.textContent);
  lines.setAttribute("aria-label", title + " transcript");
  demo.querySelector(".toolbar > span").textContent = "Transcript · " + lines.childElementCount;
  input.value = "";
  hits = [];
  step(0);
  showSearch(false);
  sessions.hidden = true;
  back.hidden = false;
  lines.scrollTop = 0;
}
// Each conversation searches one of the same sessions you can open by hand.
const chat = demo.querySelector(".chat");
const cast = [...demo.querySelectorAll(".cast button")];
const playback = demo.querySelector("#playback");
const transcript = demo.querySelector(".transcript");
const hold = 3200;
let scene = 0;
let running = false;
let inView = false;
let pending = null;
let timer;

function setSpeaker(index) {
  demo.classList.remove("opening");
  scene = index;
  const speaker = cast[index];
  const { name, message } = speaker.dataset;
  chat.querySelector(".monogram").textContent = speaker.textContent;
  chat.style.setProperty("--tint", speaker.style.getPropertyValue("--tint"));
  chat.querySelector(".chat-label").textContent = name;
  const bubble = chat.querySelector("[lang]");
  bubble.lang = speaker.lang || "fil";
  bubble.textContent = message;
  chat.querySelector(".heart").hidden = index !== 0;
  chat.querySelector(".avatar img").hidden = index !== 0;
  cast.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  if (!motionOff.matches) {
    chat.animate([
      { opacity: 0, translate: "0 -16px", scale: .94 },
      { opacity: 1, translate: "0 3px", scale: 1.02, offset: .7 },
      { opacity: 1, translate: "0 0", scale: 1 }
    ], { duration: 450, easing: "ease-out" });
  }
}

function openConversation(index) {
  setSpeaker(index);
  const row = rows.find(item => item.dataset.session === cast[index].dataset.session);
  if (!sessions.hidden || row !== currentRow) openSession(row);
  showSearch(true);
  input.value = "";
  search();
}

function fillQuery(length) {
  input.value = cast[scene].dataset.query.slice(0, length);
  search();
}

// Keep just one pending step so pausing mid-word never loses the current query.
function syncPlayback() {
  clearTimeout(timer);
  const playing = running && inView && !document.hidden;
  demo.classList.toggle("playing", playing);
  const label = running ? "Pause demo" : pending ? "Resume demo" : "Play demo";
  playback.title = label;
  playback.setAttribute("aria-label", label);
  playback.dataset.running = String(running);
  count.setAttribute("aria-live", running ? "off" : "polite");
  if (playing && pending) timer = setTimeout(pending.action, pending.delay);
}

function schedule(action, delay) {
  pending = { action, delay };
  syncPlayback();
}

function stopPlayback() {
  pending = null;
  running = false;
  syncPlayback();
}

function advance() {
  const index = (scene + 1) % cast.length;
  openConversation(index);
  if (motionOff.matches) {
    fillQuery();
    if (index === 0) stopPlayback();
    else schedule(advance, hold);
  } else {
    schedule(() => typeQuery(index === 0), 400);
  }
}

function typeQuery(returningToJL = false) {
  fillQuery(input.value.length + 1);
  if (input.value !== cast[scene].dataset.query) {
    schedule(() => typeQuery(returningToJL), 85);
  } else if (returningToJL) {
    stopPlayback();
  } else {
    schedule(advance, hold);
  }
}

function play() {
  running = true;
  if (motionOff.matches) {
    openConversation(0);
    fillQuery();
    schedule(advance, hold);
    return;
  }
  setSpeaker(0);
  demo.classList.add("opening");
  showHome();
  sessions.scrollTop = 0;
  schedule(() => {
    openSession(rows[0]);
    showSearch(true);
    schedule(typeQuery, 400);
  }, 1050);
}

playback.onclick = () => {
  if (!pending) {
    play();
    return;
  }
  running = !running;
  syncPlayback();
};

cast.forEach((button, index) => {
  const label = button.dataset.name + " · " + button.dataset.message;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.onclick = () => {
    stopPlayback();
    openConversation(index);
    fillQuery();
    schedule(advance, hold);
  };
});

back.onclick = () => {
  showHome();
  currentRow.focus({ preventScroll: true });
};
rows.forEach(row => {
  row.onclick = () => {
    setSpeaker(cast.findIndex(button => button.dataset.session === row.dataset.session));
    openSession(row);
    find.focus({ preventScroll: true });
  };
});
// Let touch users scroll the page past the demo without cancelling the tour.
transcript.addEventListener("click", stopPlayback);
transcript.addEventListener("focusin", stopPlayback);
lines.addEventListener("wheel", stopPlayback, { passive: true });
const observer = new IntersectionObserver(([entry]) => {
  inView = entry.intersectionRatio >= .35;
  syncPlayback();
}, { threshold: .35 });
document.addEventListener("visibilitychange", syncPlayback);
demo.addEventListener("keydown", event => {
  if (!back.hidden && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
    event.preventDefault();
    find.click();
  }
});
input.oninput = () => { stopPlayback(); search(); };
input.onkeydown = event => {
  if (event.key === "Enter") step(event.shiftKey ? -1 : 1);
  if (event.key === "Escape") closeSearch.click();
};
prev.onclick = () => step(-1);
next.onclick = () => step(1);
closeSearch.onclick = () => {
  input.value = "";
  search();
  showSearch(false);
  find.focus();
};
find.onclick = () => {
  showSearch(true);
  input.focus();
  input.select();
};
format.onchange = () => {
  lines.className = "lines " + format.value;
  centerHit();
};
size.onchange = () => {
  lines.style.fontSize = size.value + "px";
  centerHit();
};
function replayFromStart() {
  stopPlayback();
  demo.scrollIntoView({ block: "center", behavior: motionOff.matches ? "instant" : "smooth" });
  play();
}
tryDemo.onclick = event => {
  event.preventDefault();
  replayFromStart();
};
replay.onclick = replayFromStart;
motionOff.onchange = () => {
  tilt(0, 0);
  if (motionOff.matches && pending) {
    stopPlayback();
    openConversation(0);
    fillQuery();
  }
};

const heights = [9, 18, 35, 58, 41, 20, 32, 64, 87, 47, 36, 60, 75, 44, 25,
  45, 70, 80, 61, 42, 81, 62, 47, 77, 93, 65, 34, 58, 40, 15, 8];
for (const wave of document.querySelectorAll(".wave")) {
  heights.forEach((height, i) => {
    const bar = document.createElement("i");
    bar.style.setProperty("--height", height + "%");
    bar.style.setProperty("--delay", -i * .083 + "s");
    wave.append(bar);
  });
}
function tilt(x, y) {
  demo.style.setProperty("--rx", -y * 4 + "deg");
  demo.style.setProperty("--ry", x * 5 + "deg");
  demo.style.setProperty("--dx", x * 14 + "px");
  demo.style.setProperty("--dy", y * 12 + "px");
}
demo.onpointermove = event => {
  if (motionOff.matches || event.pointerType !== "mouse") return;
  const rect = demo.getBoundingClientRect();
  tilt((event.clientX - rect.left) / rect.width - .5, (event.clientY - rect.top) / rect.height - .5);
};
demo.onpointerleave = () => tilt(0, 0);
back.hidden = demo.querySelector(".toolbar").hidden = demo.querySelector("figcaption").hidden = tryDemo.hidden = false;
if (motionOff.matches) {
  openConversation(0);
  fillQuery();
  stopPlayback();
} else {
  play();
}
observer.observe(demo);
