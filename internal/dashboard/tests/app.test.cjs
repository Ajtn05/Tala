const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const markdown = readFileSync(join(__dirname, "../assets/markdown-it.umd.min.js"), "utf8");

const moduleOrder = [
  "00-core.js", "10-home.js", "20-import-queue.js", "30-history.js",
  "40-session.js", "50-notebook.js", "60-transcript.js", "70-settings.js", "99-main.js",
];
const scripts = moduleOrder.map((name) => readFileSync(join(__dirname, "../assets/js", name), "utf8"));

// Exercise the production event handlers without a browser-specific File.path.
// Native pasteboard resolution is mocked at the bridge boundary.
function harness({ deferActions = [], snapshot: overrides = {}, results = {}, preferences = {}, confirm = () => true, alert = () => {}, simulateDialog = false } = {}) {
  const nodes = new Map(), listeners = new Map(), requests = [], timers = new Map();
  let timerSeq = 0;

  function makeClassList(owner) {
    const set = new Set();
    const sync = () => { owner._className = [...set].join(" "); };
    return {
      _set: set,
      add(...names) { for (const n of names) if (n) set.add(n); sync(); },
      remove(...names) { for (const n of names) set.delete(n); sync(); },
      toggle(name, force) {
        const has = set.has(name);
        const next = force === undefined ? !has : !!force;
        if (next) set.add(name); else set.delete(name);
        sync();
        return next;
      },
      contains: (name) => set.has(name),
      _reset(str) {
        set.clear();
        for (const n of String(str || "").split(/\s+/).filter(Boolean)) set.add(n);
        owner._className = [...set].join(" ");
      },
    };
  }

  function makeStyle() {
    return {
      setProperty(name, value) { this[name] = value; },
      getPropertyValue(name) { return this[name] || ""; },
    };
  }

  function parseSelector(sel) {
    const parts = sel.trim().split(/\s+/);
    const tail = parts.pop();
    const ancestor = parts.length ? parts.join(" ") : null;
    const mId = /#([\w-]+)/.exec(tail);
    const classes = [...tail.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    const attrs = [...tail.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)].map((m) => ({ name: m[1], value: m[2] }));
    const cleaned = tail.replace(/#[\w-]+/g, "").replace(/\.[\w-]+/g, "").replace(/\[[^\]]+\]/g, "");
    const tag = cleaned && cleaned !== "*" ? cleaned.toLowerCase() : null;
    return { ancestor, tag, id: mId?.[1] || null, classes, attrs };
  }

  function matchesSimple(node, parsed) {
    if (!node || node.nodeType === 3 || node.nodeType === 11) return false;
    if (parsed.tag && node.tagName?.toLowerCase() !== parsed.tag) return false;
    if (parsed.id && node.id !== parsed.id) return false;
    for (const c of parsed.classes) {
      if (!node.classList?.contains(c)) return false;
    }
    for (const a of parsed.attrs) {
      if (a.name.startsWith("data-")) {
        const camel = a.name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        const has = Object.hasOwn(node.dataset || {}, camel) || node._attrs?.has(a.name);
        if (!has) return false;
        const actual = node.dataset?.[camel] ?? node._attrs?.get(a.name);
        if (a.value !== undefined && actual !== a.value) return false;
      } else {
        const actual = a.name in node ? node[a.name] : node._attrs?.get(a.name);
        const has = node._attrs?.has(a.name) || (actual !== undefined && actual !== false && actual !== null && actual !== "");
        if (!has) return false;
        if (a.value !== undefined && String(actual) !== a.value) return false;
      }
    }
    return true;
  }

  function matchesSelector(node, selector) {
    const parsed = parseSelector(selector);
    if (!matchesSimple(node, parsed)) return false;
    if (!parsed.ancestor) return true;
    const ancParsed = parseSelector(parsed.ancestor);
    let p = node.parentNode;
    while (p) {
      if (matchesSimple(p, ancParsed)) return true;
      p = p.parentNode;
    }
    return false;
  }

  function walkDescendants(root, visitor) {
    for (const child of [...(root.childNodes || [])]) {
      visitor(child);
      walkDescendants(child, visitor);
    }
  }

  function parseHTMLInto(parent, html) {
    parent.childNodes.length = 0;
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(["input", "br", "hr", "img", "meta", "link"]);
    let match;
    while ((match = tokenRe.exec(String(html || "")))) {
      const top = stack[stack.length - 1];
      if (match[4] !== undefined) {
        if (match[4]) top.append(createTextNode(match[4].replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#39;", "'")));
        continue;
      }
      const closing = match[1] === "/", tag = match[2].toLowerCase(), rawAttrs = match[3];
      if (closing) {
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName === tag) { stack.length = i; break; }
        }
        continue;
      }
      const child = createDOMElement(tag);
      for (const attr of rawAttrs.matchAll(/([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g)) {
        child.setAttribute(attr[1], attr[2] ?? "");
      }
      top.append(child);
      if (!voidTags.has(tag) && !rawAttrs.trim().endsWith("/")) stack.push(child);
    }
  }

  function createTextNode(value) {
    return {
      nodeType: 3,
      parentNode: null,
      get nodeValue() { return this._text; },
      set nodeValue(v) { this._text = String(v ?? ""); },
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ""); },
      _text: String(value ?? ""),
      replaceWith(...items) {
        const parent = this.parentNode;
        if (!parent) return;
        const idx = parent.childNodes.indexOf(this);
        if (idx < 0) return;
        const expanded = [];
        for (const item of items) {
          if (item.nodeType === 11) expanded.push(...item.childNodes.splice(0));
          else expanded.push(item);
        }
        for (const item of expanded) {
          if (item.parentNode) item.remove?.();
          item.parentNode = parent;
        }
        parent.childNodes.splice(idx, 1, ...expanded);
        this.parentNode = null;
      },
      remove() {
        const parent = this.parentNode;
        if (!parent) return;
        const idx = parent.childNodes.indexOf(this);
        if (idx >= 0) parent.childNodes.splice(idx, 1);
        this.parentNode = null;
      },
    };
  }

  function createFragment() {
    const frag = {
      nodeType: 11,
      childNodes: [],
      append(...items) {
        for (const raw of items) {
          const item = typeof raw === "string" ? createTextNode(raw) : raw;
          if (item.nodeType === 11) {
            this.append(...item.childNodes.splice(0));
            continue;
          }
          if (item.parentNode) item.remove?.();
          item.parentNode = frag;
          frag.childNodes.push(item);
        }
      },
    };
    return frag;
  }

  function attachDOMMethods(node, { virtualHTML = false } = {}) {
    node.childNodes = node.childNodes || [];
    node.dataset = node.dataset || {};
    node._attrs = node._attrs || new Map();
    node.style = node.style || makeStyle();
    node.classList = node.classList || makeClassList(node);
    node.setAttribute = function (name, value) {
      const str = String(value ?? "");
      this._attrs.set(name, str);
      if (name === "id") this.id = str;
      else if (name === "class") this.classList._reset(str);
      else if (name.startsWith("data-")) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = str;
      } else if (name === "disabled") this.disabled = true;
      else if (name === "checked") this.checked = true;
      else if (name === "hidden") this.hidden = true;
    };
    node.getAttribute = function (name) {
      if (name === "id") return this.id ?? null;
      if (name === "class") return this._className ?? null;
      if (name.startsWith("data-")) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        return Object.hasOwn(this.dataset, camel) ? this.dataset[camel] : null;
      }
      return this._attrs.has(name) ? this._attrs.get(name) : null;
    };
    node.removeAttribute = function (name) {
      this._attrs.delete(name);
      if (name === "disabled") this.disabled = false;
      else if (name === "checked") this.checked = false;
      else if (name === "hidden") this.hidden = false;
    };
    node.matches = function (sel) { return matchesSelector(this, sel); };
    node.closest = function (sel) {
      let cur = this;
      while (cur) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    };
    node.contains = function (other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    };
    node.append = function (...items) {
      for (const raw of items) {
        const item = typeof raw === "string" ? createTextNode(raw) : raw;
        if (item.nodeType === 11) {
          this.append(...item.childNodes.splice(0));
          continue;
        }
        if (item.parentNode) item.remove?.();
        item.parentNode = this;
        this.childNodes.push(item);
      }
    };
    node.insertBefore = function (item, ref) {
      if (item.parentNode) item.remove?.();
      item.parentNode = this;
      if (!ref) { this.childNodes.push(item); return item; }
      const idx = this.childNodes.indexOf(ref);
      if (idx < 0) this.childNodes.push(item);
      else this.childNodes.splice(idx, 0, item);
      return item;
    };
    node.remove = function () {
      const parent = this.parentNode;
      if (!parent) return;
      const idx = parent.childNodes.indexOf(this);
      if (idx >= 0) parent.childNodes.splice(idx, 1);
      this.parentNode = null;
    };
    node.replaceWith = function (...items) {
      const parent = this.parentNode;
      if (!parent) return;
      const idx = parent.childNodes.indexOf(this);
      if (idx < 0) return;
      const expanded = [];
      for (const item of items) {
        const resolved = typeof item === "string" ? createTextNode(item) : item;
        if (resolved.nodeType === 11) expanded.push(...resolved.childNodes.splice(0));
        else expanded.push(resolved);
      }
      for (const item of expanded) {
        if (item.parentNode) item.remove?.();
        item.parentNode = parent;
      }
      parent.childNodes.splice(idx, 1, ...expanded);
      this.parentNode = null;
    };
    node.normalize = function () {
      for (let i = 0; i < this.childNodes.length; i++) {
        const cur = this.childNodes[i];
        if (cur.nodeType === 3) {
          while (i + 1 < this.childNodes.length && this.childNodes[i + 1].nodeType === 3) {
            cur._text += this.childNodes[i + 1]._text;
            this.childNodes[i + 1].parentNode = null;
            this.childNodes.splice(i + 1, 1);
          }
          if (!cur._text) {
            cur.parentNode = null;
            this.childNodes.splice(i, 1);
            i--;
          }
        } else {
          cur.normalize?.();
        }
      }
    };
    node.querySelectorAll = function (sel) {
      const found = [];
      walkDescendants(this, (child) => {
        if (matchesSelector(child, sel)) found.push(child);
      });
      if (!found.length && virtualHTML && this._innerHTML) {
        const attr = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(sel.trim());
        if (attr) {
          const seen = new Set();
          const attrRe = new RegExp(`${attr[1]}="([^"]*)"`, "g");
          for (const m of this._innerHTML.matchAll(attrRe)) {
            if (attr[2] !== undefined && m[1] !== attr[2]) continue;
            const itemSel = `[${attr[1]}="${m[1]}"]`;
            if (seen.has(itemSel)) continue;
            seen.add(itemSel);
            const target = element(itemSel);
            const camel = attr[1].startsWith("data-") ? attr[1].slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()) : null;
            if (camel) target.dataset[camel] = m[1];
            target.setAttribute(attr[1], m[1]);
            found.push(target);
          }
        }
      }
      return found;
    };
    node.querySelector = function (sel) {
      return this.querySelectorAll(sel)[0] || null;
    };
    node.click = function () { this.onclick?.({ currentTarget: this, target: this, preventDefault() {} }); };
    node.setSelectionRange = function (s, e) { this.selectionStart = s; this.selectionEnd = e; };
    node.focus = node.focus || (() => { document.activeElement = node; });
    node.scrollIntoView = node.scrollIntoView || (() => {});
    Object.defineProperty(node, "children", {
      configurable: true,
      get() { return this.childNodes.filter((c) => c.nodeType !== 3); },
    });
    if (!virtualHTML) {
      Object.defineProperty(node, "innerHTML", {
        configurable: true,
        get() { return this._html || ""; },
        set(v) { this._html = String(v ?? ""); parseHTMLInto(this, this._html); },
      });
      Object.defineProperty(node, "textContent", {
        configurable: true,
        get() { return this.childNodes.map((c) => c.textContent).join(""); },
        set(v) {
          this.childNodes.length = 0;
          const str = String(v ?? "");
          if (str) this.append(createTextNode(str));
        },
      });
      Object.defineProperty(node, "className", {
        configurable: true,
        get() { return this._className || ""; },
        set(v) { this.classList._reset(v); },
      });
    }
    return node;
  }

  function createDOMElement(tag) {
    return attachDOMMethods({ nodeType: 1, tagName: tag.toLowerCase(), id: "", parentNode: null, value: "", disabled: false, hidden: false });
  }

  function element(selector) {
    if (!nodes.has(selector)) {
      const el = attachDOMMethods({
        _innerHTML: "", textContent: "", hidden: false, value: "", disabled: false, checked: false,
        get innerHTML() { return this._innerHTML; },
        set innerHTML(v) {
          this._innerHTML = String(v ?? "");
          if (selector === "#content") {
            const tr = nodes.get("#transcript");
            if (tr) tr.childNodes.length = 0;
          }
          if (selector === "#transcript") this.childNodes.length = 0;
        },
      }, { virtualHTML: true });
      nodes.set(selector, el);
    }
    return nodes.get(selector);
  }
  const ready = { ready: true, missing: [] };
  const snapshot = { sessions: [], jobs: [], live: { active: false, mode: 0 },
    model: { state: "reused", path: "/model.bin" }, settings: { language: "auto" },
    dependencies: { tools: {}, file: ready, url: ready }, ...overrides };
  const window = { talaPreferences: preferences, addEventListener() {}, getSelection() { return ""; }, confirm, alert };
  const document = {
    activeElement: null,
    createElement: createDOMElement,
    createTextNode,
    createDocumentFragment: createFragment,
    querySelector(selector) {
      if (selector === ".segment textarea" || /^\.segment\[data-id="[^"]+"\] textarea$/.test(selector) || /^#transcript \[data-id="[^"]+"\]$/.test(selector)) {
        const transcript = nodes.get("#transcript");
        return transcript ? transcript.querySelector(selector.replace(/^#transcript\s+/, "")) : null;
      }
      if (selector === "#session-title input") {
        const title = nodes.get("#session-title");
        return title?._innerHTML.includes("<input") ? element(selector) : null;
      }
      if (selector === "#notebook-session-actions[open]") {
        const actions = nodes.get("#notebook-session-actions");
        return actions?.open ? actions : null;
      }
      if (selector === "#recording-model") {
        const host = nodes.get("#home-recording");
        return host?._innerHTML.includes('id="recording-model"') ? element(selector) : null;
      }
      if (selector === "#open-model") {
        const host = nodes.get("#home-model-notice");
        return host?._innerHTML.includes('id="open-model"') ? element(selector) : null;
      }
      if (selector === ".transcript-page" || selector === ".session-page") return element(selector);
      return element(selector);
    },
    querySelectorAll(sel) {
      if (sel === "[data-nav]") {
        return ["new", "history", "queue", "settings"].map((id) => {
          const btn = element(`[data-nav="${id}"]`);
          btn.dataset.nav = id;
          return btn;
        });
      }
      return [];
    },
    body: element("body"), documentElement: element("html"), addEventListener(name, callback) { listeners.set(name, callback); },
  };
  if (simulateDialog) {
    const dialog = element("#walkthrough");
    dialog.open = false;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    for (const selector of ["#walkthrough-step-title", "#walkthrough-skip", "#walkthrough-next", "#content"]) {
      const node = element(selector);
      node.focus = () => { document.activeElement = node; };
    }
  }
  window.webkit = { messageHandlers: { tala: { postMessage(request) {
    requests.push(request);
    if (deferActions.includes(request.action)) return;
    if (request.action === "clearQueue") snapshot.jobs = [];
    const result = Object.hasOwn(results, request.action) ? (typeof results[request.action] === "function" ? results[request.action](request.data) : results[request.action]) : request.action === "snapshot" ? snapshot
      : request.action === "dependencies" ? snapshot.dependencies
      : request.action === "listMicrophones" ? []
      : request.action === "searchRich" ? null
      : request.action === "createMeetingNote" ? { id: "blank-meeting", title: "Untitled meeting", type: "meeting", status: "draft", created: "2026-12-01T00:00:00Z", segments: [], meeting: {} }
      : request.action === "updateSessionMeta" ? { id: request.data?.id, ...(request.data || {}) }
      : request.action === "audioSettings" ? { ...snapshot.settings, ...(request.data || {}) }
      : request.action === "probe" ? { duration: 11, format: "mp3" }
      : request.action === "metadata" ? { url: request.data, title: "Lecture", duration: 125 } : null;
    queueMicrotask(() => window.receive({ type: "reply", data: { id: request.id, result } }));
  } } } };
  const context = vm.createContext({
    URL, window, document,
    setInterval() {},
    setTimeout(fn, delay = 0) { const id = ++timerSeq; timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(markdown, context);
  for (const script of scripts) vm.runInContext(script, context);
  async function runTimers() {
    const entries = [...timers.entries()];
    timers.clear();
    for (const [, entry] of entries) await entry.fn();
    await flush();
  }
  return { context, window, document, listeners, requests, element, runTimers };
}
const flush = () => new Promise(setImmediate);

test("the first-run walkthrough teaches three steps and saves completion", async () => {
  const preferences = {};
  const h = harness({ preferences, simulateDialog: true });
  await flush();
  const dialog = h.element("#walkthrough");
  const heading = h.element("#walkthrough-step-title");
  const next = h.element("#walkthrough-next");
  const back = h.element("#walkthrough-back");
  assert.equal(dialog.open, true);
  assert.equal(back.hidden, true);
  assert.match(heading.textContent, /meeting notes/);
  assert.equal(vm.runInContext('document.activeElement === document.querySelector("#walkthrough-step-title")', h.context), true);
  dialog.onkeydown({ key: "Tab", preventDefault() {} });
  assert.equal(vm.runInContext('document.activeElement === document.querySelector("#walkthrough-skip")', h.context), true);
  dialog.onkeydown({ key: "Tab", shiftKey: true, preventDefault() {} });
  assert.equal(vm.runInContext('document.activeElement === document.querySelector("#walkthrough-next")', h.context), true);

  next.onclick();
  assert.match(heading.textContent, /Import/);
  assert.equal(back.hidden, false);
  back.onclick();
  assert.equal(h.element("#walkthrough-progress").textContent, "Step 1 of 3");
  next.onclick();
  next.onclick();
  assert.equal(next.textContent, "Get started");
  next.onclick();
  assert.equal(dialog.open, false);
  assert.equal(preferences.walkthrough, "completed");
  assert.equal(h.requests.findLast(({ action }) => action === "preference").data.value, "completed");
  assert.equal(vm.runInContext('document.activeElement === document.querySelector("#content")', h.context), true);
});

test("skipping or pressing Escape keeps the walkthrough closed on the next launch", async () => {
  for (const useEscape of [false, true]) {
    const preferences = {};
    const h = harness({ preferences, simulateDialog: true });
    await flush();
    const dialog = h.element("#walkthrough");
    if (useEscape) dialog.oncancel({ preventDefault() {} });
    else h.element("#walkthrough-skip").onclick();
    assert.equal(dialog.open, false);
    assert.equal(preferences.walkthrough, "skipped");
    const reopened = harness({ preferences, simulateDialog: true });
    await flush();
    assert.equal(reopened.element("#walkthrough").open, false);
  }
});

test("the walkthrough leaves existing dashboard preferences, settings, and sessions uninterrupted", async () => {
  const withPreference = harness({ preferences: { appearance: "dark" }, simulateDialog: true });
  const withSettings = harness({ snapshot: { hasSavedSettings: true }, simulateDialog: true });
  const withSession = harness({ snapshot: { sessions: [{ id: "recording", title: "Prior recording" }] }, simulateDialog: true });
  await flush();
  assert.equal(withPreference.element("#walkthrough").open, false);
  assert.equal(withSettings.element("#walkthrough").open, false);
  assert.equal(withSession.element("#walkthrough").open, false);
});

test("live review downloads an available model and saves an opt-in preference", async () => {
  const model = { id: "qwen3.5-4b", name: "Qwen3.5 4B Q4", bytes: 2783446368, description: "Uses transcript text to suggest wording and punctuation." };
  const whisper = { id: "large-v3-turbo-q5", name: "Whisper Large v3 Turbo Q5", bytes: 574041195 };
  const h = harness({ snapshot: { modelCatalog: [whisper], cleanupModel: model, modelInventory: { statuses: {} } } });
  await flush();
  vm.runInContext('navigate("settings")', h.context);
  assert.doesNotMatch(h.element("#content").innerHTML, /id="live-review-enabled"[^>]*checked/);
  assert.equal(h.element("#live-review-model").value, "");
  assert.match(h.element("#live-review-help").textContent, /No extra download/);
  assert.equal(h.element("#download-live-review").hidden, true);
  h.element("#live-review-enabled").checked = true;
  h.element("#live-review-enabled").onchange();
  assert.equal(h.element("#save-live-review").disabled, false);
  assert.match(h.element("#content").innerHTML, /Qwen3\.5 4B Q4 · text cleanup/);
  assert.doesNotMatch(h.element("#model-library").innerHTML, /Qwen/);
  h.element("#live-review-model").value = model.id;
  h.element("#live-review-model").onchange();
  assert.match(h.element("#live-review-help").textContent, /same download powers Enhance notes/);
  assert.match(h.element("#live-review-download-status").textContent, /Free download/);
  h.element("#live-review-enabled").checked = true;
  h.element("#live-review-enabled").onchange();
  assert.equal(h.element("#save-live-review").disabled, true);
  await h.element("#download-live-review").onclick();
  assert.equal(h.requests.findLast((request) => request.action === "downloadModel").data, model.id);
  h.window.receive({ type: "modelInventory", data: { statuses: { [model.id]: { path: "/model.bin" } } } });
  assert.equal(h.element("#save-live-review").disabled, false);
  assert.equal(h.element("#download-live-review").hidden, true);
  await h.element("#save-live-review").onclick();
  const save = h.requests.findLast((request) => request.action === "liveReview");
  assert.equal(save.data.enabled, true);
  assert.equal(save.data.modelId, model.id);
  assert.equal(h.element("#live-review-enabled").checked, true);
});

test("review suggestions remain separate from the transcript until accepted", async () => {
  const h = harness();
  await flush();
  vm.runInContext('selected = { id: "recording", segments: [], suggestions: {}, corrections: {} }', h.context);
  const data = { sessionId: "recording", segmentId: "line", text: "I can't send it Friday." };
  h.window.receive({ type: "reviewSuggestion", data });
  assert.equal(vm.runInContext("selected.suggestions.line", h.context), data.text);
  assert.equal(vm.runInContext("selected.corrections.line", h.context), undefined);
  h.window.receive({ type: "reviewSuggestion", data: { ...data, text: null } });
  assert.equal(vm.runInContext("selected.suggestions.line", h.context), undefined);
  h.window.receive({ type: "reviewSuggestion", data });
  h.window.receive({ type: "reviewSuggestion", data: { ...data, accepted: true } });
  assert.equal(vm.runInContext("selected.suggestions.line", h.context), undefined);
  assert.equal(vm.runInContext("selected.corrections.line", h.context), data.text);
});

test("the quiet import toggle is shown only in settings and saved there", async () => {
  const h = harness();
  await flush();
  assert.doesNotMatch(h.element("#content").innerHTML, /id="skip-quiet-imports"/);
  vm.runInContext('navigate("settings")', h.context);
  assert.match(h.element("#content").innerHTML, /id="skip-quiet-imports"[^>]*>/);
  assert.doesNotMatch(h.element("#content").innerHTML, /id="skip-quiet-imports"[^>]*checked/);
  h.element("#skip-quiet-imports").checked = true;
  await h.element("#save-settings").onclick();
  const save = h.requests.findLast((request) => request.action === "recognitionSettings");
  assert.equal(save.data.skipQuietImports, true);
  assert.equal(h.element("#skip-quiet-imports").checked, true);
});

test("switching settings sections keeps drafts and each save sends only its own fields", async () => {
  const h = harness();
  await flush();
  vm.runInContext('navigate("settings")', h.context);
  const markup = h.element("#content").innerHTML;
  assert.match(markup, /data-settings-section="transcription"[^>]*aria-current="true"/);

  h.element("#context-prompt").value = "Draft vocabulary";
  vm.runInContext('selectSettingsSection("models")', h.context);
  assert.equal(h.element("#settings-transcription").hidden, true);
  assert.equal(h.element("#settings-models").hidden, false);
  h.element("#model-path").value = " /path/to/model.bin ";
  await h.element("#verify-model").onclick();
  const modelSave = h.requests.findLast(({ action }) => action === "modelFileSettings");
  assert.deepEqual({ ...modelSave.data }, { modelPath: "/path/to/model.bin", modelDir: "" });

  vm.runInContext('selectSettingsSection("transcription")', h.context);
  assert.equal(h.element("#settings-transcription").hidden, false);
  assert.equal(h.element("#settings-models").hidden, true);
  await h.element("#save-settings").onclick();
  const recognitionSave = h.requests.findLast(({ action }) => action === "recognitionSettings");
  assert.equal(recognitionSave.data.prompt, "Draft vocabulary");
  assert.equal(Object.hasOwn(recognitionSave.data, "modelPath"), false);
  assert.equal(h.element("#content").innerHTML, markup);
});

test("home shows all sessions with grouping and a minimizable corner queue dock", async () => {
  const sessions = Array.from({ length: 8 }, (_, index) => ({
    id: `session-${index}`,
    title: `Session ${index}`,
    type: index % 2 === 0 ? "meeting" : "live",
    tags: index < 2 ? ["Planning"] : [],
    created: `2026-12-0${index + 1}`,
  }));
  const h = harness({ snapshot: { sessions } });
  await flush();
  assert.equal(h.element("#queue-dock").hidden, true);
  assert.match(h.element("#history-results").innerHTML, /data-open="session-0"/);
  assert.match(h.element("#history-results").innerHTML, /data-open="session-7"/);
  assert.equal(h.element("#sessions-count").textContent, "8");

  h.element("#history-group").onchange({ target: { value: "tag" } });
  assert.match(h.element("#history-results").innerHTML, /Planning/);
  assert.match(h.element("#history-results").innerHTML, /Untagged/);
  assert.equal(h.element("#history-group-wrap").dataset.active, "true");

  const jobs = Array.from({ length: 4 }, (_, index) => ({
    id: `job-${index}`, title: `Import ${index}`, state: "waiting",
  }));
  h.window.receive({ type: "jobs", data: [{ id: "completed", title: "Done clip", state: "completed" }, ...jobs] });
  assert.equal(h.element("#queue-dock").hidden, false);
  assert.equal(vm.runInContext("queueExpanded", h.context), false);
  assert.match(h.element("#queue-dock").innerHTML, /queue-dock-pill/);

  h.element("#queue-toggle").onclick();
  assert.equal(vm.runInContext("queueExpanded", h.context), true);
  assert.match(h.element("#queue-dock").innerHTML, /Import 3/);
  // Expanding Queue keeps grouping and sessions intact on Home.
  assert.equal(vm.runInContext("historyGroup", h.context), "tag");
  assert.match(h.element("#history-results").innerHTML, /Untagged/);

  h.element("#queue-toggle").onclick();
  assert.equal(vm.runInContext("queueExpanded", h.context), false);

  h.window.receive({ type: "jobs", data: [] });
  assert.equal(h.element("#queue-dock").hidden, true);
});

test("home command bar shows capture, inline import, and recording options while keeping drafts", async () => {
  const h = harness();
  await flush();
  const recording = h.element("#home-recording");
  const importing = h.element("#home-import");
  assert.equal(recording.hidden, false);
  assert.equal(importing.hidden, true);
  assert.match(h.element("#content").innerHTML, /class="command-bar"/);

  typeURL(h, "https://example.org/lecture");
  assert.equal(h.requests.some(({ action }) => action === "start" || action === "startMeeting"), false);
  assert.equal(h.element("#fetch-url").disabled, false);

  vm.runInContext('navigate("history")', h.context);
  vm.runInContext('navigate("new")', h.context);
  assert.equal(h.element("#media-url").value, "https://example.org/lecture");

  let focused = false;
  h.element("#audio-source").focus = () => { focused = true; };
  h.window.receive({ type: "chooseRecordingModel" });
  assert.equal(vm.runInContext("view", h.context), "new");
  assert.equal(recording.hidden, false);
  assert.equal(focused, true);
});

test("missing snapshot lists leave the fresh dashboard and queue usable", async () => {
  const h = harness({ snapshot: { sessions: null, jobs: null } });
  await flush();
  assert.match(h.element("#history-results").innerHTML, /No sessions yet/);
  assert.equal(h.element("#queue-dock").hidden, true);
});

test("the tensor indicator updates without rebuilding open settings", async () => {
  const h = harness();
  await flush();
  vm.runInContext('view = "settings"; renderSettings()', h.context);
  assert.match(h.element("#content").innerHTML, /Tensor acceleration status appears after Whisper loads/);

  const draft = h.element("#context-prompt");
  draft.value = "unsaved vocabulary";
  const settings = h.element("#content").innerHTML;
  h.window.receive({ type: "tensorAcceleration", data: "Tensor acceleration active" });
  assert.equal(h.element("#tensor-acceleration").textContent, "Tensor acceleration active");
  assert.equal(h.element("#content").innerHTML, settings);
  assert.equal(draft.value, "unsaved vocabulary");

  vm.runInContext('applySnapshot({ tensorAcceleration: "Tensor acceleration inactive" })', h.context);
  assert.match(h.element("#content").innerHTML, /Tensor acceleration inactive/);
});

test("file drags are accepted and resolve paths through the native bridge", async () => {
  const h = harness();
  await flush();
  const event = { dataTransfer: { types: ["Files"], files: [{ name: "lecture.mp3" }] },
    prevented: 0, preventDefault() { this.prevented++; } };
  h.listeners.get("dragover")(event);
  assert.equal(event.dataTransfer.dropEffect, "copy");
  h.listeners.get("drop")(event);
  await flush();
  assert.equal(event.prevented, 2);
  assert.equal(h.requests.at(-1).action, "droppedFiles");
  assert.equal(vm.runInContext("pending.size", h.context), 0);
  // The native reply carries absolute paths; probing and review use those paths.
  h.window.receive({ type: "files", data: ["/recordings/lecture.mp3"] });
  await flush();
  assert.ok(h.requests.some(r => r.action === "probe" && r.data === "/recordings/lecture.mp3"));
  assert.equal(vm.runInContext("view", h.context), "new");
  assert.equal(h.element("#home-import").hidden, false);
  assert.match(h.element("#files").innerHTML, /lecture.mp3/);
  assert.match(h.element("#files").innerHTML, /00:11/);
});

test("repeated drops deduplicate paths and preserve earlier selected files", async () => {
  const h = harness();
  await flush();
  h.window.receive({ type: "files", data: ["/first.wav", "/first.wav"] });
  await flush();
  h.window.receive({ type: "files", data: ["/first.wav", "/second.wav"] });
  await flush();
  assert.equal(vm.runInContext("files.length", h.context), 2);
  assert.equal(h.requests.filter(r => r.action === "probe").length, 2);
  h.window.receive({ type: "files", data: [] });
  assert.equal(vm.runInContext("files.length", h.context), 2);
});

test("text drags do not read a stale file pasteboard", async () => {
  const h = harness();
  await flush();
  const count = h.requests.length;
  h.listeners.get("drop")({ dataTransfer: { types: ["text/plain"] },
    preventDefault() { assert.fail("ordinary text drag was intercepted"); } });
  assert.equal(h.requests.length, count);
});

function typeURL(h, value) {
  const input = h.element("#media-url");
  input.value = value;
  input.oninput({ target: input });
}

test("home recording uses the selected audio source and the native start action", async () => {
  const h = harness();
  await flush();
  const source = h.element("#audio-source");
  source.value = "2";
  await source.onchange({ target: source });
  await h.element("#start-recording").onclick();
  const actions = h.requests.filter(r => r.action === "mode" || r.action === "start");
  assert.deepEqual(actions.map(r => [r.action, r.data]), [["mode", 2], ["start", null]]);
  assert.equal(vm.runInContext("state.live.mode", h.context), 2);
});

test("home updates preserve a media draft and do not rebuild the input panel", async () => {
  const h = harness();
  await flush();
  typeURL(h, "https://example.org/lecture");
  const page = h.element("#content").innerHTML;
  h.window.receive({ type: "jobs", data: [{ id: "job", title: "Lecture", state: "transcribing", progress: 0.5 }] });
  h.window.receive({ type: "sessions" });
  h.window.receive({ type: "model", data: { state: "reused", path: "/model.bin" } });
  await flush();
  assert.equal(h.element("#content").innerHTML, page);
  assert.equal(h.element("#media-url").value, "https://example.org/lecture");
  assert.equal(vm.runInContext("urlDraft", h.context), "https://example.org/lecture");
  assert.match(h.element("#queue-dock").innerHTML, /50%/);
});

test("editing a link during metadata lookup discards the stale result", async () => {
  const h = harness({ deferActions: ["metadata"] });
  await flush();
  typeURL(h, "https://example.org/first");
  const lookup = h.element("#fetch-url").onclick();
  const request = h.requests.at(-1);
  assert.equal(request.action, "metadata");
  typeURL(h, "https://example.org/second");
  h.window.receive({ type: "reply", data: { id: request.id, result: {
    url: "https://example.org/first", title: "First", duration: 60,
  } } });
  await lookup;
  assert.equal(vm.runInContext("urlMeta", h.context), null);
  assert.equal(h.element("#url-details").innerHTML, "");
  assert.equal(h.element("#fetch-url").disabled, false);
});

test("invalid media links stay in the form and never reach the native lookup", async () => {
  const h = harness();
  await flush();
  typeURL(h, "not a link");
  await h.element("#fetch-url").onclick();
  assert.equal(h.requests.filter(r => r.action === "metadata").length, 0);
  assert.equal(h.element("#url-error").hidden, false);
});

test("reviewed files enqueue from home and expand the corner queue dock", async () => {
  const h = harness();
  await flush();
  h.window.receive({ type: "files", data: ["/recordings/lecture.mp3"] });
  await flush();
  await h.element("#enqueue-files").onclick();
  const request = h.requests.find(r => r.action === "enqueue");
  assert.equal(request.data.kind, "file");
  assert.deepEqual(Array.from(request.data.sources), ["/recordings/lecture.mp3"]);
  assert.equal(vm.runInContext("files.length", h.context), 0);
  assert.equal(vm.runInContext("view", h.context), "new");
  assert.equal(vm.runInContext("queueExpanded", h.context), true);
});

test("session sorting and grouping preserve sessions and order within each group", async () => {
  const h = harness();
  await flush();
  const result = vm.runInContext(`(() => {
    const items = [
      { id: 'a', title: 'Meeting 10', created: '2026-10-02', type: 'file', duration: 30 },
      { id: 'b', title: 'Meeting 2', created: '2026-11-01', type: 'live', duration: 90 },
      { id: 'c', title: 'Meeting 3', created: '2026-11-05', type: 'file', duration: 60 },
    ];
    return JSON.stringify({
      titles: organizeSessions(items, 'title', 'none')[0].sessions.map(s => s.id),
      lengths: organizeSessions(items, 'longest', 'none')[0].sessions.map(s => s.id),
      months: organizeSessions(items, 'oldest', 'month').map(g => g.sessions.map(s => s.id)),
      sources: organizeSessions(items, 'newest', 'type').map(g => [g.title, g.sessions.map(s => s.id)]),
      original: items.map(s => s.id),
    });
  })()`, h.context);
  assert.deepEqual(JSON.parse(result), {
    titles: ['b', 'c', 'a'], lengths: ['b', 'c', 'a'],
    months: [['a'], ['b', 'c']],
    sources: [['Live recording', ['b']], ['Media file', ['c', 'a']]],
    original: ['a', 'b', 'c'],
  });
});

test("day grouping uses local calendar dates and preserves the selected session order", async () => {
  const h = harness();
  await flush();
  const result = vm.runInContext(`(() => {
    const items = [
      { id: 'late', title: 'Late meeting', created: new Date(2026, 10, 7, 23, 59).toISOString() },
      { id: 'early', title: 'Zulu meeting', created: new Date(2026, 10, 8, 0, 1).toISOString() },
      { id: 'afternoon', title: 'Alpha meeting', created: new Date(2026, 10, 8, 16).toISOString() },
    ];
    const grouped = sort => organizeSessions(items, sort, 'day').map(g => [g.key, g.sessions.map(s => s.id)]);
    return JSON.stringify({ newest: grouped('newest'), oldest: grouped('oldest'), title: grouped('title') });
  })()`, h.context);
  assert.deepEqual(JSON.parse(result), {
    newest: [['2026-11-08', ['afternoon', 'early']], ['2026-11-07', ['late']]],
    oldest: [['2026-11-07', ['late']], ['2026-11-08', ['early', 'afternoon']]],
    title: [['2026-11-08', ['afternoon', 'early']], ['2026-11-07', ['late']]],
  });
});

test("sort, group, and appearance choices are persisted through native preferences", async () => {
  const h = harness();
  await flush();
  vm.runInContext('navigate("history")', h.context);
  h.element("#history-sort").onchange({ target: { value: "title" } });
  h.element("#history-group").onchange({ target: { value: "day" } });
  vm.runInContext('navigate("settings")', h.context);
  h.element("#appearance").onchange({ target: { value: "dark" } });
  vm.runInContext('storage.setItem("colorScheme", "iris"); applyAppearance()', h.context);
  assert.equal(h.element("html").dataset.appearance, "dark");
  assert.equal(h.element("html").dataset.scheme, "iris");
  assert.deepEqual(h.requests.filter(r => r.action === "preference").map(r => [r.data.key, r.data.value]), [
    ["historySort", "title"], ["historyGroup", "day"], ["appearance", "dark"], ["colorScheme", "iris"],
  ]);
});

test("clearing an active queue requires confirmation and uses the native clear action", async () => {
  const h = harness({ snapshot: { jobs: [{ id: "job", title: "Lecture", state: "waiting" }] } });
  await flush();
  vm.runInContext('navigate("queue")', h.context);
  h.window.confirm = () => false;
  await h.element("#clear-queue").onclick();
  assert.equal(h.requests.some(r => r.action === "clearQueue"), false);
  h.window.confirm = () => true;
  await h.element("#clear-queue").onclick();
  assert.equal(h.requests.filter(r => r.action === "clearQueue").length, 1);
  assert.equal(vm.runInContext('state.jobs.length', h.context), 0);
});

test("file ranges preserve drafts and independently select source intervals", async () => {
  const h = harness();
  await flush();
  h.window.receive({ type: "files", data: ["/first.wav", "/second.wav"] });
  await flush();
  h.element("#file-range-0-start").oninput({ target: { value: "00:02.500" } });
  h.element("#file-range-0-end").oninput({ target: { value: "9" } });
  h.element("#file-range-1-end").oninput({ target: { value: "5" } });
  vm.runInContext('navigate("settings"); navigate("new")', h.context);
  assert.match(h.element("#files").innerHTML, /value="00:02.500"/);
  await h.element("#enqueue-files").onclick();
  const jobs = h.requests.filter(r => r.action === "enqueue").map(r => JSON.parse(JSON.stringify(r.data)));
  assert.deepEqual(jobs, [
    { sources: ["/first.wav"], kind: "file", range: { start: 2.5, end: 9 } },
    { sources: ["/second.wav"], kind: "file", range: { start: 0, end: 5 } },
  ]);
});

test("invalid ranges never enqueue files or links", async () => {
  const h = harness();
  await flush();
  h.window.receive({ type: "files", data: ["/first.wav"] });
  await flush();
  h.element("#file-range-0-end").oninput({ target: { value: "12" } });
  await h.element("#enqueue-files").onclick();
  assert.equal(h.requests.some(r => r.action === "enqueue"), false);
  assert.equal(vm.runInContext("files.length", h.context), 1);
  typeURL(h, "https://example.org/audio");
  await h.element("#fetch-url").onclick();
  h.element("#url-range-start").oninput({ target: { value: "30" } });
  h.element("#url-range-end").oninput({ target: { value: "20" } });
  await h.element("#enqueue-url").onclick();
  assert.equal(h.requests.some(r => r.action === "enqueue"), false);
  assert.equal(h.element("#enqueue-url").disabled, false);
});

test("partially queued files are removed so retry cannot duplicate successful imports", async () => {
  const h = harness({ deferActions: ["enqueue"] });
  await flush();
  h.window.receive({ type: "files", data: ["/first.wav", "/second.wav"] });
  await flush();
  const adding = h.element("#enqueue-files").onclick();
  const first = h.requests.at(-1);
  h.window.receive({ type: "reply", data: { id: first.id, result: null } });
  await flush();
  const second = h.requests.at(-1);
  h.window.receive({ type: "reply", data: { id: second.id, error: "File moved" } });
  await adding;
  assert.equal(vm.runInContext("files.length", h.context), 1);
  assert.equal(vm.runInContext("files[0].path", h.context), "/second.wav");
});

test("URL ranges survive background updates and reset when the URL changes", async () => {
  const h = harness();
  await flush();
  typeURL(h, "https://example.org/audio");
  await h.element("#fetch-url").onclick();
  h.element("#url-range-start").oninput({ target: { value: "1:00.250" } });
  h.element("#url-range-end").oninput({ target: { value: "2:00" } });
  h.window.receive({ type: "jobs", data: [] });
  vm.runInContext('navigate("settings"); navigate("new")', h.context);
  assert.match(h.element("#url-details").innerHTML, /value="1:00.250"/);
  await h.element("#enqueue-url").onclick();
  const job = h.requests.find(r => r.action === "enqueue");
  assert.deepEqual(JSON.parse(JSON.stringify(job.data.range)), { start: 60.25, end: 120 });
  vm.runInContext('navigate("new")', h.context);
  typeURL(h, "https://example.org/second");
  assert.equal(vm.runInContext("urlRange.start", h.context), "");
});

test("an in-flight URL enqueue cannot duplicate work or clear a newer link", async () => {
  const h = harness({ deferActions: ["enqueue"] });
  await flush();
  typeURL(h, "https://example.org/first");
  await h.element("#fetch-url").onclick();
  const adding = h.element("#enqueue-url").onclick();
  const request = h.requests.at(-1);
  vm.runInContext('navigate("settings"); navigate("new")', h.context);
  await h.element("#enqueue-url").onclick();
  assert.equal(h.requests.filter(r => r.action === "enqueue").length, 1);
  typeURL(h, "https://example.org/second");
  h.window.receive({ type: "reply", data: { id: request.id, result: null } });
  await adding;
  assert.equal(vm.runInContext("urlDraft", h.context), "https://example.org/second");
  assert.equal(vm.runInContext("view", h.context), "new");
});

test("sign-in saves only browser choices and invalidates stale metadata", async () => {
  const h = harness({ deferActions: ["metadata"] });
  await flush();
  typeURL(h, "https://example.org/private");
  const lookup = h.element("#fetch-url").onclick();
  const request = h.requests.at(-1);
  vm.runInContext('navigate("settings", "media")', h.context);
  h.element("#cookie-browser").value = "chrome";
  h.element("#cookie-profile").value = "Profile 1";
  await h.element("#save-url-auth").onclick();
  const saved = h.requests.find(r => r.action === "urlAuth");
  assert.deepEqual(JSON.parse(JSON.stringify(saved.data)), { browser: "chrome", profile: "Profile 1" });
  h.window.receive({ type: "reply", data: { id: request.id, result: { url: "https://example.org/private", title: "Old", duration: 60 } } });
  await lookup;
  assert.equal(vm.runInContext("urlMeta", h.context), null);
  h.element("#cookie-browser").value = "";
  h.element("#cookie-browser").onchange();
  await h.element("#save-url-auth").onclick();
  assert.equal(vm.runInContext("state.settings.urlAuth.browser", h.context), "");
  assert.equal(h.element("#cookie-profile").value, "");
});

test("sign-in failures open the helper in Media imports and preserve the link", async () => {
  const h = harness({ deferActions: ["metadata"] });
  await flush();
  assert.doesNotMatch(h.element("#content").innerHTML, /id="url-sign-in"/);
  typeURL(h, "https://example.org/private");
  let prevented = false;
  h.element("#media-url").onkeydown({ key: "Enter", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  const request = h.requests.at(-1);
  h.window.receive({ type: "reply", data: { id: request.id, error: "Sign in to confirm your age", errorCode: "urlSignInRequired" } });
  await flush();
  assert.equal(vm.runInContext("view", h.context), "settings");
  assert.equal(vm.runInContext("settingsSection", h.context), "media");
  assert.match(h.element("#content").innerHTML, /<details id="url-sign-in"[^>]+ open>/);
  assert.match(h.element("#content").innerHTML, /Sign in to confirm your age/);
  assert.match(h.element("#content").innerHTML, /id="sign-in-url" readonly value="https:\/\/example\.org\/private"/);
  let focusedURL = false;
  h.element("#media-url").focus = () => { focusedURL = true; };
  h.element("#url-sign-in-return").onclick();
  assert.equal(vm.runInContext("view", h.context), "new");
  assert.equal(focusedURL, true);
  assert.equal(vm.runInContext("urlDraft", h.context), "https://example.org/private");
  assert.match(h.element("#content").innerHTML, /value="https:\/\/example\.org\/private"/);
});

test("late sign-in errors can be recovered after leaving the import view", async () => {
  const h = harness({ deferActions: ["metadata"], results: {
    get: { id: "saved", title: "Lecture", type: "live", created: "2026-12-01", source: "Microphone" },
  } });
  await flush();
  typeURL(h, "https://example.org/private");
  const lookup = h.element("#fetch-url").onclick();
  const request = h.requests.at(-1);
  vm.runInContext('navigate("settings")', h.context);
  h.window.receive({ type: "reply", data: { id: request.id, error: "Authentication failed", errorCode: "urlSignInRequired" } });
  await lookup;
  assert.equal(vm.runInContext("view", h.context), "settings");
  assert.equal(h.element("#error-sign-in").hidden, false);
  h.element("#error-sign-in").onclick();
  assert.match(h.element("#content").innerHTML, /<details id="url-sign-in"[^>]+ open>/);
  assert.equal(h.element("#error").hidden, true);

  await vm.runInContext('openSession("saved")', h.context);
  assert.equal(vm.runInContext("view", h.context), "session");
  vm.runInContext('navigate("settings", "media")', h.context);
  assert.doesNotMatch(h.element("#content").innerHTML, /Authentication failed|id="url-sign-in-return"/);
});

test("ordinary link errors stay in the import form", async () => {
  const h = harness({ deferActions: ["metadata"] });
  await flush();
  typeURL(h, "https://example.org/login");
  const lookup = h.element("#fetch-url").onclick();
  const request = h.requests.at(-1);
  h.window.receive({ type: "reply", data: { id: request.id, error: "Network error for https://example.org/login" } });
  await lookup;
  assert.equal(vm.runInContext("view", h.context), "new");
  assert.equal(h.element("#url-error").hidden, false);
  assert.match(h.element("#url-error").textContent, /Network error/);
});

test("URL queue sign-in recovery uses the failed job URL without replacing the import draft", async () => {
  const old = { id: "old", state: "failed", kind: "url", source: "https://example.org/old", urlSignInRequired: true };
  const downloading = { id: "current", state: "downloading", kind: "url", source: "https://example.org/watch" };
  const h = harness({ snapshot: { jobs: [old, downloading] } });
  await flush();
  assert.equal(vm.runInContext("view", h.context), "new");
  typeURL(h, "https://example.org/draft");
  vm.runInContext('navigate("queue")', h.context);
  assert.equal(vm.runInContext("queueExpanded", h.context), true);
  assert.match(h.element("#queue-dock").innerHTML, /data-repair-sign-in="old"/);
  h.window.receive({ type: "jobs", data: [old, { ...downloading, state: "failed", urlSignInRequired: true, error: "Could not read cookies" }] });
  assert.equal(vm.runInContext("view", h.context), "settings");
  assert.match(h.element("#content").innerHTML, /id="sign-in-url" readonly value="https:\/\/example\.org\/watch"/);
  assert.match(h.element("#content").innerHTML, /Back to queue/);
  h.element("#url-sign-in-return").onclick();
  assert.equal(vm.runInContext("view", h.context), "new");
  assert.equal(vm.runInContext("queueExpanded", h.context), true);
  assert.match(h.element("#queue-dock").innerHTML, /data-repair-sign-in="current"/);
  assert.equal(vm.runInContext("urlDraft", h.context), "https://example.org/draft");
});

test("timestamp parsing rejects malformed, negative, and nonfinite times", async () => {
  const h = harness();
  await flush();
  for (const raw of ["-1", "1:60", "1:60:00", "NaN", "Infinity", "1e2", "1:2:3:4", "1.1234", "9223372037"]) {
    assert.throws(() => vm.runInContext(`parseTimestamp(${JSON.stringify(raw)})`, h.context));
  }
  assert.equal(vm.runInContext('parseTimestamp("01:02:03.250")', h.context), 3723.25);
  assert.throws(() => vm.runInContext('readRange({start: "", end: "0"}, 60)', h.context));
});

test("Zen is saved by name and launches its own browser with a copyable URL", async () => {
  const h = harness();
  await flush();
  typeURL(h, "https://example.org/private?item=1");
  vm.runInContext('navigate("settings", "media")', h.context);
  assert.match(h.element("#content").innerHTML, /id="sign-in-url" readonly value="https:\/\/example\.org\/private\?item=1"/);
  h.element("#cookie-browser").value = "zen";
  h.element("#cookie-browser").onchange();
  h.element("#cookie-profile").value = "/profiles/zen/default";
  await h.element("#open-sign-in").onclick();
  await h.element("#copy-sign-in-url").onclick();
  await h.element("#save-url-auth").onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.find(r => r.action === "openSignIn").data)), {browser: "zen", url: "https://example.org/private?item=1"});
  assert.equal(h.requests.find(r => r.action === "copySignInURL").data, "https://example.org/private?item=1");
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.find(r => r.action === "urlAuth").data)), {browser: "zen", profile: "/profiles/zen/default"});
});

