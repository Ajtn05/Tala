const meetingPromptFields = [
  { id: "summary", label: "Empty notebook", description: "Generate meeting notes from the transcript." },
  { id: "enhancement", label: "Notebook with written notes", description: "Add transcript details to your original notes." },
];

function meetingPromptSettings() {
  if (!state.meetingPromptDefaults) return "";
  return `<details class="settings-disclosure" ${meetingPromptDraft ? "open" : ""}>
    <summary>Note style and prompts</summary>
    <label class="field"><span>Note style</span>
      <select id="meeting-document-style" aria-describedby="meeting-document-style-help">
        <option value="">Keep original outline</option>
        <option value="topic-document">Topic notes</option>
        <option value="topic-document-v2">Topic notes refined</option>
      </select>
    </label>
    <p id="meeting-document-style-help">Topic notes rewrites and organizes the full notebook. Refined emphasizes direct wording, source details, and explicit commitments.</p>
    <div id="meeting-custom-prompts">
    <p>Custom prompts apply to Keep original outline. Clear a prompt to use its default.</p>
    ${meetingPromptFields.map(({ id, label, description }) => `<label class="field">
      <span>${label}</span><textarea id="meeting-prompt-${id}" rows="8" aria-describedby="meeting-prompt-${id}-help"></textarea>
    </label><div class="meeting-prompt-options"><p id="meeting-prompt-${id}-help">${description}</p>
      <button class="text-button" id="reset-meeting-prompt-${id}" aria-label="Reset ${label.toLowerCase()} prompt to default">Reset to default</button>
    </div>`).join("")}
    </div>
    <div class="controls"><button id="save-meeting-prompts" class="primary">Save prompts</button></div>
  </details>`;
}

function bindMeetingPromptSettings() {
  const defaults = state.meetingPromptDefaults;
  if (!defaults) return;
  const save = $("#save-meeting-prompts");
  const saved = { documentStyle: "", ...defaults, ...state.settings.meetingPrompts };
  const style = $("#meeting-document-style");
  function sync() {
    const draft = meetingPromptDraft || saved;
    style.value = draft.documentStyle || "";
    style.disabled = savingMeetingPrompts;
    $("#meeting-custom-prompts").hidden = !!draft.documentStyle;
    for (const { id } of meetingPromptFields) {
      const editor = $(`#meeting-prompt-${id}`);
      if (editor.value !== draft[id]) editor.value = draft[id];
      editor.readOnly = savingMeetingPrompts;
      $(`#reset-meeting-prompt-${id}`).disabled = savingMeetingPrompts || draft[id] === defaults[id];
    }
    save.disabled = savingMeetingPrompts || (draft.documentStyle === saved.documentStyle &&
      !meetingPromptFields.some(({ id }) => (draft[id].trim() || defaults[id]) !== saved[id]));
  }
  function edit(id, value) {
    meetingPromptDraft = { ...(meetingPromptDraft || saved), [id]: value };
    sync();
  }
  style.onchange = () => edit("documentStyle", style.value);
  for (const { id } of meetingPromptFields) {
    const editor = $(`#meeting-prompt-${id}`);
    editor.oninput = () => edit(id, editor.value);
    $(`#reset-meeting-prompt-${id}`).onclick = () => edit(id, defaults[id]);
  }
  save.onclick = async () => {
    if (save.disabled) return;
    savingMeetingPrompts = true;
    sync();
    try {
      state.settings.meetingPrompts = await rpc("meetingPrompts", meetingPromptDraft);
      meetingPromptDraft = null;
      toast("Meeting prompts saved");
    } catch (e) {
      error(e);
    } finally {
      savingMeetingPrompts = false;
      if (view === "settings") bindMeetingPromptSettings();
    }
  };
  sync();
}

