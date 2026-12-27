// Show the text fallback if a screenshot fails, without flashing it during loading.
document.addEventListener("error", event => {
  if (event.target instanceof HTMLImageElement) event.target.classList.add("failed");
}, true);

// Leave all screenshots and descriptions accessible when scripts are disabled.
for (const tour of document.querySelectorAll(".tour")) {
  const choices = tour.querySelectorAll("button[aria-controls]");
  const select = active => {
    for (const choice of choices) {
      const selected = choice === active;
      const id = choice.getAttribute("aria-controls");
      choice.setAttribute("aria-pressed", String(selected));
      document.getElementById(id).hidden = !selected;
      const description = tour.querySelector(`[data-for="${id}"]`);
      if (description) description.hidden = !selected;
    }
  };
  for (const choice of choices) choice.addEventListener("click", () => select(choice));
  select(tour.querySelector('[aria-pressed="true"]') || choices[0]);
  tour.classList.add("interactive");
}

// Play each sticker and the last two messages once, when they come into view.
if ("IntersectionObserver" in window) {
  const arrival = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      target.classList.add("arrived");
      arrival.unobserve(target);
    }
  }, { threshold: .25 });
  document.querySelectorAll(".stage, .reply").forEach(el => arrival.observe(el));
}

const viewer = document.getElementById("viewer");
const detail = viewer.querySelector(".viewer-image");
const zoom = viewer.querySelector("#zoom");

function setZoom(large) {
  detail.classList.toggle("zoomed", large);
  zoom.setAttribute("aria-pressed", String(large));
  zoom.textContent = large ? "Fit to screen" : "Zoom in";
  detail.scrollTo(0, 0);
}

if (viewer.showModal) {
  for (const link of document.querySelectorAll(".shot")) {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      detail.replaceChildren(link.querySelector("img").cloneNode());
      setZoom(false);
      viewer.showModal();
    });
  }
  zoom.onclick = () => setZoom(!detail.classList.contains("zoomed"));
  detail.onclick = event => {
    const image = detail.firstElementChild;
    const x = event.offsetX / image.clientWidth;
    const y = event.offsetY / image.clientHeight;
    zoom.click();
    if (detail.classList.contains("zoomed")) {
      detail.scrollTo(x * image.clientWidth - detail.clientWidth / 2,
        y * image.clientHeight - detail.clientHeight / 2);
    }
  };
  viewer.querySelector("#close-viewer").onclick = () => viewer.close();
  viewer.onclick = event => {
    if (event.target === viewer) viewer.close();
  };
}