test("Dia and other browsers use chosen cookie exports and clear them when disabled", async () => {
  const h = harness();
  await flush();
  vm.runInContext('navigate("settings", "media")', h.context);
  h.element("#cookie-browser").value = "dia";
  h.element("#cookie-browser").onchange();
  assert.equal(h.element("#cookie-file-field").hidden, false);
  assert.equal(h.element("#cookie-profile-field").hidden, true);
  await h.element("#save-url-auth").onclick();
  assert.equal(h.requests.some(r => r.action === "urlAuth"), false);
  await h.element("#choose-cookies").onclick();
  assert.equal(h.requests.at(-1).action, "pickCookies");
  h.window.receive({ type: "cookiesFile", data: ["/exports/cookies.txt"] });
  await h.element("#save-url-auth").onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.find(r => r.action === "urlAuth").data)), {browser: "dia", profile: "", cookiesFile: "/exports/cookies.txt"});
  h.element("#cookie-browser").value = "other";
  h.element("#cookie-browser").onchange();
  await h.element("#open-sign-in").onclick();
  assert.equal(h.requests.at(-1).data.browser, "other");
  h.element("#cookie-browser").value = "";
  h.element("#cookie-browser").onchange();
  await h.element("#save-url-auth").onclick();
  assert.equal(h.element("#cookie-file").value, "");
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.filter(r => r.action === "urlAuth").at(-1).data)), {browser: "", profile: ""});
});