function meetingProviderSettings() {
  const providers = state.meetingProviders.providers;
  const prompts = meetingPromptSettings();
  const controls = providers?.length ? `
    <label class="field"><span>Enhancement provider</span><select id="meeting-provider" aria-describedby="meeting-provider-help">
      <option value="">Local · Qwen3.5 4B Q4</option>
      ${providers.map((provider) => `<option value="${escape(provider.id)}">${escape(provider.name)}</option>`).join("")}
    </select></label>
    <p id="meeting-provider-help"></p>
    <div id="meeting-provider-fields" hidden>
      <label class="field"><span>Model ID</span><input id="meeting-provider-model" autocapitalize="off" spellcheck="false" maxlength="128"></label>
      <p id="meeting-provider-model-help"></p>
      <label class="field"><span>API key</span><input id="meeting-provider-key" type="password" autocomplete="off" spellcheck="false" maxlength="2048" aria-describedby="meeting-provider-key-help"></label>
      <p id="meeting-provider-key-help" role="status"></p>
    </div>
    <div id="meeting-chatgpt-fields" hidden>
      <label class="field"><span>ChatGPT account</span><select id="meeting-chatgpt-account"></select></label>
      <label class="field" id="meeting-chatgpt-model-field" hidden><span>ChatGPT model</span><select id="meeting-chatgpt-model"></select></label>
      <p id="meeting-chatgpt-status" role="status"></p>
      <p>OpenAI handles sign-in in your browser. Tala stores your account label and connection in macOS Keychain. When you confirm an enhancement, Tala sends your notes and transcript text to OpenAI.</p>
      <div class="controls">
        <button id="connect-chatgpt" data-oai-siwc-button>Continue with ChatGPT</button>
        <button id="cancel-chatgpt" hidden>Cancel sign-in</button>
        <button id="refresh-chatgpt-models" hidden>Refresh models</button>
        <button id="sign-out-chatgpt" hidden>Sign out</button>
        <button id="manage-chatgpt-usage" class="text-button">Manage usage</button>
        <button id="chatgpt-privacy" class="text-button">OpenAI privacy policy</button>
      </div>
    </div>
    <div class="controls"><button id="save-meeting-provider" class="primary">Save provider</button><button id="remove-meeting-provider-key" hidden>Remove saved key</button></div>` : "";
  return `${controls}${prompts}
    <div class="settings-row settings-row-action">
      <label for="skip-cloud-confirm">Skip confirmation for cloud meeting requests</label>
      <input id="skip-cloud-confirm" type="checkbox" ${state.settings.skipCloudConfirm ? "checked" : ""}>
    </div>
    <details class="settings-disclosure" id="settings-custom-templates">
      <summary>Custom templates</summary>
      <div class="template-list" id="custom-template-list"></div>
      <label class="field"><span>Name</span><input id="custom-tpl-name"></label>
      <label class="field"><span>Note style</span><select id="custom-tpl-style">
        <option value="topic-document-v2">Topic notes refined</option><option value="topic-document">Topic notes</option><option value="">Keep original outline</option>
      </select></label>
      <label class="field"><span>Prompt</span><textarea id="custom-tpl-prompt" rows="4"></textarea></label>
      <div class="settings-actions"><button id="save-custom-template" class="primary">Save template</button></div>
    </details>`;
}

function renderChatGPTAccounts(id, model) {
  const accounts = state.meetingProviders.chatGPTAccounts || [];
  const account = accounts.find((entry) => entry.id === id);
  const select = $("#meeting-chatgpt-account"), models = $("#meeting-chatgpt-model");
  select.innerHTML = '<option value="">Connect an account…</option>' + accounts.map((entry) =>
    `<option value="${escape(entry.id)}">${escape(entry.label)}</option>`).join("");
  select.value = account?.id || "";
  models.innerHTML = (account?.models || []).map((entry) =>
    `<option value="${escape(entry.id)}">${escape(entry.name)}</option>`).join("");
  models.value = account?.models?.some((entry) => entry.id === model) ? model : account?.models?.[0]?.id || "";
}

function updateMeetingProviderControls() {
  if (view !== "settings" || !state.meetingProviders.providers?.length) return;
  const select = $("#meeting-provider");
  if (!select) return;
  const provider = state.meetingProviders.providers.find((entry) => entry.id === select.value);
  const busy = savingMeetingProvider || changingChatGPTAccount || state.meetingSummary.busy;
  const chatGPT = provider?.id === "chatgpt";
  const accountSelect = $("#meeting-chatgpt-account"), chatGPTModel = $("#meeting-chatgpt-model");
  const account = state.meetingProviders.chatGPTAccounts?.find((entry) => entry.id === accountSelect.value);
  const key = $("#meeting-provider-key"), model = $("#meeting-provider-model");
  select.disabled = model.disabled = key.disabled = accountSelect.disabled = chatGPTModel.disabled = !!busy;
  $("#meeting-provider-fields").hidden = !provider || chatGPT;
  $("#meeting-chatgpt-fields").hidden = !chatGPT;
  $("#meeting-provider-help").textContent = !provider
    ? "Runs on your Mac after you download Qwen."
    : chatGPT ? "Use an eligible ChatGPT plan or credits for note enhancement. Recording and transcription run on your Mac."
    : (state.settings.skipCloudConfirm ? "Meeting requests send notes and transcript text to this provider." : "Tala asks before sending meeting notes and transcript text to this provider.") + " Recording and transcription run on your Mac." +
      (provider.id === "gemini" ? " Google’s unpaid tier may use your text to improve its products." : "");
  $("#meeting-provider-model-help").textContent = provider ? `Leave blank to use ${provider.defaultModel}. Your API account must have access to the model. Requests count toward your quota and may incur charges.` : "";
  key.placeholder = provider?.hasKey ? "Enter a new key to replace it" : "Paste your provider API key";
  model.placeholder = provider?.defaultModel || "";
  $("#meeting-provider-key-help").textContent = (provider?.hasKey ? "Key saved in macOS Keychain." : "Tala stores your key in macOS Keychain.") +
    (provider?.id === "anthropic" ? " Claude enhancement uses a Claude Console API key and separate API billing." : "");
  $("#save-meeting-provider").disabled = !!busy || (chatGPT ? !account?.authorized || !chatGPTModel.value : !!provider && !provider.hasKey && !key.value.trim());
  $("#remove-meeting-provider-key").hidden = !provider?.hasKey;
  $("#remove-meeting-provider-key").disabled = !!busy;
  $("#connect-chatgpt").disabled = !!busy;
  $("#cancel-chatgpt").hidden = changingChatGPTAccount !== "signIn";
  $("#sign-out-chatgpt").hidden = !account?.signedIn;
  $("#sign-out-chatgpt").disabled = !!busy;
  $("#refresh-chatgpt-models").hidden = !account?.authorized;
  $("#refresh-chatgpt-models").disabled = !!busy;
  $("#meeting-chatgpt-model-field").hidden = !account?.authorized || !account.models?.length;
  $("#meeting-chatgpt-status").textContent = changingChatGPTAccount === "signIn" ? "Finish signing in in your browser." : account?.authorized
    ? "ChatGPT plan usage is enabled for this account." : account?.signedIn
      ? "Allow ChatGPT plan usage to enhance notes with this account." : "Connect a ChatGPT account to load its available models.";
}

