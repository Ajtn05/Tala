// A local sample of Tala's TranscriptPane. Matches are counted by segment.
const demo = document.querySelector("#demo");
const motionOff = matchMedia("(prefers-reduced-motion: reduce)");
const lines = demo.querySelector(".lines");
const sessions = demo.querySelector(".sessions");
const rows = [...sessions.querySelectorAll("button")];
const samples = [lines.cloneNode(true), ...Array.from(demo.querySelectorAll("template"), t => t.content)];
const back = demo.querySelector("#back");
const hint = demo.querySelector("#demo-hint");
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
let timer;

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
  hint.textContent = "Choose a sample session";
}
function openSession(index) {
  const row = rows[index];
  const title = row.querySelector("strong").textContent;
  demo.querySelector(".session h3").textContent = title;
  demo.querySelector(".session p").replaceChildren(
    row.querySelector("small").textContent + " ", row.querySelector("span").cloneNode(true)
  );
  lines.replaceChildren(...samples[index].cloneNode(true).childNodes);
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
  hint.textContent = "Search the sample transcript";
}
back.onclick = () => {
  showHome();
  rows[0].focus({ preventScroll: true });
};
rows.forEach((row, index) => {
  row.onclick = () => {
    openSession(index);
    find.focus({ preventScroll: true });
  };
});
function stop() {
  observer.disconnect();
  clearTimeout(timer);
  demo.classList.remove("playing");
}
function play() {
  stop();
  openSession(0);
  const word = "deadline";
  if (motionOff.matches) {
    showSearch(true);
    input.value = word;
    search();
    return;
  }
  demo.classList.add("playing");
  function type() {
    showSearch(true);
    input.value = word.slice(0, input.value.length + 1);
    search();
    timer = input.value === word ? setTimeout(stop, 1400) : setTimeout(type, 105);
  }
  showHome();
  timer = setTimeout(() => {
    openSession(0);
    timer = setTimeout(type, 500);
  }, 1150);
}

const observer = new IntersectionObserver(entries => {
  if (entries[0].intersectionRatio >= .35) play();
}, { threshold: .35 });
for (const event of ["pointerdown", "focusin", "wheel"]) {
  demo.addEventListener(event, stop, { passive: true });
}
demo.addEventListener("keydown", event => {
  if (!back.hidden && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
    event.preventDefault();
    find.click();
  }
});
input.oninput = search;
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
tryDemo.onclick = event => {
  event.preventDefault();
  const playing = demo.classList.contains("playing");
  stop();
  if (back.hidden || !input.value || playing) {
    openSession(0);
    input.value = "deadline";
    search();
  }
  demo.scrollIntoView({ block: "center", behavior: motionOff.matches ? "instant" : "smooth" });
  showSearch(true);
  input.focus({ preventScroll: true });
  input.select();
};
replay.onclick = () => {
  demo.scrollIntoView({ block: "center", behavior: motionOff.matches ? "instant" : "smooth" });
  play();
};
motionOff.onchange = () => {
  tilt(0, 0);
  if (demo.classList.contains("playing")) play();
};

const wave = demo.querySelector(".wave");
const heights = [9, 18, 35, 58, 41, 20, 32, 64, 87, 47, 36, 60, 75, 44, 25,
  45, 70, 80, 61, 42, 81, 62, 47, 77, 93, 65, 34, 58, 40, 15, 8];
heights.forEach((height, i) => {
  const bar = document.createElement("i");
  bar.style.setProperty("--height", height + "%");
  bar.style.setProperty("--delay", -i * .083 + "s");
  wave.append(bar);
});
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
back.hidden = demo.querySelector(".toolbar").hidden = replay.hidden = tryDemo.hidden = false;
observer.observe(demo);