test("fetched transcript names can be edited and survive navigation, updates, and refetching", async () => {
  const h = harness();
  await flush();
  typeURL(h, "https://example.org/lecture");
  await h.element("#fetch-url").onclick();
  assert.equal(vm.runInContext("urlTitle", h.context), "Lecture");
  h.element("#url-title").oninput({ target: { value: "My seminar & notes" } });
  h.window.receive({ type: "jobs", data: [] });
  vm.runInContext('navigate("settings"); navigate("new")', h.context);
  assert.match(h.element("#url-details").innerHTML, /value="My seminar &amp; notes"/);
  await h.element("#fetch-url").onclick();
  assert.equal(vm.runInContext("urlTitle", h.context), "My seminar & notes");
  await h.element("#enqueue-url").onclick();
  assert.equal(h.requests.find(r => r.action === "enqueue").data.title, "My seminar & notes");
  assert.equal(vm.runInContext("urlTitle", h.context), null);
});

test("blank names use the source title and new links reset the name draft", async () => {
  const h = harness();
  await flush();
  typeURL(h, "https://example.org/lecture");
  await h.element("#fetch-url").onclick();
  h.element("#url-title").oninput({ target: { value: "   " } });
  await h.element("#enqueue-url").onclick();
  assert.equal(h.requests.find(r => r.action === "enqueue").data.title, "");
  vm.runInContext('navigate("new")', h.context);
  typeURL(h, "https://example.org/second");
  await h.element("#fetch-url").onclick();
  assert.equal(vm.runInContext("urlTitle", h.context), "Lecture");
});