function bindMeetingProviderSettings() {
  if (!state.meetingProviders.providers?.length) return;
  const select = $("#meeting-provider"), model = $("#meeting-provider-model"), key = $("#meeting-provider-key");
  select.value = state.meetingProviders.provider || "";
  model.value = state.meetingProviders.model || "";
  renderChatGPTAccounts(state.meetingProviders.account, state.meetingProviders.model);
  select.onchange = () => {
    model.value = select.value === state.meetingProviders.provider ? state.meetingProviders.model : "";
    key.value = "";
    updateMeetingProviderControls();
  };
  key.oninput = updateMeetingProviderControls;
  const account = $("#meeting-chatgpt-account"), chatGPTModel = $("#meeting-chatgpt-model");
  account.onchange = () => {
    const saved = state.meetingProviders;
    renderChatGPTAccounts(account.value, account.value === saved.account ? saved.model : "");
    updateMeetingProviderControls();
  };
  chatGPTModel.onchange = updateMeetingProviderControls;
  async function changeAccount(operation) {
    if (savingMeetingProvider || changingChatGPTAccount || state.meetingSummary.busy) return;
    const selectedModel = chatGPTModel.value;
    changingChatGPTAccount = operation;
    updateMeetingProviderControls();
    try {
      const result = await rpc("chatGPTAccount", { operation, account: account.value });
      state.meetingProviders = result;
      if (view === "settings") renderChatGPTAccounts(result.selected, selectedModel);
      if (result.welcome) window.alert("Your ChatGPT plan is connected. Save this provider to use your plan or credits for eligible note enhancements. Manage usage in ChatGPT settings.");
      if (result.notice) toast(result.notice);
      else if (operation === "signOut") toast("Signed out of ChatGPT in Tala");
      else if (operation === "signIn") toast("ChatGPT account connected");
    } catch (e) {
      if (/context cancel+ed/i.test(e.message)) toast("ChatGPT sign-in canceled");
      else error(e);
    } finally {
      changingChatGPTAccount = "";
      updateMeetingProviderControls();
    }
  }
  $("#connect-chatgpt").onclick = () => changeAccount("signIn");
  $("#cancel-chatgpt").onclick = () => action("cancelChatGPTConnection");
  $("#refresh-chatgpt-models").onclick = () => changeAccount("refresh");
  $("#sign-out-chatgpt").onclick = () => changeAccount("signOut");
  $("#manage-chatgpt-usage").onclick = () => action("manageChatGPTUsage");
  $("#chatgpt-privacy").onclick = () => action("chatGPTPrivacy");
  async function save(operation, data, message) {
    if (savingMeetingProvider || changingChatGPTAccount || state.meetingSummary.busy) return;
    savingMeetingProvider = true;
    updateMeetingProviderControls();
    try {
      state.meetingProviders = await rpc(operation, data);
      if (view === "settings") {
        $("#meeting-provider-key").value = "";
        if (operation === "meetingProvider") {
          $("#meeting-provider").value = state.meetingProviders.provider;
          $("#meeting-provider-model").value = state.meetingProviders.model;
          renderChatGPTAccounts(state.meetingProviders.account, state.meetingProviders.model);
        }
        acceptSettingsInputs(["meeting-provider", "meeting-provider-model", "meeting-provider-key", "meeting-chatgpt-account", "meeting-chatgpt-model"]);
      }
      toast(message);
    } catch (e) {
      error(e);
    } finally {
      savingMeetingProvider = false;
      updateMeetingProviderControls();
    }
  }
  $("#save-meeting-provider").onclick = () => {
    const chatGPT = select.value === "chatgpt";
    return save("meetingProvider", { provider: select.value, model: chatGPT ? chatGPTModel.value : model.value, key: chatGPT ? "" : key.value, account: chatGPT ? account.value : "" }, "Meeting notes provider saved");
  };
  $("#remove-meeting-provider-key").onclick = () => {
    const provider = state.meetingProviders.providers.find((entry) => entry.id === select.value);
    if (provider?.hasKey && window.confirm(`Remove the saved ${provider.name} API key from Tala?`)) {
      return save("removeMeetingProviderKey", provider.id, "Saved API key removed");
    }
  };
  updateMeetingProviderControls();
}

function liveReviewSettings() {
  return `<div class="settings-row settings-row-action">
      <div><label for="live-review-enabled">Suggest corrections while recording</label>
        <p id="live-review-enabled-help">Review suggestions and decide which ones to accept. Leaving this off keeps recording more responsive.</p></div>
      <input id="live-review-enabled" type="checkbox" aria-describedby="live-review-enabled-help" ${state.settings.liveReview ? "checked" : ""}>
    </div>
    <label class="field"><span>Review model</span><select id="live-review-model" aria-describedby="live-review-help live-review-download-status">
      <option value="">Reuse recording model</option>
      ${state.modelCatalog.map((model) => `<option value="${escape(model.id)}">${escape(model.name)} · audio review</option>`).join("")}
      ${state.cleanupModel ? `<option value="${escape(state.cleanupModel.id)}">${escape(state.cleanupModel.name)} · text cleanup</option>` : ""}
    </select></label>
    <p id="live-review-help"></p>
    <p id="live-review-download-status" role="status"></p>
    <div class="controls"><button id="save-live-review" class="primary">Save live review</button><button id="download-live-review">Download model</button><button id="remove-live-review" hidden>Remove model</button></div>`;
}
function updateLiveReviewControls() {
  if (view !== "settings") return;
  const select = $("#live-review-model");
  if (!select) return;
  const reuse = select.value === "";
  const cleanup = state.cleanupModel?.id === select.value;
  const model = cleanup ? state.cleanupModel : state.modelCatalog.find((entry) => entry.id === select.value);
  const status = modelStatus(select.value), installed = !!status.path;
  const transfer = state.modelInventory.download;
  const download = $("#download-live-review");
  download.hidden = reuse || installed;
  download.disabled = !model || state.modelInventory.busy || state.live.active;
  const remove = $("#remove-live-review");
  remove.hidden = !cleanup || !status.managed;
  remove.disabled = state.modelInventory.busy || state.live.active;
  $("#save-live-review").disabled = savingLiveReview || state.live.active ||
    (!reuse && (!model || ($("#live-review-enabled").checked && !installed)));
  $("#live-review-help").textContent = reuse
    ? "Rechecks uncertain words against the audio when the recording model is idle. Uses the model you choose for each recording. No extra download."
    : cleanup
      ? `${model.description} Running it during recording uses extra memory and processing. The same download powers Enhance notes after recording.`
      : "Rechecks uncertain words against the audio. If the recording uses this model, checks run when it is idle. Using different models loads both into memory during recording.";
  $("#live-review-download-status").textContent = !model ? "" : installed ? `Ready for offline review · ${formatBytes(model.bytes)}` :
    transfer?.id === model.id ? `${formatBytes(transfer.bytes)} of ${formatBytes(model.bytes)} downloaded` :
    `Free download · ${formatBytes(model.bytes)}`;
}
async function saveLiveReview() {
  if (savingLiveReview) return;
  const enabled = $("#live-review-enabled").checked;
  const modelId = $("#live-review-model").value;
  savingLiveReview = true;
  updateLiveReviewControls();
  try {
    await rpc("liveReview", { enabled, modelId });
    state.settings.liveReview = enabled;
    state.settings.liveReviewModel = modelId;
    acceptSettingsInputs(["live-review-enabled", "live-review-model"]);
    toast("Live review settings saved");
  } catch (e) {
    error(e);
  } finally {
    savingLiveReview = false;
    updateLiveReviewControls();
  }
}
function appearanceSettings() {
  const selected = storage.getItem("colorScheme") || "slate";
  return `<div class="settings-row">
      <label for="appearance">Appearance</label>
      <select id="appearance"><option value="system">Follow system</option><option value="light">Light</option><option value="dark">Dark</option></select>
    </div>
    <div class="settings-row settings-row-wide" role="group" aria-labelledby="color-scheme-heading">
      <h3 id="color-scheme-heading">Color scheme</h3>
      <div class="theme-options">${colorSchemes.map(([id, name, a, b, c]) =>
        `<button class="theme-option" data-scheme="${id}" aria-pressed="${id === selected}" style="--swatch-accent:${a};--swatch-soft:${b};--swatch-dark:${c}">
          <span class="theme-preview" aria-hidden="true"><i></i><i></i><i></i></span>${name}<span class="theme-check">${icon("check")}</span>
        </button>`).join("")}</div>
    </div>`;
}
function bindAppearanceSettings() {
  $("#appearance").value = storage.getItem("appearance") || "system";
  $("#appearance").onchange = (e) => {
    storage.setItem("appearance", e.target.value);
    applyAppearance();
  };
  content.querySelectorAll(".theme-option").forEach((b) => {
    b.onclick = () => {
      storage.setItem("colorScheme", b.dataset.scheme);
      applyAppearance();
      content.querySelectorAll(".theme-option").forEach((option) => option.setAttribute("aria-pressed", String(option === b)));
    };
  });
}
function renderModelLibrary() {
  const library = view === "settings" && $("#model-library");
  if (!library) return;
  const inventory = state.modelInventory, installed = installedModels();
  const disabled = inventory.busy ? "disabled" : "";
  const chosenDefault = preferredModelId();
  library.innerHTML = `<ul class="model-library">${state.modelCatalog.map((m) => {
    const status = modelStatus(m.id), activeDownload = inventory.download?.id === m.id;
    const note = status.path ? (status.managed ? " · Installed" : " · Available from disk") : "";
    const tag = m.id === chosenDefault ? "Default" : m.id === state.defaultModelId ? "Recommended" : "";
    return `<li class="model-entry">
      <div><strong>${escape(m.use)}</strong>${tag ? `<span class="model-tag">${tag}</span>` : ""}
        <small>${escape(m.name)} · ${formatBytes(m.bytes)}${note}</small>
        ${m.description ? `<p>${escape(m.description)}</p>` : ""}
        ${activeDownload ? '<progress id="model-download-progress" aria-label="Model download progress"></progress><small id="model-download-status" role="status"></small>' : ""}
        ${status.state === "missing" && status.detail?.includes("SHA-256") ? `<small class="field-error">${escape(status.detail)}</small>` : ""}
      </div>
      ${status.path
        ? (status.managed ? `<button data-model-remove="${escape(m.id)}" aria-label="Remove ${escape(m.name)}" ${disabled}>Remove</button>` : "")
        : `<button data-model-download="${escape(m.id)}" aria-label="Download ${escape(m.name)}" class="${m.id === chosenDefault ? "primary" : ""}" ${disabled}>${activeDownload ? "Downloading…" : "Download"}</button>`}
    </li>`;
  }).join("")}</ul>
  <div class="model-preferences">
    <label class="field"><span>Default model</span><select id="model-default" ${!installed.length || savingModelPreference ? "disabled" : ""}>
      ${installed.some((m) => m.id === chosenDefault) ? "" : '<option value="" selected disabled>Choose an installed model</option>'}
      ${installed.map((m) => `<option value="${escape(m.id)}" ${m.id === chosenDefault ? "selected" : ""}>${escape(m.use)}</option>`).join("")}</select></label>
    <label class="field"><span>Before transcription</span><select id="model-behavior" ${savingModelPreference ? "disabled" : ""}>
      <option value="default" ${state.settings.askModel ? "" : "selected"}>Use my default</option>
      <option value="ask" ${state.settings.askModel ? "selected" : ""}>Ask each time</option></select></label>
  </div>
  <p>Installed models work offline. You can switch models before a recording or import.</p>`;
  library.querySelectorAll("[data-model-download]").forEach((button) => {
    button.onclick = () => changeInstalledModel(button, "downloadModel", button.dataset.modelDownload);
  });
  library.querySelectorAll("[data-model-remove]").forEach((button) => {
    button.onclick = () => {
      const id = button.dataset.modelRemove, model = state.modelCatalog.find((m) => m.id === id);
      if (window.confirm(`Remove ${model.name}? You can download it again from Settings.`))
        changeInstalledModel(button, "removeModel", id);
    };
  });
  $("#model-default").onchange = (event) => saveModelPreference(event.target.value, !!state.settings.askModel);
  $("#model-behavior").onchange = (event) => saveModelPreference("", event.target.value === "ask");
  updateModelTransfer();
}
function updateModelTransfer() {
  if (view !== "settings") return;
  const progress = $("#model-download-progress"), label = $("#model-download-status");
  const transfer = state.modelInventory.download;
  const model = state.modelCatalog.find((m) => m.id === transfer?.id);
  if (!progress || !label || !model) return;
  progress.max = model.bytes;
  progress.value = transfer.bytes;
  label.textContent = transfer.bytes >= model.bytes ? "Verifying download…" :
    `${formatBytes(transfer.bytes)} of ${formatBytes(model.bytes)}`;
}
async function changeInstalledModel(button, operation, id) {
  button.disabled = true;
  try {
    await rpc(operation, id);
    toast(operation === "downloadModel" ? "Model ready" : "Model removed");
  } catch (e) {
    error(e);
  } finally {
    button.disabled = false;
  }
}
async function saveModelPreference(id, ask) {
  if (savingModelPreference) return;
  savingModelPreference = true;
  renderModelLibrary();
  try {
    await rpc("modelPreference", { id, ask });
  } catch (e) {
    error(e);
  } finally {
    savingModelPreference = false;
    renderModelLibrary();
  }
}
function recognitionSettings() {
  return `<div class="settings-row">
      <div><label for="language">Language</label>
        <p id="language-help">Taglish keeps English and Tagalog. Choose Automatic to include other languages.</p></div>
      <select id="language" aria-describedby="language-help">
        <option value="taglish">Taglish (English and Tagalog)</option>
        <option value="auto">Automatic (all languages)</option>
        <option value="en">English</option>
        <option value="tl">Filipino / Tagalog</option>
      </select>
    </div>
    <div class="settings-row settings-row-wide">
      <div><label for="context-prompt">Vocabulary hints</label>
        <p id="vocabulary-help">List names, acronyms, or terms you expect to hear in new recordings and imports. Leave blank for general audio.</p></div>
      <textarea id="context-prompt" rows="2" aria-describedby="vocabulary-help" placeholder="e.g. Tala, Ateneo de Manila, Kubernetes, barangay"></textarea>
    </div>
    <div class="settings-row settings-row-action">
      <div><label for="skip-quiet-imports">Skip nearly silent audio in imports</label>
        <p id="skip-quiet-help">Speeds up imports with long pauses and preserves timestamps. Leave off for faint recordings.</p></div>
      <input id="skip-quiet-imports" type="checkbox" aria-describedby="skip-quiet-help" ${state.settings.skipQuietImports ? "checked" : ""}>
    </div>
    <div class="settings-row">
      <label for="audio-device">Microphone</label>
      <div class="controls"><select id="audio-device">${microphoneOptions(state.settings.audioDevice)}</select><button id="refresh-mics">Refresh devices</button></div>
    </div>
    <div class="settings-row settings-row-action">
      <label for="retain-live-audio">Keep audio from new recordings</label>
      <input id="retain-live-audio" type="checkbox" ${state.settings.retainLiveAudio ? "checked" : ""}>
    </div>
    <div class="settings-actions"><button id="save-settings" class="primary">Save transcription settings</button></div>`;
}