test("download progress appears in minimized and expanded queue dock with bytes, speed, and ETA", async () => {
  const h = harness();
  await flush();
  const job = { id: "download", title: "Lecture", state: "downloading", progress: 0, download: { status: "downloading", downloaded: 1048576, total: 4194304, speed: 524288, eta: 6 } };
  h.window.receive({ type: "jobs", data: [job] });
  assert.match(h.element("#queue-dock").innerHTML, /25%/);
  assert.match(h.element("#queue-dock").innerHTML, /width:25%/);

  h.element("#queue-toggle").onclick();
  const expanded = h.element("#queue-dock").innerHTML;
  assert.match(expanded, /25%/);
  assert.match(expanded, /1\.0 MiB of 4\.0 MiB/);
  assert.match(expanded, /512\.0 KiB\/s/);
  assert.match(expanded, /ETA 00:06/);

  job.download.total = 0;
  h.window.receive({ type: "jobs", data: [job] });
  const indeterminate = h.element("#queue-dock").innerHTML;
  assert.match(indeterminate, /is-indeterminate/);
  assert.doesNotMatch(indeterminate, /25%|0%/);
});

const pickerModels = {
  model: { id: "large-v3-turbo", path: "/turbo.bin" },
  modelCatalog: [
    { id: "large-v3-turbo", use: "Full Turbo", name: "Whisper Large v3 Turbo", bytes: 1624555275 },
    { id: "small-q5", use: "Low memory", name: "Whisper Small Q5", bytes: 190085487 },
    { id: "large-v3", use: "Higher accuracy", name: "Whisper Large v3", bytes: 3095033483 },
  ],
  modelInventory: { statuses: {
    "large-v3-turbo": { path: "/turbo.bin" },
    "small-q5": { path: "/small.bin", managed: true },
  }, download: {} },
};

test("a live model override is used once and leaves the default selected", async () => {
  const h = harness({ snapshot: pickerModels });
  await flush();
  assert.match(h.element("#home-recording").innerHTML, /value="large-v3-turbo" selected/);
  assert.doesNotMatch(h.element("#home-recording").innerHTML, /value="large-v3"/);
  h.element("#recording-model").onchange({ target: { value: "small-q5" } });
  await h.element("#start-recording").onclick();
  assert.equal(h.requests.find(r => r.action === "start").data, "small-q5");
  assert.match(h.element("#home-recording").innerHTML, /value="large-v3-turbo" selected/);
});

test("ask each time requires an installed model in file and URL review", async () => {
  const h = harness({ snapshot: { ...pickerModels, settings: { language: "auto", askModel: true } } });
  await flush();
  h.window.receive({ type: "files", data: ["/first.wav"] });
  await flush();
  await h.element("#enqueue-files").onclick();
  assert.equal(h.requests.some(r => r.action === "enqueue"), false);
  h.element("#files-model").onchange({ target: { value: "small-q5" } });
  await h.element("#enqueue-files").onclick();
  assert.equal(h.requests.find(r => r.action === "enqueue").data.modelId, "small-q5");

  vm.runInContext('navigate("new")', h.context);
  typeURL(h, "https://example.org/audio");
  await h.element("#fetch-url").onclick();
  await h.element("#enqueue-url").onclick();
  assert.equal(h.requests.filter(r => r.action === "enqueue").length, 1);
  h.element("#url-model").onchange({ target: { value: "large-v3-turbo" } });
  await h.element("#enqueue-url").onclick();
  assert.equal(h.requests.findLast(r => r.action === "enqueue").data.modelId, "large-v3-turbo");
});

test("model downloads and the default preference use the chosen model IDs", async () => {
  const h = harness({ snapshot: pickerModels });
  await flush();
  vm.runInContext('navigate("settings")', h.context);
  assert.match(h.element("#model-library").innerHTML, /data-model-download="large-v3"/);
  assert.match(h.element("#model-library").innerHTML, /data-model-remove="small-q5"/);
  await h.element("#model-default").onchange({ target: { value: "small-q5" } });
  assert.equal(h.requests.find(r => r.action === "modelPreference").data.id, "small-q5");
  await vm.runInContext('changeInstalledModel({ disabled: false }, "downloadModel", "large-v3")', h.context);
  assert.equal(h.requests.find(r => r.action === "downloadModel").data, "large-v3");
});

test("settings default to Taglish and mark Everyday & live as the default model", async () => {
  const model = { id: "large-v3-turbo-q5", use: "Everyday & live", name: "Whisper Large v3 Turbo Q5", bytes: 574041195 };
  const h = harness({ snapshot: { model: { id: model.id, state: "missing" }, settings: {}, defaultModelId: model.id, modelCatalog: [model] } });
  await flush();
  assert.equal(h.element("#home-model-notice").hidden, false);
  assert.match(h.element("#home-model-notice").innerHTML, /Download Whisper Large v3 Turbo Q5 \(547\.4 MiB\)/);
  vm.runInContext('navigate("settings")', h.context);
  assert.match(h.element("#content").innerHTML, /<option value="taglish">Taglish \(English and Tagalog\)<\/option>/);
  assert.equal(h.element("#language").value, "taglish");
  assert.match(h.element("#model-library").innerHTML, /<strong>Everyday &amp; live<\/strong><span class="model-tag">Default<\/span>/);
  await h.element("#save-settings").onclick();
  assert.equal(h.requests.findLast((r) => r.action === "recognitionSettings").data.language, "taglish");
});


function showMeeting(h, id = "meeting", meeting = {}) {
  vm.runInContext(`selected = ${JSON.stringify({ id, type: "meeting", title: "Planning meeting", source: "Microphone + system audio", created: "2026-11-15", status: "completed", duration: 60, segments: [], corrections: {}, suggestions: {}, meeting })}; view = "session"; renderSession(); selected.segments.push({ id: "line", text: "We will ship on Friday." }); syncMeetingWorkspace()`, h.context);
}
const summaryReady = { available: true, ready: true, modelId: "qwen3.5-4b" };

test("meeting provider settings save an API key without putting it back in the dashboard", async () => {
  const providers = [
    { id: "gemini", name: "Google Gemini", defaultModel: "gemini-3.8-flash", hasKey: false },
    { id: "openai", name: "OpenAI", defaultModel: "gpt-5.4-mini", hasKey: false },
    { id: "anthropic", name: "Anthropic Claude", defaultModel: "claude-haiku-5-5", hasKey: false },
  ];
  const result = { provider: "gemini", model: "gemini-3.1-flash-lite", providers: [{ ...providers[0], hasKey: true }, ...providers.slice(1)] };
  const h = harness({ snapshot: { meetingProviders: { provider: "", model: "", providers } }, results: { meetingProvider: result } });
  await flush();
  vm.runInContext('navigate("settings")', h.context);
  assert.match(h.element("#content").innerHTML, /Local · Qwen3.5 4B Q4/);
  assert.match(h.element("#content").innerHTML, /Google Gemini/);
  assert.match(h.element("#content").innerHTML, /OpenAI/);
  assert.match(h.element("#content").innerHTML, /Anthropic Claude/);
  const select = h.element("#meeting-provider"), key = h.element("#meeting-provider-key");
  select.value = "anthropic";
  select.onchange();
  assert.match(h.element("#meeting-provider-key-help").textContent, /Claude Console API key and separate API billing/);
  select.value = "gemini";
  select.onchange();
  assert.equal(h.element("#save-meeting-provider").disabled, true);
  key.value = "test-key";
  key.oninput();
  h.element("#meeting-provider-model").value = result.model;
  await h.element("#save-meeting-provider").onclick();
  assert.equal(h.requests.findLast((r) => r.action === "meetingProvider").data.key, "test-key");
  assert.equal(key.value, "");
  assert.equal(h.element("#remove-meeting-provider-key").hidden, false);
  assert.match(h.element("#meeting-provider-key-help").textContent, /Keychain/);
});

test("meeting prompts can be edited, saved independently of recognition, and reset by mode", async () => {
  const defaults = { summary: "Default summary", enhancement: "Default enhancement" };
  const settings = { language: "en", meetingPrompts: { summary: "Saved summary" } };
  const h = harness({ snapshot: { meetingPromptDefaults: defaults, settings }, results: {
    meetingPrompts: ({ summary, enhancement }) => Object.fromEntries(
      Object.entries({ summary, enhancement }).filter(([id, text]) => text.trim() && text !== defaults[id]),
    ),
  } });
  await flush();
  vm.runInContext('navigate("settings")', h.context);
  const summary = h.element("#meeting-prompt-summary"), enhancement = h.element("#meeting-prompt-enhancement");
  const save = h.element("#save-meeting-prompts");
  assert.equal(summary.value, "Saved summary");
  assert.equal(enhancement.value, defaults.enhancement);
  assert.equal(save.disabled, true);
  enhancement.value = "Add dates.\nKeep the original wording.";
  enhancement.oninput();
  vm.runInContext('navigate("history"); navigate("settings")', h.context);
  assert.equal(enhancement.value, "Add dates.\nKeep the original wording.");
  const vocabulary = h.element("#context-prompt");
  vocabulary.value = "Unsaved vocabulary";
  await save.onclick();
  assert.equal(vocabulary.value, "Unsaved vocabulary");
  assert.equal(save.disabled, true);
  h.element("#reset-meeting-prompt-summary").onclick();
  assert.equal(summary.value, defaults.summary);
  await save.onclick();
  const payload = h.requests.findLast((request) => request.action === "meetingPrompts").data;
  assert.equal(payload.summary, defaults.summary);
  assert.equal(payload.enhancement, "Add dates.\nKeep the original wording.");
  assert.equal(vm.runInContext('state.settings.meetingPrompts.summary', h.context), undefined);
  assert.equal(save.disabled, true);
});

test("document note styles save, survive navigation, and restore custom prompts", async () => {
  const defaults = { summary: "Default summary", enhancement: "Default enhancement" };
  const h = harness({ snapshot: {
    meetingPromptDefaults: defaults,
    settings: { meetingPrompts: { enhancement: "My custom prompt" } },
  }, results: { meetingPrompts: (data) => data } });
  await flush();
  vm.runInContext('navigate("settings")', h.context);
  const style = h.element("#meeting-document-style");
  const save = h.element("#save-meeting-prompts");
  for (const value of ["topic-document", "topic-document-v2", ""]) {
    style.value = value;
    style.onchange();
    assert.equal(h.element("#meeting-custom-prompts").hidden, !!value);
    assert.equal(save.disabled, false);
    vm.runInContext('navigate("history"); navigate("settings")', h.context);
    assert.equal(style.value, value);
    await save.onclick();
    const data = h.requests.findLast((request) => request.action === "meetingPrompts").data;
    assert.equal(data.documentStyle, value);
    assert.equal(data.enhancement, "My custom prompt");
    assert.equal(save.disabled, true);
  }
});