function modelFileSettings() {
  const { modelPath, modelDir } = state.settings;
  return `<div id="model-library"></div>
      <details class="settings-disclosure">
        <summary>Use an existing model file</summary>
        <label class="field"><span>Existing model path</span><input id="model-path" value="${escape(modelPath || "")}" placeholder="/path/to/ggml-model.bin"></label>
        <label class="field"><span>Additional model directory</span><input id="model-dir" value="${escape(modelDir || "")}" placeholder="Optional directory to search"></label>
        <div class="controls"><button id="choose-model">Choose model file…</button><button id="verify-model" class="primary">Save and verify model</button></div>
      </details>
      <div class="settings-footnote" id="tensor-acceleration" role="status">${escape(state.tensorAcceleration || "Tensor acceleration status appears after Whisper loads.")}</div>`;
}

function generalSettings() {
  return `${appearanceSettings()}
    <div class="settings-row settings-row-action">
      <div><label for="menu-bar-icon">Show Tala in the menu bar</label>
        <p id="menu-bar-icon-help">Access quick recording controls from the menu bar.</p></div>
      <input id="menu-bar-icon" type="checkbox" aria-describedby="menu-bar-icon-help" ${state.settings.menuBarIcon ? "checked" : ""}>
    </div>
    <div class="settings-row settings-row-action settings-storage">
      <div><h3>Transcript folder</h3><p class="settings-path">${escape(state.output || "~/Documents/Tala/")}</p>
        <p>Tala deletes temporary audio after processing.</p></div>
      <button id="open-storage">Open folder</button>
    </div>`;
}