test("hosted enhancement sends a provider-scoped request only after confirmation", async () => {
  let allowed = false;
  const prompts = [];
  const modelId = "gemini-3.8-flash";
  const h = harness({ snapshot: { meetingSummary: { available: true, ready: true, provider: "gemini", providerName: "Google Gemini", modelId } },
    confirm: (prompt) => { prompts.push(prompt); return allowed; } });
  await flush();
  showMeeting(h);
  assert.equal(h.element("#summarize-meeting").textContent, "Enhance with Google Gemini");
  await h.element("#summarize-meeting").onclick();
  assert.match(prompts[0], /send this meeting’s notes and transcript text to Google Gemini/);
  assert.equal(h.requests.some((r) => r.action === "summarizeMeeting"), false);
  allowed = true;
  await h.element("#summarize-meeting").onclick();
  const { data } = h.requests.findLast((r) => r.action === "summarizeMeeting");
  assert.equal(data.id, "meeting");
  assert.equal(data.provider, "gemini");
  assert.equal(data.model, modelId);
});

test("a failed Gemini enhancement explains what happened in both notebook tabs", async () => {
  const h = harness({ deferActions: ["summarizeMeeting"], snapshot: { meetingSummary: {
    available: true, ready: true, provider: "gemini", providerName: "Google Gemini", modelId: "gemini-3.8-flash",
  } } });
  await flush();
  showMeeting(h);
  const generate = h.element("#summarize-meeting").onclick();
  await flush();
  const request = h.requests.findLast((r) => r.action === "summarizeMeeting");
  h.window.receive({ type: "reply", data: { id: request.id, error: "Google Gemini reached its output limit before finishing the notes." } });
  await generate;
  const status = h.element("#meeting-summary-status");
  assert.match(status.textContent, /Enhancement failed.*Google Gemini reached its output limit/);
  h.element("#enhanced-notes-tab").onclick();
  assert.match(status.textContent, /Enhancement failed.*Google Gemini reached its output limit/);
  assert.equal(h.requests.filter((r) => r.action === "summarizeMeeting").length, 1);
});

test("ChatGPT plan sign-in loads account models and saves the selected account", async () => {
  const providers = [{ id: "chatgpt", name: "ChatGPT plan" }];
  const accounts = [{ id: "account-1", label: "first@example.com · Account 1", authorized: true, signedIn: true,
    models: [{ id: "first-model", name: "First model" }, { id: "second-model", name: "Second model" }] }];
  const alerts = [];
  const h = harness({ snapshot: { meetingProviders: { providers } }, alert: (text) => alerts.push(text), results: {
    chatGPTAccount: { selected: "account-1", welcome: true, providers, chatGPTAccounts: accounts },
    meetingProvider: { provider: "chatgpt", account: "account-1", model: "second-model", providers, chatGPTAccounts: accounts },
  } });
  await flush();
  vm.runInContext('navigate("settings")', h.context);
  h.element("#meeting-provider").value = "chatgpt";
  h.element("#meeting-provider").onchange();
  assert.match(h.element("#content").innerHTML, /Continue with ChatGPT/);
  assert.equal(h.element("#meeting-provider-fields").hidden, true);
  assert.equal(h.element("#save-meeting-provider").disabled, true);
  await h.element("#connect-chatgpt").onclick();
  assert.equal(h.requests.findLast((r) => r.action === "chatGPTAccount").data.operation, "signIn");
  assert.match(alerts[0], /Your ChatGPT plan is connected/);
  assert.equal(h.element("#meeting-chatgpt-account").value, "account-1");
  assert.equal(h.element("#meeting-chatgpt-model").value, "first-model");
  assert.match(h.element("#meeting-chatgpt-model").innerHTML, /Second model/);
  h.element("#meeting-chatgpt-model").value = "second-model";
  await h.element("#save-meeting-provider").onclick();
  const { data } = h.requests.findLast((r) => r.action === "meetingProvider");
  assert.deepEqual(JSON.parse(JSON.stringify(data)), { provider: "chatgpt", account: "account-1", model: "second-model", key: "" });
});

test("ChatGPT enhancement confirms the account and gives usage limits a manage action", async () => {
  const summary = { available: true, ready: true, provider: "chatgpt", providerName: "ChatGPT", modelId: "first-model",
    account: "account-1", accountLabel: "first@example.com · Account 1" };
  const h = harness({ snapshot: { meetingSummary: summary }, confirm: (message) => /plan or credits for first@example\.com/.test(message) });
  await flush();
  showMeeting(h);
  await h.element("#summarize-meeting").onclick();
  assert.equal(h.requests.findLast((r) => r.action === "summarizeMeeting").data.account, "account-1");
  h.window.receive({ type: "meetingSummary", data: { ...summary, ready: false, usageLimited: true } });
  assert.equal(h.element("#summarize-meeting").disabled, true);
  assert.match(h.element("#meeting-summary-status").textContent, /usage limit reached/);
  await h.element("#manage-meeting-usage").onclick();
  assert.equal(h.requests.at(-1).action, "manageChatGPTUsage");
});

test("clicking meeting opens a blank meeting notepad view without starting recording", async () => {
  const blankMeeting = { id: "meeting-notepad", title: "Untitled meeting", type: "meeting", status: "draft", created: "2026-12-01T00:00:00Z", segments: [], meeting: {} };
  const h = harness({ snapshot: { ...pickerModels, settings: { language: "auto", askModel: true } }, results: { createMeetingNote: blankMeeting, get: blankMeeting } });
  await flush();
  // Opening a meeting notepad works even before a recording model is picked.
  assert.equal(h.element("#start-meeting").disabled, false);
  assert.equal(h.element("#start-recording").disabled, true);
  await h.element("#start-meeting").onclick();
  assert.ok(h.requests.some(r => r.action === "createMeetingNote"));
  assert.equal(h.requests.some(r => r.action === "start" || r.action === "startMeeting"), false);
  assert.equal(vm.runInContext("view", h.context), "session");
  assert.equal(vm.runInContext("selected.id", h.context), "meeting-notepad");
  assert.equal(vm.runInContext("sessionViewMode(selected)", h.context), "notes");
  assert.equal(h.element("#start-session-recording").hidden, false);
});

test("meeting notes preserve a local draft through native updates and navigation", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady } });
  await flush();
  showMeeting(h, "meeting", { notes: "Saved note" });
  h.element("#meeting-notes").oninput({ target: { value: "My unsaved note" } });
  h.element("#meeting-notes").value = "My unsaved note";
  const page = h.element("#content").innerHTML;
  h.window.receive({ type: "meeting", data: { sessionId: "meeting", meeting: { notes: "Saved note", summary: "New summary" } } });
  h.window.receive({ type: "meetingSummary", data: { ...summaryReady, busy: true, sessionId: "another" } });
  assert.equal(h.element("#content").innerHTML, page);
  assert.equal(h.element("#meeting-notes").value, "My unsaved note");
  assert.equal(h.element("#summarize-meeting").disabled, true);
  vm.runInContext('navigate("history")', h.context);
  showMeeting(h, "meeting", { notes: "Saved note" });
  assert.equal(h.element("#meeting-notes").value, "My unsaved note");
  assert.equal(h.element("#meeting-notes-status").textContent, "Saving…");
  const savedDraft = h.requests.findLast(r => r.action === "preference" && r.data.key === "meetingDrafts");
  assert.equal(JSON.parse(savedDraft.data.value).meeting, "My unsaved note");
});

test("meeting drafts restore after reopening and save failures keep them editable", async () => {
  const h = harness({ deferActions: ["saveMeetingNotes"], preferences: { meetingDrafts: JSON.stringify({ meeting: "Restored draft" }) } });
  await flush();
  showMeeting(h, "meeting", { notes: "Saved" });
  assert.equal(h.element("#meeting-notes").value, "Restored draft");
  const saving = h.element("#meeting-notes").onkeydown({ metaKey: true, key: "Enter", preventDefault() {} });
  const request = h.requests.at(-1);
  assert.equal(request.action, "saveMeetingNotes");
  assert.equal(request.data.notes, "Restored draft");
  h.window.receive({ type: "reply", data: { id: request.id, error: "Disk is full" } });
  await saving;
  assert.equal(h.element("#meeting-notes-status").textContent, "Disk is full");
  assert.equal(h.element("#retry-save-notes").hidden, false);
  assert.equal(h.element("#retry-save-notes").disabled, false);
  assert.equal(vm.runInContext('meetingDrafts.get("meeting")', h.context), "Restored draft");
  h.element("#retry-save-notes").onclick();
  assert.equal(h.requests.filter((r) => r.action === "saveMeetingNotes").length, 2);
});

test("saving notes never clears text entered while the save is in flight", async () => {
  const h = harness({ deferActions: ["saveMeetingNotes"] });
  await flush();
  showMeeting(h);
  h.element("#meeting-notes").oninput({ target: { value: "First draft" } });
  const saving = h.element("#meeting-notes").onkeydown({ metaKey: true, key: "Enter", preventDefault() {} });
  const request = h.requests.at(-1);
  h.element("#meeting-notes").oninput({ target: { value: "Newer draft" } });
  h.window.receive({ type: "reply", data: { id: request.id, result: { notes: "First draft" } } });
  await saving;
  assert.equal(vm.runInContext('selected.meeting.notes', h.context), "First draft");
  assert.equal(vm.runInContext('meetingDrafts.get("meeting")', h.context), "Newer draft");
  assert.equal(h.element("#meeting-notes-status").textContent, "Saving…");
});

test("summary saves notes first, prevents duplicates, and does not update a different session", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["saveMeetingNotes", "summarizeMeeting"] });
  await flush();
  showMeeting(h);
  h.element("#meeting-notes").oninput({ target: { value: "Important context" } });
  const generating = h.element("#summarize-meeting").onclick();
  const save = h.requests.at(-1);
  assert.equal(save.action, "saveMeetingNotes");
  assert.equal(h.requests.some(r => r.action === "summarizeMeeting"), false);
  h.window.receive({ type: "reply", data: { id: save.id, result: { notes: "Important context" } } });
  await flush();
  const summary = h.requests.at(-1);
  assert.equal(summary.action, "summarizeMeeting");
  assert.equal(summary.data.id, "meeting");
  assert.equal(summary.data.provider, "");
  await h.element("#summarize-meeting").onclick();
  assert.equal(h.requests.filter(r => r.action === "summarizeMeeting").length, 1);
  showMeeting(h, "another", { notes: "Other notes", summary: "Other summary" });
  h.window.receive({ type: "reply", data: { id: summary.id, result: { notes: "Important context", summary: "Original meeting summary" } } });
  await generating;
  assert.equal(vm.runInContext('selected.meeting.summary', h.context), "Other summary");
  h.element("#enhanced-notes-tab").onclick();
  assert.equal(h.element("#meeting-summary").innerHTML.trim(), "<p>Other summary</p>");
});

test("summary cancellation survives navigation and generated HTML stays text", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady } });
  await flush();
  showMeeting(h, "meeting", { summary: "<img src=x onerror=alert(1)>\n## Decisions" });
  h.element("#enhanced-notes-tab").onclick();
  assert.match(h.element("#meeting-summary").innerHTML, /<p>&lt;img src=x onerror=alert\(1\)&gt;<\/p>\s*<h3>Decisions<\/h3>/);
  h.window.receive({ type: "meetingSummary", data: { ...summaryReady, busy: true, sessionId: "meeting" } });
  assert.equal(h.element("#cancel-meeting-summary").hidden, false);
  vm.runInContext('navigate("history")', h.context);
  showMeeting(h);
  assert.equal(h.element("#cancel-meeting-summary").hidden, false);
  await h.element("#cancel-meeting-summary").onclick();
  assert.equal(h.requests.findLast(r => r.action === "cancelMeetingSummary").data, "meeting");
});

test("meeting sharing saves the latest notes and keeps transcript export separate", async () => {
  const h = harness({ results: { saveMeetingNotes: data => ({ notes: data.notes }) } });
  await flush();
  showMeeting(h);
  h.element("#meeting-notes").oninput({ target: { value: "Share this note" } });
  await h.element("#copy-meeting").onclick();
  const copy = h.requests.findLast(r => r.action === "copy");
  assert.deepEqual(JSON.parse(JSON.stringify(copy.data)), { id: "meeting", format: "md", mode: "meeting-original" });
  await h.element("#copy-transcript").onclick();
  const transcript = h.requests.findLast(r => r.action === "copy");
  assert.equal(transcript.data.format, "txt");
  assert.notEqual(transcript.data.mode, "meeting");
});

test("meeting model setup downloads the summary model and stale summaries ask for regeneration", async () => {
  const h = harness({ snapshot: { meetingSummary: { ...summaryReady, ready: false } } });
  await flush();
  showMeeting(h);
  assert.equal(h.element("#summarize-meeting").disabled, true);
  assert.equal(h.element("#meeting-summary-setup").hidden, false);
  await h.element("#download-meeting-model").onclick();
  assert.equal(h.requests.findLast(r => r.action === "downloadModel").data, summaryReady.modelId);
  h.window.receive({ type: "meetingSummary", data: summaryReady });
  assert.equal(h.element("#summarize-meeting").disabled, false);
  h.window.receive({ type: "meeting", data: { sessionId: "meeting", meeting: { summary: "Old summary", summaryStale: true } } });
  assert.match(h.element("#meeting-summary-status").textContent, /Re-enhance/);
  h.window.receive({ type: "live", data: { active: true, sessionId: "different", state: "recording", started: new Date().toISOString() } });
  assert.equal(h.element("#summarize-meeting").disabled, true);
});


test("background transcript capture never scrolls notes mode and only follows an open transcript", async () => {
  const h = harness();
  await flush();
  showMeeting(h);
  vm.runInContext(`
    const originalQuery = document.querySelector;
    document.querySelector = selector => selector === ".segment textarea" ? null : originalQuery(selector);
    insertSegment = () => {};
    document.activeElement = document.querySelector("#meeting-notes");
    content.scrollTop = 25; content.scrollHeight = 1000;
    document.querySelector("#transcript-scroll").scrollTop = 10;
    document.querySelector("#transcript-scroll").scrollHeight = 700;
  `, h.context);
  h.window.receive({ type: "segment", data: { sessionId: "meeting", id: "new-line", text: "Next topic", start: 1 } });
  assert.equal(h.element("#content").scrollTop, 25);
  assert.equal(h.element("#transcript-scroll").scrollTop, 10);
  vm.runInContext('document.activeElement = null', h.context);
  h.window.receive({ type: "segment", data: { sessionId: "meeting", id: "next-line", text: "More discussion", start: 2 } });
  assert.equal(h.element("#transcript-scroll").scrollTop, 10);
  h.element("#view-mode-split").onclick();
  h.window.receive({ type: "segment", data: { sessionId: "meeting", id: "visible-line", text: "Split view follows", start: 3 } });
  assert.equal(h.element("#transcript-scroll").scrollTop, 700);
  assert.equal(h.element("#content").scrollTop, 25);
  vm.runInContext('document.activeElement = document.querySelector("#enhanced-meeting-notes"); document.querySelector("#transcript-scroll").scrollTop = 20', h.context);
  h.window.receive({ type: "segment", data: { sessionId: "meeting", id: "editing-line", text: "Enhanced editor focused", start: 4 } });
  assert.equal(h.element("#transcript-scroll").scrollTop, 20);
});

test("summary waits for changed notes and never sends a stale draft to generation", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["saveMeetingNotes"] });
  await flush();
  showMeeting(h);
  h.element("#meeting-notes").oninput({ target: { value: "Before save" } });
  const generating = h.element("#summarize-meeting").onclick();
  const save = h.requests.at(-1);
  h.element("#meeting-notes").oninput({ target: { value: "Typed during save" } });
  h.window.receive({ type: "reply", data: { id: save.id, result: { notes: "Before save" } } });
  await generating;
  assert.equal(h.requests.some(r => r.action === "summarizeMeeting"), false);
  assert.equal(vm.runInContext('meetingDrafts.get("meeting")', h.context), "Typed during save");
  assert.match(h.element("#meeting-summary-status").textContent, /notes changed while saving/);
});


test("summary rendering supports headings and lists while escaping every content line", async () => {
  const h = harness();
  await flush();
  const text = "## Summary\nA <b>plan</b> & a [link](javascript:alert(1))\n\n## Next steps\n- Ship <script>alert(1)</script>\n- Owner: Sam";
  const html = vm.runInContext(`notebookMarkdown.render(${JSON.stringify(text)})`, h.context);
  assert.equal(html.trim().replaceAll(">\n<", "><"), '<h3>Summary</h3><p>A &lt;b&gt;plan&lt;/b&gt; &amp; a [link](javascript:alert(1))</p><h3>Next steps</h3><ul><li>Ship &lt;script&gt;alert(1)&lt;/script&gt;</li><li>Owner: Sam</li></ul>');
  assert.doesNotMatch(html, /<a |<b>|<script>/);
});

test("expected summary cancellation leaves a calm status and preserves notes", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["summarizeMeeting"] });
  await flush();
  showMeeting(h, "meeting", { notes: "Saved notes" });
  h.element("#error").hidden = true;
  const generating = h.element("#summarize-meeting").onclick();
  await flush();
  const request = h.requests.findLast(r => r.action === "summarizeMeeting");
  h.window.receive({ type: "reply", data: { id: request.id, error: "generate meeting summary: context canceled" } });
  await generating;
  assert.equal(h.element("#error").hidden, true);
  assert.match(h.element("#meeting-summary-status").textContent, /Enhancement canceled/);
  assert.equal(vm.runInContext('selected.meeting.notes', h.context), "Saved notes");
});


test("older meeting events and RPC replies cannot overwrite newer notes or summaries", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["saveMeetingNotes", "summarizeMeeting"] });
  await flush();
  showMeeting(h, "meeting", { notes: "Initial notes", summary: "Initial summary", revision: 1 });
  h.element("#meeting-notes").oninput({ target: { value: "Saved by this request" } });
  const saving = h.element("#meeting-notes").onkeydown({ metaKey: true, key: "Enter", preventDefault() {} });
  const save = h.requests.at(-1);
  h.window.receive({ type: "meeting", data: { sessionId: "meeting", meeting: { notes: "Newest notes", summary: "Newest summary", revision: 3 } } });
  h.window.receive({ type: "reply", data: { id: save.id, result: { notes: "Saved by this request", summary: "Initial summary", revision: 2 } } });
  await saving;
  assert.equal(vm.runInContext('selected.meeting.notes', h.context), "Newest notes");
  assert.equal(vm.runInContext('selected.meeting.summary', h.context), "Newest summary");
  const generating = h.element("#summarize-meeting").onclick();
  await flush();
  const summary = h.requests.at(-1);
  h.window.receive({ type: "meeting", data: { sessionId: "meeting", meeting: { notes: "Edited during generation", summary: "New summary", summaryStale: true, revision: 5 } } });
  h.window.receive({ type: "reply", data: { id: summary.id, result: { notes: "Newest notes", summary: "New summary", revision: 4 } } });
  await generating;
  h.window.receive({ type: "meeting", data: { sessionId: "meeting", meeting: { notes: "Old event", summary: "Old event summary", revision: 1 } } });
  assert.equal(vm.runInContext('selected.meeting.notes', h.context), "Edited during generation");
  assert.equal(vm.runInContext('selected.meeting.revision', h.context), 5);
  assert.match(h.element("#meeting-summary-status").textContent, /Re-enhance/);
});


test("meeting opens in notes mode first and switches cleanly to split and transcript views", async () => {
  const h = harness();
  await flush();
  showMeeting(h);
  assert.equal(h.element("#your-notes-panel").hidden, false);
  assert.equal(h.element("#enhanced-notes-panel").hidden, true);
  assert.equal(h.element("#notebook-pane").hidden, false);
  assert.equal(h.element("#transcript-pane").hidden, true);
  const footer = h.element("#session-tools");
  assert.equal(footer.hidden, false);
  assert.equal(h.element("#footer-copy-label").textContent, "Copy");
  assert.equal(h.element("#footer-copy-chevron").hidden, false);
  assert.equal(h.element("#footer-export-label").textContent, "Export Markdown…");
  assert.equal(h.element("#footer-export-chevron").hidden, true);
  assert.equal(h.element("#copy-notes-group").hidden, false);
  assert.equal(h.element("#copy-transcript-group").hidden, true);
  const html = h.element("#content").innerHTML;
  assert.ok(html.indexOf('class="meeting-notebook"') < html.indexOf('class="meeting-transcript"'));
  assert.doesNotMatch(html, /class="notebook-share-row"/);
  assert.match(footer.innerHTML, /id="copy-meeting-rich"/);
  assert.doesNotMatch(footer.innerHTML, /id="open-split-view"/);
  assert.doesNotMatch(footer.innerHTML, /id="open-transcript-view"/);

  h.element("#view-mode-split").onclick();
  assert.equal(h.element("#notebook-pane").hidden, false);
  assert.equal(h.element("#transcript-pane").hidden, false);
  assert.equal(footer.hidden, false);
  assert.equal(h.element("#footer-copy-label").textContent, "Copy");
  assert.equal(h.element("#footer-copy-chevron").hidden, false);
  assert.equal(h.element("#footer-export-label").textContent, "Export");
  assert.equal(h.element("#footer-export-chevron").hidden, false);
  assert.equal(h.element("#copy-notes-group").hidden, false);
  assert.equal(h.element("#copy-transcript-group").hidden, false);
  assert.equal(h.element("#export-notes-group").hidden, false);
  assert.equal(h.element("#export-transcript-group").hidden, false);
  assert.equal(h.element(".session-page").classList.contains("mode-split"), true);

  h.element("#view-mode-transcript").onclick();
  assert.equal(h.element("#notebook-pane").hidden, true);
  assert.equal(h.element("#transcript-pane").hidden, false);
  assert.equal(footer.hidden, false);
  assert.equal(h.element("#footer-copy-label").textContent, "Copy transcript");
  assert.equal(h.element("#footer-copy-chevron").hidden, true);
  assert.equal(h.element("#footer-export-label").textContent, "Export");
  assert.equal(h.element("#footer-export-chevron").hidden, false);
  assert.equal(h.element("#export-notes-group").hidden, true);
  assert.equal(h.element("#export-transcript-group").hidden, false);

  h.element("#view-mode-notes").onclick();
  assert.equal(h.element("#transcript-pane").hidden, true);
  assert.equal(footer.hidden, false);
  assert.equal(h.element("#footer-export-label").textContent, "Export Markdown…");
  assert.equal(h.element("#footer-export-chevron").hidden, true);

  vm.runInContext('navigate("history")', h.context);
  assert.equal(footer.hidden, true);
});

test("raw transcription opens its transcript visibly in transcript mode even when notes exist", async () => {
  const raw = { id: "raw", title: "Interview audio", type: "file", source: "/audio/interview.wav", created: "2026-11-15", segments: [], meeting: { notes: "Side notes" } };
  const h = harness({ results: { get: raw } });
  await flush();
  await vm.runInContext('openSession("raw")', h.context);
  assert.equal(vm.runInContext('isMeetingSession()', h.context), false);
  assert.equal(vm.runInContext('sessionViewMode(selected)', h.context), "transcript");
  assert.equal(h.element("#transcript-pane").hidden, false);
  assert.equal(h.element("#notebook-pane").hidden, true);
  assert.equal(h.element(".session-page").classList.contains("mode-transcript"), true);
});

test("transcript Back returns to Home and restored transcripts return to Home", async () => {
  const raw = { id: "raw", title: "Interview audio", type: "file", source: "/audio/interview.wav", created: "2026-11-15", segments: [] };
  const h = harness({ results: { get: raw } });
  await flush();
  for (const origin of ["new", "queue", "history"]) {
    await vm.runInContext(`navigate(${JSON.stringify(origin)}); openSession("raw")`, h.context);
    await vm.runInContext('openSession("raw")', h.context);
    assert.match(h.element("#content").innerHTML, /id="back-from-transcript"/);
    h.element("#back-from-transcript").onclick();
    assert.equal(vm.runInContext('view', h.context), "new");
    assert.equal(vm.runInContext('storage.getItem("selectedSession")', h.context), null);
  }
  const restored = harness({ snapshot: { sessions: [raw] }, results: { get: raw }, preferences: { selectedSession: "raw" } });
  await flush();
  assert.equal(vm.runInContext('view', restored.context), "session");
  restored.element("#back-from-transcript").onclick();
  assert.equal(vm.runInContext('view', restored.context), "new");
});

test("enhancement opens enhanced notes after completion while preserving the original", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["summarizeMeeting"] });
  await flush();
  showMeeting(h, "meeting", { notes: "Original outline", revision: 1 });
  const generating = h.element("#summarize-meeting").onclick();
  await flush();
  const request = h.requests.findLast(r => r.action === "summarizeMeeting");
  h.window.receive({ type: "reply", data: { id: request.id, result: { notes: "Original outline", summary: "Original outline\n- Added detail", revision: 2 } } });
  await generating;
  assert.equal(h.element("#your-notes-panel").hidden, true);
  assert.equal(h.element("#enhanced-notes-panel").hidden, false);
  assert.equal(h.element("#meeting-notes").value, "Original outline");
  assert.equal(h.element("#summarize-meeting").textContent, "Re-enhance notes");
  h.element("#your-notes-tab").onclick();
  assert.equal(h.element("#your-notes-panel").hidden, false);
  assert.equal(h.element("#meeting-notes").value, "Original outline");
});

test("live enhanced notes update the current notebook and restore saved notes after cancellation", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["summarizeMeeting"] });
  await flush();
  const original = { notes: "Launch date?", summary: "Previous recap", revision: 1 };
  showMeeting(h, "meeting", original);
  const generating = h.element("#summarize-meeting").onclick();
  await flush();
  const request = h.requests.findLast(r => r.action === "summarizeMeeting");
  const active = { ...summaryReady, busy: true, sessionId: "meeting" };
  h.window.receive({ type: "meetingSummary", data: active });
  assert.match(h.element("#enhanced-notes-tab").textContent, /live/);
  h.element("#enhanced-notes-tab").onclick();
  assert.match(h.element("#meeting-summary").textContent, /Waiting for the first notes/);

  h.window.receive({ type: "meetingSummary", data: { ...active, revision: 2, preview: "Launch date?\n- **Wednesday**" } });
  assert.match(h.element("#meeting-summary").innerHTML, /<strong>Wednesday<\/strong>/);
  assert.equal(h.element("#copy-meeting").disabled, true);
  assert.equal(h.element("#export-meeting").disabled, true);
  assert.equal(h.element("#edit-enhanced-notes").disabled, true);
  assert.equal(vm.runInContext("selected.meeting.summary", h.context), "Previous recap");
  vm.runInContext(`
    insertSegment = () => {};
    applySnapshot({ meetingSummary: { revision: 1, busy: true, sessionId: "meeting" } });
  `, h.context);
  assert.match(h.element("#meeting-summary").innerHTML, /<strong>Wednesday<\/strong>/);

  showMeeting(h, "elsewhere", { summary: "Another recap" });
  h.element("#enhanced-notes-tab").onclick();
  h.window.receive({ type: "meetingSummary", data: { ...active, revision: 3, preview: "Launch date?\n- Wednesday\n- Book a room" } });
  assert.match(h.element("#meeting-summary").innerHTML, /Another recap/);
  showMeeting(h, "meeting", original);
  assert.match(h.element("#meeting-summary").innerHTML, /Book a room/);

  h.window.receive({ type: "meetingSummary", data: { ...summaryReady, revision: 4 } });
  h.window.receive({ type: "reply", data: { id: request.id, error: "context canceled" } });
  await generating;
  assert.match(h.element("#meeting-summary").innerHTML, /Previous recap/);
  assert.equal(h.element("#copy-meeting").disabled, false);
});

test("enhancement completion never hides active typing or a newer original draft", async () => {
  for (const focused of [true, false]) {
    const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["summarizeMeeting"] });
    await flush();
    showMeeting(h, "meeting", { notes: "Original outline", revision: 1 });
    const generating = h.element("#summarize-meeting").onclick();
    await flush();
    const request = h.requests.findLast(r => r.action === "summarizeMeeting");
    if (focused) vm.runInContext('document.activeElement = document.querySelector("#meeting-notes")', h.context);
    else h.element("#meeting-notes").oninput({ target: { value: "Original plus a newer thought" } });
    h.window.receive({ type: "reply", data: { id: request.id, result: { notes: "Original outline", summary: "Enhanced detail", revision: 2 } } });
    await generating;
    assert.equal(h.element("#your-notes-panel").hidden, false);
    assert.equal(h.element("#enhanced-notes-panel").hidden, true);
    assert.match(h.element("#enhanced-notes-tab").textContent, /ready/);
    assert.match(h.element("#meeting-summary-status").textContent, /Enhanced notes are ready/);
    if (!focused) assert.equal(vm.runInContext('meetingDrafts.get("meeting")', h.context), "Original plus a newer thought");
  }
});

test("enhanced drafts survive tab switches, navigation and updates independently of original notes", async () => {
  const h = harness({ preferences: { enhancedMeetingDrafts: JSON.stringify({ meeting: "Restored enhanced draft" }) } });
  await flush();
  showMeeting(h, "meeting", { notes: "Original", summary: "Saved enhancement", revision: 1 });
  h.element("#meeting-notes").oninput({ target: { value: "Original draft" } });
  h.element("#enhanced-notes-tab").onclick();
  assert.equal(h.element("#enhanced-meeting-notes").hidden, false);
  assert.equal(h.element("#enhanced-meeting-notes").value, "Restored enhanced draft");
  h.element("#enhanced-meeting-notes").oninput({ target: { value: "Enhanced draft v2" } });
  h.element("#your-notes-tab").onclick();
  h.window.receive({ type: "meeting", data: { sessionId: "meeting", meeting: { notes: "Saved elsewhere", summary: "Other enhancement", revision: 2 } } });
  vm.runInContext('navigate("history")', h.context);
  showMeeting(h, "meeting", { notes: "Saved elsewhere", summary: "Other enhancement", revision: 2 });
  assert.equal(h.element("#meeting-notes").value, "Original draft");
  h.element("#enhanced-notes-tab").onclick();
  assert.equal(h.element("#enhanced-meeting-notes").value, "Enhanced draft v2");
  assert.equal(h.element("#enhanced-meeting-notes").hidden, false);
  const savedDraft = h.requests.findLast(r => r.action === "preference" && r.data.key === "enhancedMeetingDrafts");
  assert.equal(JSON.parse(savedDraft.data.value).meeting, "Enhanced draft v2");
});

test("saving enhanced edits preserves the source and newer text typed during the save", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady }, deferActions: ["saveEnhancedNotes"] });
  await flush();
  showMeeting(h, "meeting", { notes: "Original source", summary: "Saved enhanced notes", revision: 1 });
  h.element("#enhanced-notes-tab").onclick();
  h.element("#edit-enhanced-notes").onclick();
  h.element("#enhanced-meeting-notes").oninput({ target: { value: "Edited enhancement" } });
  const saving = h.element("#enhanced-meeting-notes").onkeydown({ metaKey: true, key: "Enter", preventDefault() {} });
  const request = h.requests.at(-1);
  assert.equal(request.action, "saveEnhancedNotes");
  assert.deepEqual(JSON.parse(JSON.stringify(request.data)), { id: "meeting", text: "Edited enhancement" });
  h.element("#enhanced-meeting-notes").oninput({ target: { value: "Newer enhancement draft" } });
  h.window.receive({ type: "reply", data: { id: request.id, result: { notes: "Original source", summary: "Edited enhancement", revision: 2 } } });
  await saving;
  assert.equal(vm.runInContext('selected.meeting.notes', h.context), "Original source");
  assert.equal(vm.runInContext('enhancedMeetingDrafts.get("meeting")', h.context), "Newer enhancement draft");
  assert.equal(h.element("#enhanced-meeting-notes").hidden, false);
  assert.equal(h.element("#enhanced-notes-status").textContent, "Saving…");
});