let settingsSection = "transcription";
function focusSettingsSection() {
  $(`#settings-${settingsSection}-heading`).focus({ preventScroll: true });
}
function selectSettingsSection(section) {
  if (section !== settingsSection) {
    $(`#settings-${settingsSection}`).hidden = true;
    $(`[data-settings-section="${settingsSection}"]`).removeAttribute("aria-current");
    settingsSection = section;
    $(`#settings-${section}`).hidden = false;
    $(`[data-settings-section="${section}"]`).setAttribute("aria-current", "true");
    content.scrollTop = 0;
  }
  if (section === "transcription") refreshSettingsMicrophones();
  focusSettingsSection();
}

function bindSettingsSave(selector, operation, read, message, fields = []) {
  const button = $(selector);
  button.onclick = async () => {
    button.disabled = true;
    try {
      await rpc(operation, read());
      acceptSettingsInputs(fields);
      toast(message);
    } catch (e) {
      error(e);
    } finally {
      button.disabled = false;
    }
  };
}

function renderSettings() {
  const s = state.settings;
  const meetings = meetingProviderSettings();
  const sections = [
    ["transcription", "Transcription", recognitionSettings()],
    ["models", "Transcription models", modelFileSettings(), "Models"],
    ["review", "Live transcript review", liveReviewSettings(), "Live review"],
    ["meetings", "Meeting notes", meetings],
    ["media", "Media imports", `<p>FFmpeg handles media files. yt-dlp fetches audio from supported links.</p>
      <div id="dependency-checks" aria-live="polite"></div>${signInHelper()}`],
    ["general", "General", generalSettings()],
  ].filter(([, , body]) => body);
  if (!sections.some(([id]) => id === settingsSection)) settingsSection = "transcription";
  page(`<div class="settings-sidebar">
      <button type="button" id="back-from-settings" class="text-button settings-back">${icon("back")} Back</button>
      <h1>Settings</h1>
      <nav class="settings-nav" aria-label="Settings sections">
        ${sections.map(([id, title, , navLabel]) => `<button type="button" data-settings-section="${id}" aria-controls="settings-${id}" ${id === settingsSection ? 'aria-current="true"' : ""}>${navLabel || title}</button>`).join("")}
      </nav>
    </div>
    <div class="settings-panels">
      ${sections.map(([id, title, body]) => `<section id="settings-${id}" class="settings-group" aria-labelledby="settings-${id}-heading" ${id === settingsSection ? "" : "hidden"}>
        <h2 id="settings-${id}-heading" tabindex="-1">${title}</h2>${body}
      </section>`).join("")}
    </div>`, "settings-page");
  if ($("#back-from-settings")) $("#back-from-settings").onclick = () => navigate("new");
  content.querySelectorAll("[data-settings-section]").forEach((button) => {
    button.onclick = () => selectSettingsSection(button.dataset.settingsSection);
  });
  renderModelLibrary();
  bindMeetingProviderSettings();
  bindMeetingPromptSettings();
  $("#save-live-review").onclick = saveLiveReview;
  const savedReview = s.liveReviewModel || "";
  $("#live-review-model").value = savedReview === state.cleanupModel?.id || state.modelCatalog.some((model) => model.id === savedReview)
    ? savedReview : "";
  $("#live-review-model").onchange = updateLiveReviewControls;
  $("#live-review-enabled").onchange = updateLiveReviewControls;
  $("#download-live-review").onclick = async () => {
    await changeInstalledModel($("#download-live-review"), "downloadModel", $("#live-review-model").value);
    updateLiveReviewControls();
  };
  $("#remove-live-review").onclick = async () => {
    if (!window.confirm("Remove the downloaded Qwen cleanup model?")) return;
    await changeInstalledModel($("#remove-live-review"), "removeModel", state.cleanupModel.id);
    updateLiveReviewControls();
  };
  updateLiveReviewControls();
  bindAppearanceSettings();
  bindSignInHelper();
  renderDependencyChecks();
  refreshDependencies();
  $("#language").value = s.language || "taglish";
  $("#context-prompt").value = s.prompt || "";
  $("#menu-bar-icon").onchange = async (event) => {
    const enabled = event.target.checked;
    try {
      await rpc("menuBarIcon", enabled);
      state.settings.menuBarIcon = enabled;
    } catch (e) {
      event.target.checked = !enabled;
      error(e);
    }
  };
  $("#choose-model").onclick = () => action("pickModel");
  bindSettingsSave("#verify-model", "modelFileSettings", () => ({
    modelPath: $("#model-path").value.trim(),
    modelDir: $("#model-dir").value.trim(),
  }), "Model settings saved", ["model-path", "model-dir"]);
  bindAudioSettings();
  bindCustomTemplateSettings();
  $("#open-storage").onclick = () => action("reveal", "");
  restoreSettingsDrafts();
  if (settingsSection === "transcription") refreshSettingsMicrophones();
}

const draftableSettings = [
  "language", "context-prompt", "skip-quiet-imports", "audio-device", "retain-live-audio",
  "model-path", "model-dir", "live-review-enabled", "live-review-model",
  "meeting-provider", "meeting-provider-model", "meeting-provider-key", "meeting-chatgpt-account", "meeting-chatgpt-model",
  "custom-tpl-name", "custom-tpl-style", "custom-tpl-prompt",
];
const settingsInputDefaults = new Map(), settingsInputDrafts = new Map();
let customTemplatesOpen = false;
function settingsInputValue(node) {
  return node.type === "checkbox" ? node.checked : node.value;
}
function captureSettingsDrafts() {
  for (const [id, initial] of settingsInputDefaults) {
    const node = $(`#${id}`);
    if (!node) continue;
    const value = settingsInputValue(node);
    if (value !== initial) settingsInputDrafts.set(id, value);
    else settingsInputDrafts.delete(id);
  }
  customTemplatesOpen = !!$("#settings-custom-templates")?.open;
}
function acceptSettingsInputs(ids) {
  for (const id of ids) {
    settingsInputDrafts.delete(id);
    const node = view === "settings" && $(`#${id}`);
    if (node) settingsInputDefaults.set(id, settingsInputValue(node));
  }
}
function restoreSettingsDrafts() {
  settingsInputDefaults.clear();
  for (const id of draftableSettings) {
    const node = $(`#${id}`);
    if (!node) continue;
    settingsInputDefaults.set(id, settingsInputValue(node));
    if (!settingsInputDrafts.has(id)) continue;
    const value = settingsInputDrafts.get(id);
    if (node.type === "checkbox") node.checked = value;
    else if (id === "meeting-chatgpt-account") renderChatGPTAccounts(value, settingsInputDrafts.get("meeting-chatgpt-model"));
    else if (id === "audio-device") {
      node.innerHTML = microphoneOptions(value);
      node.value = value;
    } else node.value = value;
  }
  $("#settings-custom-templates").open = customTemplatesOpen;
  updateLiveReviewControls();
  updateMeetingProviderControls();
}