test("dirty enhanced notes block regeneration and may be discarded without touching source notes", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady } });
  await flush();
  showMeeting(h, "meeting", { notes: "Original source", summary: "Saved enhanced notes" });
  h.element("#enhanced-notes-tab").onclick();
  h.element("#edit-enhanced-notes").onclick();
  h.element("#enhanced-meeting-notes").oninput({ target: { value: "Unsaved enhanced edits" } });
  assert.equal(h.element("#summarize-meeting").disabled, true);
  assert.match(h.element("#meeting-summary-status").textContent, /Saving your enhanced edits|Retry saving/);
  await h.element("#summarize-meeting").onclick();
  assert.equal(h.requests.some(r => r.action === "summarizeMeeting"), false);
  h.element("#discard-enhanced-notes").onclick();
  assert.equal(vm.runInContext('enhancedMeetingDrafts.has("meeting")', h.context), false);
  assert.equal(vm.runInContext('selected.meeting.notes', h.context), "Original source");
  assert.equal(h.element("#summarize-meeting").disabled, false);
  h.window.receive({ type: "meetingSummary", data: { ...summaryReady, busy: true, sessionId: "meeting" } });
  assert.equal(h.element("#enhanced-meeting-notes").disabled, true);
  assert.notEqual(h.element("#meeting-notes").disabled, true);
});

test("sharing exports the visible notes version after saving that version", async () => {
  const h = harness({ results: { saveEnhancedNotes: data => ({ notes: "Original source", summary: data.text, revision: 2 }) } });
  await flush();
  showMeeting(h, "meeting", { notes: "Original source", summary: "Original enhancement", revision: 1 });
  await h.element("#copy-meeting").onclick();
  assert.equal(h.requests.findLast(r => r.action === "copy").data.mode, "meeting-original");
  h.element("#enhanced-notes-tab").onclick();
  h.element("#edit-enhanced-notes").onclick();
  h.element("#enhanced-meeting-notes").oninput({ target: { value: "Share my edited enhancement" } });
  await h.element("#copy-meeting").onclick();
  assert.equal(h.requests.findLast(r => r.action === "saveEnhancedNotes").data.text, "Share my edited enhancement");
  assert.equal(h.requests.findLast(r => r.action === "copy").data.mode, "meeting");
  assert.equal(vm.runInContext('selected.meeting.notes', h.context), "Original source");
});

test("Command-F and Control-F open split view before focusing transcript search", async () => {
  const h = harness();
  await flush();
  showMeeting(h);
  let focused = false;
  h.element("#transcript-search").focus = () => {
    focused = true;
    assert.equal(h.element("#transcript-pane").hidden, false);
    assert.equal(vm.runInContext('sessionViewMode(selected)', h.context), "split");
  };
  for (const key of ["metaKey", "ctrlKey"]) {
    focused = false;
    vm.runInContext('setSessionViewMode("notes")', h.context);
    let prevented = false;
    h.listeners.get("keydown")({ [key]: true, key: "f", preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(focused, true);
  }
});

test("enhanced preview preserves source heading levels, line breaks and nested additions safely", async () => {
  const h = harness();
  await flush();
  const outline = "# Launch <plan>\nFirst source line\nSecond source line\n\n## Timeline\n- Ship Friday\n  - Sam owns the <checklist>\n  - [Link](javascript:alert(1)) stays text\n- Ask about budget\n* Budget\n  - Cap & review\n+ Risks\n  - Escaped <risk>\n### Open questions\nNeed approval?";
  const html = vm.runInContext(`notebookMarkdown.render(${JSON.stringify(outline)})`, h.context);
  assert.match(html, /<h2>Launch &lt;plan&gt;<\/h2>\s*<p>First source line<br>\s*Second source line<\/p>\s*<h3>Timeline<\/h3>/);
  assert.match(html, /<li>Ship Friday\s*<ul>\s*<li>Sam owns the &lt;checklist&gt;<\/li>\s*<li>\[Link\]\(javascript:alert\(1\)\) stays text<\/li>/);
  assert.match(html, /<li>Budget\s*<ul>\s*<li>Cap &amp; review<\/li>/);
  assert.match(html, /<h4>Open questions<\/h4>\s*<p>Need approval\?<\/p>/);
  assert.doesNotMatch(html, /<a |<plan>|<checklist>/);
});

test("Your notes previews the unsaved Markdown draft and saves its source when copied", async () => {
  const h = harness({ results: { saveMeetingNotes: ({ notes }) => ({ notes }) } });
  await flush();
  showMeeting(h, "meeting", { notes: "Saved plain text", summary: "**Enhanced**" });
  const editor = h.element("#meeting-notes"), toggle = h.element("#preview-meeting-notes"), preview = h.element("#meeting-notes-preview");
  const draft = ["# Agenda", "", "**Priority** and *context*", "", "1. Check coverage", "", "- [x] **Review**", "- [ ] Ship", "", "| Owner | Due |", "| --- | --- |", "| Sam | Friday |", "", "> Confirmed", "", "```text", "<literal>", "```", "", "[Checklist](https://example.com/checklist)", "![Diagram](https://example.com/image.png)"].join("\n");
  editor.value = draft;
  editor.oninput({ target: editor });
  toggle.onclick();
  assert.equal(editor.hidden, true);
  assert.equal(preview.hidden, false);
  assert.equal(toggle.textContent, "Edit Markdown");
  for (const part of ["<h2>Agenda</h2>", "<strong>Priority</strong>", "<em>context</em>", "<ol>", 'data-task-index="0" checked', 'aria-label="Open task"', "<strong>Review</strong>", "<table>", "<blockquote>", "<pre><code", "&lt;literal&gt;", '<a href="https://example.com/checklist">Checklist</a>', "Diagram"]) {
    assert.ok(preview.innerHTML.includes(part), `Preview is missing ${part}`);
  }
  assert.doesNotMatch(preview.innerHTML, /<img|<literal>/);
  assert.equal(h.requests.some((request) => request.action === "saveMeetingNotes"), false);

  let prevented = false;
  await preview.onclick({ target: { closest: () => ({ getAttribute: () => "https://example.com/checklist" }) }, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(h.requests.findLast((request) => request.action === "openSignIn").data.url, "https://example.com/checklist");

  h.element("#enhanced-notes-tab").onclick();
  assert.match(h.element("#meeting-summary").innerHTML, /<strong>Enhanced<\/strong>/);
  h.element("#your-notes-tab").onclick();
  assert.equal(preview.hidden, false);
  await h.element("#copy-meeting").onclick();
  assert.equal(h.requests.findLast((request) => request.action === "saveMeetingNotes").data.notes, draft);
  assert.equal(h.requests.findLast((request) => request.action === "copy").data.format, "md");
  toggle.onclick();
  assert.equal(editor.value, draft);
  assert.equal(editor.hidden, false);
});

test("home command bar stays minimalist without legacy cards and discovers microphones lazily", async () => {
  const devices = [{ id: "1:Built-in Mic", name: "Built-in Mic" }, { id: "2:Studio USB", name: "Studio USB" }];
  const sessions = [
    { id: "m1", title: "Weekly Sync", type: "meeting", folder: "Product", created: "2026-12-01" },
    { id: "l1", title: "Voice Memo", type: "live", created: "2026-12-02" },
  ];
  const blankMeeting = { id: "blank-meeting", title: "Untitled meeting", type: "meeting", status: "draft", created: "2026-12-01T00:00:00Z", segments: [], meeting: {} };
  const h = harness({ snapshot: { sessions }, results: { listMicrophones: devices, createMeetingNote: blankMeeting, get: blankMeeting } });
  await flush();

  const home = h.element("#content").innerHTML;
  assert.match(home, /class="command-bar"/);
  assert.doesNotMatch(home, /class="home-action-card"/);
  const commandBarMatch = home.match(/<section[^>]*class="command-bar"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(commandBarMatch);
  assert.doesNotMatch(commandBarMatch[1], /<p\b/);
  // Microphones must not be probed at startup before user interaction.
  assert.equal(h.requests.some((r) => r.action === "listMicrophones"), false);

  await h.element("#mic-device").onfocus();
  assert.equal(h.requests.filter((r) => r.action === "listMicrophones").length, 1);
  assert.match(h.element("#mic-device").innerHTML, /Studio USB/);
  h.element("#mic-device").value = "2:Studio USB";
  await h.element("#mic-device").onchange();
  assert.equal(h.requests.findLast((r) => r.action === "audioSettings").data.audioDevice, "2:Studio USB");

  h.element('[data-history-type="meetings"]').onclick();
  assert.match(h.element("#history-results").innerHTML, /data-open="m1"/);
  assert.doesNotMatch(h.element("#history-results").innerHTML, /data-open="l1"/);
  h.element('[data-history-type="transcripts"]').onclick();
  assert.match(h.element("#history-results").innerHTML, /data-open="l1"/);
  assert.doesNotMatch(h.element("#history-results").innerHTML, /data-open="m1"/);

  await h.element("#start-meeting").onclick();
  const created = h.requests.findLast((r) => r.action === "createMeetingNote");
  assert.ok(created);
  assert.equal(vm.runInContext("view", h.context), "session");
  assert.equal(vm.runInContext("selected.id", h.context), "blank-meeting");
  assert.equal(vm.runInContext("sessionViewMode(selected)", h.context), "notes");
  assert.equal(h.element("#start-session-recording").hidden, false);
  // Blank drafts stay visually quiet instead of claiming "Saved" prematurely.
  assert.equal(h.element("#meeting-notes-status").textContent, "");
});

test("session view switcher, folder pill, and draft live recording persist metadata", async () => {
  const h = harness({ snapshot: pickerModels });
  await flush();
  showMeeting(h, "meeting", { notes: "Draft notes" });
  h.element("#start-session-recording").hidden = false;

  h.element("#view-mode-split").onclick();
  await flush();
  assert.equal(h.element("#notebook-pane").hidden, false);
  assert.equal(h.element("#transcript-pane").hidden, false);
  assert.equal(h.requests.findLast((r) => r.action === "updateSessionMeta").data.preferredView, "split");

  h.element("#view-mode-transcript").onclick();
  await flush();
  assert.equal(h.element("#notebook-pane").hidden, true);
  assert.equal(h.element("#transcript-pane").hidden, false);
  assert.equal(h.requests.findLast((r) => r.action === "updateSessionMeta").data.preferredView, "transcript");

  h.element("#session-folder-pill").onclick();
  assert.equal(h.element("#session-folder-form").hidden, false);
  h.element("#session-folder-input").value = "Design Review";
  await h.element("#session-folder-form").onsubmit({ preventDefault() {} });
  assert.equal(h.requests.findLast((r) => r.action === "updateSessionMeta").data.folder, "Design Review");
  assert.equal(h.element("#session-folder-pill").textContent, "Design Review");
  assert.equal(h.element("#session-folder-form").hidden, true);

  await h.element("#start-session-recording").onclick();
  const started = h.requests.findLast((r) => r.action === "startInSession");
  assert.equal(started.data.id, "meeting");
  assert.equal(started.data.modelId, "large-v3-turbo");
});

test("outliner shortcuts, debounced autosave, and interactive preview checkboxes work together", async () => {
  const h = harness({ results: { saveMeetingNotes: ({ notes }) => ({ notes, revision: 2 }) } });
  await flush();
  showMeeting(h, "meeting", { notes: "" });
  h.window.receive({ type: "live", data: { active: true, sessionId: "meeting", state: "recording", started: new Date(Date.now() - 65000).toISOString() } });
  const editor = h.element("#meeting-notes");

  editor.value = "- First item";
  editor.oninput({ target: editor });
  assert.equal(h.requests.some((r) => r.action === "saveMeetingNotes"), false);
  await h.runTimers();
  assert.equal(h.requests.findLast((r) => r.action === "saveMeetingNotes").data.notes, "- First item");
  assert.equal(h.element("#meeting-notes-status").textContent, "Saved");

  // Enter continues list items and exits empty bullets; Tab / Shift+Tab indent / outdent.
  editor.selectionStart = editor.selectionEnd = editor.value.length;
  editor.onkeydown({ key: "Enter", preventDefault() {} });
  assert.equal(editor.value, "- First item\n- ");
  editor.selectionStart = editor.selectionEnd = editor.value.length;
  editor.onkeydown({ key: "Enter", preventDefault() {} });
  assert.equal(editor.value, "- First item\n");

  editor.value = "- First item";
  editor.selectionStart = editor.selectionEnd = 2;
  editor.onkeydown({ key: "Tab", preventDefault() {} });
  assert.equal(editor.value, "  - First item");
  editor.onkeydown({ key: "Tab", shiftKey: true, preventDefault() {} });
  assert.equal(editor.value, "- First item");

  // Command-T inserts a live meeting timestamp.
  editor.selectionStart = editor.selectionEnd = editor.value.length;
  editor.onkeydown({ metaKey: true, key: "t", preventDefault() {} });
  assert.match(editor.value, /- First item\[\d\d:\d\d\] /);

  // Interactive checkboxes toggle Markdown source and save.
  editor.value = "- [ ] Ship beta\n- [x] Announce";
  editor.oninput({ target: editor });
  await h.runTimers();
  h.element("#preview-meeting-notes").onclick();
  assert.match(h.element("#meeting-notes-preview").innerHTML, /<input type="checkbox" data-task-index="0" aria-label="Open task">/);
  await h.element("#meeting-notes-preview").onclick({
    target: { matches: (sel) => sel === 'input[type="checkbox"][data-task-index]', dataset: { taskIndex: "0" } },
    preventDefault() {},
  });
  await flush();
  assert.equal(h.requests.findLast((r) => r.action === "saveMeetingNotes").data.notes, "- [x] Ship beta\n- [x] Announce");
});

test("templates, cloud concurrency, skipCloudConfirm, revert, citations, and Ask Tala work end-to-end", async () => {
  let confirmCalls = 0;
  const askRecipes = [{ id: "followup", label: "Follow-up email", description: "Draft a follow-up" }];
  const templates = [{ id: "topic-refined", name: "Topic notes refined" }, { id: "one-on-one", name: "1:1" }];
  const h = harness({
    confirm: () => { confirmCalls++; return true; },
    deferActions: ["summarizeMeeting", "askMeeting"],
    snapshot: {
      meetingTemplates: templates,
      askRecipes,
      settings: { language: "taglish", skipCloudConfirm: true },
      meetingSummary: { available: true, ready: true, provider: "gemini", providerName: "Google Gemini", modelId: "gemini-3.8-flash" },
    },
  });
  await flush();
  const initialMeeting = {
    notes: "Discuss launch timeline",
    summary: "## Summary\n- Launch set for Friday",
    history: [{ summary: "Earlier v1", updated: "2026-12-01T10:00:00Z" }],
    evidence: [{ segmentId: "line", start: 42, quote: "We will ship on Friday." }],
    revision: 1,
  };
  showMeeting(h, "meeting", initialMeeting);
  vm.runInContext('insertSegment({ id: "line", source: "Microphone", start: 42, text: "We will ship on Friday." }, false)', h.context);

  // Template choice and cloud concurrency while Whisper live recording is active.
  h.element("#notebook-template-select").onchange({ target: { value: "one-on-one" } });
  h.window.receive({ type: "live", data: { active: true, sessionId: "meeting", state: "recording", started: new Date().toISOString() } });
  assert.equal(h.element("#summarize-meeting").disabled, false);

  const generating = h.element("#summarize-meeting").onclick();
  await flush();
  assert.equal(confirmCalls, 0);
  const sumReq = h.requests.findLast((r) => r.action === "summarizeMeeting");
  assert.equal(sumReq.data.templateId, "one-on-one");
  assert.equal(sumReq.data.provider, "gemini");
  h.window.receive({ type: "reply", data: { id: sumReq.id, result: { ...initialMeeting, summary: "## Enhanced", revision: 2 } } });
  await generating;

  // Verify local Qwen remains disabled during active live capture, while Home stays startable for cloud summaries.
  h.window.receive({ type: "meetingSummary", data: { ...summaryReady, busy: true, sessionId: "meeting", provider: "gemini" } });
  assert.equal(vm.runInContext("canStartCapture()", h.context), false);
  h.window.receive({ type: "live", data: { active: false, mode: 0 } });
  assert.equal(vm.runInContext("canStartCapture()", h.context), true);
  h.window.receive({ type: "meetingSummary", data: { ...summaryReady, busy: false, provider: "" } });
  h.window.receive({ type: "live", data: { active: true, sessionId: "other", state: "recording", started: new Date().toISOString() } });
  assert.equal(h.element("#summarize-meeting").disabled, true);
  h.window.receive({ type: "live", data: { active: false, mode: 0 } });
  h.window.receive({ type: "meetingSummary", data: { available: true, ready: true, provider: "gemini", providerName: "Google Gemini", modelId: "gemini-3.8-flash" } });

  // Citation click switches from notes to split mode and highlights the matching transcript segment.
  h.element("#enhanced-notes-tab").onclick();
  assert.equal(h.element("#meeting-citations").hidden, false);
  vm.runInContext('setSessionViewMode("notes")', h.context);
  await h.element("#meeting-citations").onclick({
    target: { closest: () => ({ dataset: { citeSegment: "line", citeStart: "42" } }) },
  });
  assert.equal(vm.runInContext('sessionViewMode(selected)', h.context), "split");
  const segNode = h.element("#transcript").querySelector('[data-id="line"]');
  assert.equal(segNode.classList.contains("segment-highlight"), true);

  // Version revert calls revertMeetingSummary.
  assert.equal(h.element("#notebook-version-select").hidden, false);
  const reverting = h.element("#notebook-version-select").onchange({ target: { value: "0", disabled: false } });
  const revReq = h.requests.findLast((r) => r.action === "revertMeetingSummary");
  assert.deepEqual(JSON.parse(JSON.stringify(revReq.data)), { id: "meeting", index: 0 });
  h.window.receive({ type: "reply", data: { id: revReq.id, result: { notes: "Discuss launch timeline", summary: "Earlier v1", revision: 3 } } });
  await reverting;
  assert.match(h.element("#meeting-summary").innerHTML, /Earlier v1/);

  // Ask Tala recipe + streaming event + rich copy.
  const asking = h.element('[data-ask-recipe="followup"]').onclick();
  await flush();
  assert.equal(confirmCalls, 0);
  const askReq = h.requests.findLast((r) => r.action === "askMeeting");
  assert.equal(askReq.data.sessionId, "meeting");
  assert.equal(askReq.data.recipe, "followup");
  h.window.receive({ type: "meetingAsk", data: { sessionId: "meeting", busy: true, text: "**Hi team**" } });
  assert.equal(h.element("#ask-meeting-output").hidden, false);
  assert.match(h.element("#ask-meeting-output").innerHTML, /<strong>Hi team<\/strong>/);
  h.window.receive({ type: "reply", data: { id: askReq.id, result: "**Hi team**\n- Ship Friday" } });
  await asking;
  assert.equal(h.element("#copy-ask-answer").hidden, false);
  await h.element("#copy-ask-answer").onclick();
  assert.equal(h.requests.findLast((r) => r.action === "copyRich").data.toast, "Answer copied");
});

test("transcript preserves context during inline search, supports batch review, pause/resume, audio levels, and rich copy", async () => {
  const session = {
    id: "raw-search",
    title: "Budget Review",
    type: "live",
    source: "Microphone + System Audio",
    created: "2026-12-01",
    status: "recording",
    duration: 30,
    segments: [
      { id: "s1", source: "Microphone", start: 1, text: "Initial budget overview" },
      { id: "s2", source: "System Audio", start: 5, text: "Unrelated logistics item" },
      { id: "s3", source: "Microphone", start: 12, text: "Final budget approval" },
    ],
    corrections: {},
    suggestions: {},
    meeting: { notes: "# Heading\n- Point" },
  };
  const h = harness({ results: { get: session } });
  await flush();

  // openSession event opens native-created session directly.
  h.window.receive({ type: "openSession", data: "raw-search" });
  await flush();
  assert.equal(vm.runInContext("selected.id", h.context), "raw-search");

  // Search highlights matches inside all visible segments without removing context segments.
  h.element("#transcript-search").value = "budget";
  h.element("#transcript-search").oninput();
  const segments = h.element("#transcript").querySelectorAll(".segment");
  assert.equal(segments.length, 3);
  assert.equal(segments[1].hidden, false);
  assert.equal(h.element("#transcript").querySelectorAll("mark.search-hit").length, 2);
  assert.equal(h.element("#search-match-count").textContent, "1 / 2");
  h.element("#search-next").onclick();
  assert.equal(h.element("#search-match-count").textContent, "2 / 2");
  h.element("#search-prev").onclick();
  assert.equal(h.element("#search-match-count").textContent, "1 / 2");

  // Batch review bar appears for >= 2 suggestions and resolves all suggestions.
  h.window.receive({ type: "reviewSuggestion", data: { sessionId: "raw-search", segmentId: "s1", text: "Budget overview corrected" } });
  assert.equal(h.element("#review-batch-bar").hidden, true);
  h.window.receive({ type: "reviewSuggestion", data: { sessionId: "raw-search", segmentId: "s3", text: "Budget approval corrected" } });
  assert.equal(h.element("#review-batch-bar").hidden, false);
  assert.equal(h.element("#review-batch-count").textContent, "2 review suggestions");
  await h.element("#accept-all-suggestions").onclick();
  const batchResolutions = h.requests.filter((r) => r.action === "resolveReviewSuggestion");
  assert.equal(batchResolutions.length, 2);
  assert.equal(batchResolutions.every((r) => r.data.accept === true), true);

  // Live pause/resume & audioLevel updates.
  h.window.receive({ type: "live", data: { active: true, sessionId: "raw-search", state: "recording", paused: false, started: new Date().toISOString() } });
  assert.match(h.element("#recording-banner").innerHTML, /<button id="pause-recording"[^>]*>Pause<\/button>/);
  h.window.receive({ type: "audioLevel", data: { source: "Microphone", level: 0.15 } });
  h.window.receive({ type: "audioLevel", data: { source: "System Audio", level: 0.05 } });
  assert.equal(h.element("#level-mic").style.width, "60%");
  assert.equal(h.element("#level-system").style.width, "20%");
  await h.element("#pause-recording").click();
  assert.equal(h.requests.at(-1).action, "pause");
  h.window.receive({ type: "live", data: { active: true, sessionId: "raw-search", state: "recording", paused: true, started: new Date().toISOString() } });
  assert.match(h.element("#recording-banner").innerHTML, /<button id="pause-recording"[^>]*>Resume<\/button>/);
  await h.element("#pause-recording").click();
  assert.equal(h.requests.at(-1).action, "resume");

  // Copy rich text sends rendered HTML + plain text.
  await h.element("#copy-meeting-rich").onclick();
  const rich = h.requests.findLast((r) => r.action === "copyRich").data;
  assert.match(rich.html, /<h2>Heading<\/h2>/);
  assert.equal(rich.plain, "# Heading\n- Point");
  assert.equal(rich.toast, "Notes copied");
});

test("history search uses searchRich snippets/filters and full-tab settings save audio and custom templates", async () => {
  const sessions = [
    { id: "m1", title: "Alpha Sync", type: "meeting", folder: "Product", created: "2026-12-01" },
    { id: "f1", title: "Beta Lecture", type: "file", folder: "School", created: "2026-12-02" },
  ];
  const hits = [{ sessionId: "m1", title: "Alpha Sync", type: "meeting", folder: "Product", matchField: "summary", snippet: "…agreed on launch…" }];
  const customTpl = { id: "custom-1", name: "Retrospective", style: "topic-document-v2", prompt: "List went well and delta" };
  const h = harness({
    snapshot: { sessions, meetingTemplates: [customTpl], settings: { language: "taglish", customTemplates: [customTpl] } },
    results: {
      searchRich: hits,
      saveMeetingTemplate: ({ name, style, prompt }) => [{ id: "custom-1", name: "Retrospective", style: "topic-document-v2", prompt: "List went well and delta" }, { id: "custom-2", name, style, prompt }],
      deleteMeetingTemplate: () => [],
    },
  });
  await flush();

  vm.runInContext('navigate("history")', h.context);
  h.element("#history-query").oninput({ target: { value: "launch" } });
  await h.runTimers();
  assert.equal(h.requests.findLast((r) => r.action === "searchRich").data, "launch");
  assert.match(h.element("#history-results").innerHTML, /Enhanced notes/);
  assert.match(h.element("#history-results").innerHTML, /agreed on launch/);
  assert.doesNotMatch(h.element("#history-results").innerHTML, /data-open="f1"/);

  h.element("#history-query").oninput({ target: { value: "" } });
  await h.runTimers();
  h.element("#history-folder").onchange({ target: { value: "School" } });
  await flush();
  assert.match(h.element("#history-results").innerHTML, /data-open="f1"/);
  assert.doesNotMatch(h.element("#history-results").innerHTML, /data-open="m1"/);

  vm.runInContext('navigate("settings")', h.context);
  await flush();
  const settingsHTML = h.element("#content").innerHTML;
  for (const id of ["transcription", "models", "review", "meetings", "media", "general"]) {
    assert.match(settingsHTML, new RegExp(`id="settings-${id}"`));
  }

  h.element("#audio-device").value = "1:Built-in Mic";
  h.element("#retain-live-audio").checked = true;
  await h.element("#save-settings").onclick();
  const audioReq = h.requests.findLast((r) => r.action === "audioSettings");
  assert.equal(audioReq.data.audioDevice, "1:Built-in Mic");
  assert.equal(audioReq.data.retainLiveAudio, true);

  h.element("#skip-cloud-confirm").checked = true;
  await h.element("#skip-cloud-confirm").onchange();
  assert.equal(h.requests.findLast((r) => r.action === "audioSettings").data.skipCloudConfirm, true);

  h.element("#custom-tpl-name").value = "Design Critique";
  h.element("#custom-tpl-style").value = "topic-document-v2";
  h.element("#custom-tpl-prompt").value = "Capture UI feedback.";
  await h.element("#save-custom-template").onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.findLast((r) => r.action === "saveMeetingTemplate").data)), {
    name: "Design Critique", style: "topic-document-v2", prompt: "Capture UI feedback.",
  });

  await h.element('[data-delete-template="custom-1"]').onclick();
  assert.equal(h.requests.findLast((r) => r.action === "deleteMeetingTemplate").data, "custom-1");
});

test("built-in custom dropdown renders app-styled options, supports keyboard navigation, and dispatches changes", async () => {
  const h = harness();
  await flush();
  const select = h.document.createElement("select");
  select.id = "test-dropdown";
  select.setAttribute("aria-label", "Test choices");
  select.innerHTML = '<option value="" disabled>Choose one</option><option value="alpha" data-menu-label="None">Group by</option><option value="beta">Beta</option>';
  select.value = "alpha";
  const changes = [];
  select.onchange = (event) => changes.push(event.target.value);

  let prevented = false;
  h.listeners.get("mousedown")({ button: 0, target: select, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(select.classList.contains("is-select-open"), true);
  assert.equal(select.getAttribute("aria-expanded"), "true");

  const menu = vm.runInContext("customSelectMenu", h.context);
  assert.equal(menu.hidden, false);
  assert.equal(menu.getAttribute("role"), "listbox");
  assert.equal(menu.getAttribute("aria-label"), "Test choices");
  const options = menu.querySelectorAll(".tala-select-option");
  assert.equal(options.length, 3);
  assert.equal(options[0].disabled, true);
  assert.equal(options[1].textContent.trim(), "None");
  assert.equal(options[1].getAttribute("aria-selected"), "true");
  assert.equal(options[1].classList.contains("is-active"), true);

  // Clicking a disabled option leaves the menu open and value unchanged.
  menu.onclick({ target: options[0] });
  assert.equal(menu.hidden, false);
  assert.equal(select.value, "alpha");

  // ArrowDown moves to Beta and Enter commits the change and closes the menu.
  h.listeners.get("keydown")({ key: "ArrowDown", preventDefault() {}, stopPropagation() {} });
  assert.equal(options[2].classList.contains("is-active"), true);
  h.listeners.get("keydown")({ key: "Enter", preventDefault() {}, stopPropagation() {} });
  assert.equal(select.value, "beta");
  assert.deepEqual(changes, ["beta"]);
  assert.equal(menu.hidden, true);
  assert.equal(select.classList.contains("is-select-open"), false);

  // Keyboard open with Space and dismiss with Escape without firing change.
  h.listeners.get("keydown")({ key: " ", target: select, preventDefault() {}, stopPropagation() {} });
  assert.equal(menu.hidden, false);
  let stopped = false;
  h.listeners.get("keydown")({ key: "Escape", preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(menu.hidden, true);
  assert.deepEqual(changes, ["beta"]);
});

test("footer Copy and Export menus adapt to Notes, Split, and Transcript views with active-tab headings and disabled states", async () => {
  const h = harness({ snapshot: { meetingSummary: summaryReady } });
  await flush();
  showMeeting(h, "meeting", { notes: "", summary: "## Enhanced summary" });
  vm.runInContext("selected.segments.length = 0; syncSessionTools();", h.context);

  // Neither notes nor transcript available in Notes mode -> both triggers disabled.
  assert.equal(h.element("#footer-copy-btn").disabled, true);
  assert.equal(h.element("#footer-export-btn").disabled, true);

  // Switch to Enhanced notes tab -> headings update and Notes triggers enable.
  h.element("#enhanced-notes-tab").onclick();
  assert.equal(h.element("#copy-notes-heading").textContent, "Enhanced notes");
  assert.equal(h.element("#export-notes-heading").textContent, "Enhanced notes");
  assert.equal(h.element("#footer-copy-btn").disabled, false);
  assert.equal(h.element("#footer-export-btn").disabled, false);

  // Direct Export Markdown in Notes mode invokes export immediately without opening a menu.
  await h.element("#footer-export-btn").onclick();
  assert.equal(h.element("#footer-export-menu").hidden, true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.findLast((r) => r.action === "export").data)), { id: "meeting", format: "md", mode: "meeting" });

  // Switch to Split mode with notes only -> Copy/Export open menus with dimmed Transcript group.
  h.element("#view-mode-split").onclick();
  assert.equal(h.element("#footer-copy-btn").disabled, false);
  assert.equal(h.element("#copy-notes-group").classList.contains("is-disabled"), false);
  assert.equal(h.element("#copy-transcript-group").classList.contains("is-disabled"), true);
  assert.equal(h.element("#copy-transcript").disabled, true);
  assert.equal(h.element("#export-transcript-srt").disabled, true);

  // Opening Copy shows menu; opening Export closes Copy (only one open at a time).
  h.element("#footer-copy-btn").onclick();
  assert.equal(h.element("#footer-copy-menu").hidden, false);
  h.element("#footer-export-btn").onclick();
  assert.equal(h.element("#footer-copy-menu").hidden, true);
  assert.equal(h.element("#footer-export-menu").hidden, false);

  // Escape closes the open footer menu cleanly.
  let escaped = false;
  h.listeners.get("keydown")({ key: "Escape", preventDefault() {}, stopPropagation() { escaped = true; } });
  assert.equal(escaped, true);
  assert.equal(h.element("#footer-export-menu").hidden, true);

  // Adding a transcript segment enables transcript items and direct Copy transcript in Transcript mode.
  h.window.receive({ type: "segment", data: { sessionId: "meeting", id: "s1", source: "Mic", start: 0, text: "Hello world" } });
  assert.equal(h.element("#copy-transcript-group").classList.contains("is-disabled"), false);
  assert.equal(h.element("#export-transcript-srt").disabled, false);

  h.element("#view-mode-transcript").onclick();
  assert.equal(h.element("#footer-copy-btn").disabled, false);
  await h.element("#footer-copy-btn").onclick();
  assert.equal(h.element("#footer-copy-menu").hidden, true);
  assert.equal(h.requests.findLast((r) => r.action === "copy").data.format, "txt");

  // Exporting SRT from Export menu dispatches format "srt" and closes the menu.
  h.element("#footer-export-btn").onclick();
  assert.equal(h.element("#footer-export-menu").hidden, false);
  await h.element("#export-transcript-srt").onclick();
  assert.equal(h.element("#footer-export-menu").hidden, true);
  assert.equal(h.requests.findLast((r) => r.action === "export").data.format, "srt");
});