let audioSettingsRequest = Promise.resolve();
function saveAudioSettings(changes) {
  const request = audioSettingsRequest.then(async () => {
    const settings = state.settings;
    const payload = {
      audioDevice: settings.audioDevice || "",
      retainLiveAudio: !!settings.retainLiveAudio,
      skipCloudConfirm: !!settings.skipCloudConfirm,
      ...changes,
    };
    await rpc("audioSettings", payload);
    Object.assign(state.settings, payload);
  });
  audioSettingsRequest = request.catch(() => {});
  return request;
}
async function refreshSettingsMicrophones() {
  const button = $("#refresh-mics");
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    await loadMicrophones();
    const control = view === "settings" && $("#audio-device");
    if (control) {
      const device = control.value;
      control.innerHTML = microphoneOptions(device);
      control.value = device;
    }
  } catch (e) {
    error(e);
  } finally {
    button.disabled = false;
  }
}
function bindAudioSettings() {
  $("#audio-device").value = state.settings.audioDevice || "";
  $("#refresh-mics").onclick = refreshSettingsMicrophones;
  $("#save-settings").onclick = async (event) => {
    const button = event?.currentTarget || $("#save-settings");
    const audioDevice = $("#audio-device").value, retainLiveAudio = $("#retain-live-audio").checked;
    button.disabled = true;
    try {
      const values = {
        language: $("#language").value,
        prompt: $("#context-prompt").value,
        skipQuietImports: $("#skip-quiet-imports").checked,
      };
      await rpc("recognitionSettings", values);
      Object.assign(state.settings, values);
      acceptSettingsInputs(["language", "context-prompt", "skip-quiet-imports"]);
      await saveAudioSettings({ audioDevice, retainLiveAudio });
      acceptSettingsInputs(["audio-device", "retain-live-audio"]);
      toast("Transcription settings saved");
    } catch (e) {
      error(e);
    } finally {
      button.disabled = false;
    }
  };
  const confirm = $("#skip-cloud-confirm");
  confirm.onchange = async () => {
    confirm.disabled = true;
    try {
      await saveAudioSettings({ skipCloudConfirm: confirm.checked });
      updateMeetingProviderControls();
    } catch (e) {
      confirm.checked = !!state.settings.skipCloudConfirm;
      error(e);
    } finally {
      confirm.disabled = false;
    }
  };
}

let changingCustomTemplates = false;
function syncCustomTemplateList() {
  const list = view === "settings" && $("#custom-template-list");
  if (!list) return;
  const custom = state.settings.customTemplates || [];
  list.innerHTML = custom.length ? custom.map((template) =>
    `<div class="template-row"><span>${escape(template.name)}</span><button data-delete-template="${escape(template.id)}" ${changingCustomTemplates ? "disabled" : ""}>Delete</button></div>`
  ).join("") : '<p>No custom templates.</p>';
  list.querySelectorAll("[data-delete-template]").forEach((button) => {
    button.onclick = () => changeCustomTemplates("deleteMeetingTemplate", button.dataset.deleteTemplate);
  });
  $("#save-custom-template").disabled = changingCustomTemplates;
}
async function changeCustomTemplates(operation, data) {
  if (changingCustomTemplates) return;
  const previous = new Set((state.settings.customTemplates || []).map((t) => t.id));
  changingCustomTemplates = true;
  syncCustomTemplateList();
  try {
    const templates = await rpc(operation, data);
    if (Array.isArray(templates)) {
      const builtins = new Set(state.meetingTemplates.filter((t) => !previous.has(t.id)).map((t) => t.id));
      state.meetingTemplates = templates;
      state.settings.customTemplates = templates.filter((t) => !builtins.has(t.id));
    }
    if (operation === "saveMeetingTemplate") {
      if (view === "settings") {
        $("#custom-tpl-name").value = "";
        $("#custom-tpl-prompt").value = "";
      }
      acceptSettingsInputs(["custom-tpl-name", "custom-tpl-prompt"]);
    }
    toast(operation === "saveMeetingTemplate" ? "Template saved" : "Template deleted");
  } catch (e) {
    error(e);
  } finally {
    changingCustomTemplates = false;
    syncCustomTemplateList();
    syncMeetingWorkspace();
  }
}
function bindCustomTemplateSettings() {
  $("#save-custom-template").onclick = () => changeCustomTemplates("saveMeetingTemplate", {
    name: $("#custom-tpl-name").value.trim(),
    style: $("#custom-tpl-style").value,
    prompt: $("#custom-tpl-prompt").value.trim(),
  });
  syncCustomTemplateList();
}
