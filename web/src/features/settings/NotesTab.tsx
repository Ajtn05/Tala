import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  LayoutTemplate,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { bridge } from "@/bridge/client";
import type {
  MeetingPrompts,
  MeetingProvidersState,
  MeetingTemplate,
} from "@/bridge/types";
import { easeMac } from "@/design/motion";
import { RingProgress, Switch } from "@/design/primitives";
import { formatBytes } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";

const NOTE_STYLES = [
  { value: "topic-document-v2", label: "Topic notes refined" },
  { value: "topic-document", label: "Topic notes" },
  { value: "", label: "Keep original outline" },
];

export function NotesTab() {
  const settings = useTalaStore((s) => s.settings);
  const meetingProviders = useTalaStore((s) => s.meetingProviders);
  const meetingSummary = useTalaStore((s) => s.meetingSummary);
  const meetingPromptDefaults = useTalaStore((s) => s.meetingPromptDefaults);
  const meetingTemplates = useTalaStore((s) => s.meetingTemplates);
  const cleanupModel = useTalaStore((s) => s.cleanupModel);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const setError = useTalaStore((s) => s.setError);
  const pushToast = useTalaStore((s) => s.pushToast);

  const providers = meetingProviders.providers ?? [];

  const [selectedProvider, setSelectedProvider] = useState(
    meetingProviders.provider || "",
  );
  const [modelInput, setModelInput] = useState(meetingProviders.model || "");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [chatGPTAccountId, setChatGPTAccountId] = useState(
    meetingProviders.account || "",
  );
  const [chatGPTModelId, setChatGPTModelId] = useState(
    meetingProviders.model || "",
  );
  const [savingProvider, setSavingProvider] = useState(false);
  const [chatGPTBusy, setChatGPTBusy] = useState<"" | "signIn" | "refresh" | "signOut">("");
  const [savingSkipConfirm, setSavingSkipConfirm] = useState(false);

  // Disclosures
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  // Prompt draft
  const savedPrompts: MeetingPrompts = {
    documentStyle: "",
    ...(meetingPromptDefaults ?? {}),
    ...(settings.meetingPrompts ?? {}),
  };
  const [promptDraft, setPromptDraft] = useState<MeetingPrompts>(savedPrompts);
  const [savingPrompts, setSavingPrompts] = useState(false);

  // Custom templates form
  const [tplName, setTplName] = useState("");
  const [tplStyle, setTplStyle] = useState("topic-document-v2");
  const [tplPrompt, setTplPrompt] = useState("");
  const [changingTemplates, setChangingTemplates] = useState(false);

  useEffect(() => {
    setSelectedProvider(meetingProviders.provider || "");
    setModelInput(meetingProviders.model || "");
    setChatGPTAccountId(meetingProviders.account || "");
    setChatGPTModelId(meetingProviders.model || "");
  }, [
    meetingProviders.provider,
    meetingProviders.model,
    meetingProviders.account,
  ]);

  useEffect(() => {
    setPromptDraft({
      documentStyle: "",
      ...(meetingPromptDefaults ?? {}),
      ...(settings.meetingPrompts ?? {}),
    });
  }, [meetingPromptDefaults, settings.meetingPrompts]);

  const activeProvider = providers.find((p) => p.id === selectedProvider);
  const isLocal = selectedProvider === "";
  const isChatGPT = selectedProvider === "chatgpt";
  const chatGPTAccounts = meetingProviders.chatGPTAccounts ?? [];
  const selectedAccount = chatGPTAccounts.find((a) => a.id === chatGPTAccountId);
  const accountModels = selectedAccount?.models ?? [];
  const resolvedChatGPTModel = accountModels.some((m) => m.id === chatGPTModelId)
    ? chatGPTModelId
    : accountModels[0]?.id || "";

  const providerBusy =
    savingProvider || Boolean(chatGPTBusy) || Boolean(meetingSummary.busy);

  const cleanupStatus = cleanupModel
    ? modelInventory.states?.[cleanupModel.id]
    : undefined;
  const cleanupInstalled = Boolean(cleanupStatus?.path);
  const cleanupTransfer =
    cleanupModel && modelInventory.download?.id === cleanupModel.id
      ? modelInventory.download
      : null;

  const handleSelectProvider = (nextId: string) => {
    setSelectedProvider(nextId);
    setApiKeyInput("");
    setModelInput(nextId === meetingProviders.provider ? meetingProviders.model || "" : "");
  };

  const handleSaveProvider = async () => {
    if (providerBusy) return;
    setSavingProvider(true);
    try {
      const result = await bridge.rpc<MeetingProvidersState>("meetingProvider", {
        provider: selectedProvider,
        model: isChatGPT ? resolvedChatGPTModel : modelInput.trim(),
        key: isChatGPT ? "" : apiKeyInput,
        account: isChatGPT ? chatGPTAccountId : "",
      });
      if (result) {
        useTalaStore.setState({ meetingProviders: result });
      }
      setApiKeyInput("");
      pushToast("Meeting notes provider saved");
    } catch (err) {
      setError(err);
    } finally {
      setSavingProvider(false);
    }
  };

  const handleRemoveKey = async () => {
    if (!activeProvider?.hasKey || providerBusy) return;
    if (
      !window.confirm(
        `Remove the saved ${activeProvider.name} API key from Tala?`,
      )
    ) {
      return;
    }
    setSavingProvider(true);
    try {
      const result = await bridge.rpc<MeetingProvidersState>(
        "removeMeetingProviderKey",
        activeProvider.id,
      );
      if (result) {
        useTalaStore.setState({ meetingProviders: result });
      }
      setApiKeyInput("");
      pushToast("Saved API key removed");
    } catch (err) {
      setError(err);
    } finally {
      setSavingProvider(false);
    }
  };

  const handleChatGPTAccount = async (
    operation: "signIn" | "refresh" | "signOut",
  ) => {
    if (providerBusy) return;
    setChatGPTBusy(operation);
    try {
      const result = await bridge.rpc<MeetingProvidersState>("chatGPTAccount", {
        operation,
        account: chatGPTAccountId,
      });
      if (result) {
        useTalaStore.setState({ meetingProviders: result });
        const nextId = result.selected || "";
        setChatGPTAccountId(nextId);
        const nextAcc = result.chatGPTAccounts?.find((a) => a.id === nextId);
        if (nextAcc?.models?.length) {
          setChatGPTModelId(
            nextAcc.models.some((m) => m.id === resolvedChatGPTModel)
              ? resolvedChatGPTModel
              : nextAcc.models[0].id,
          );
        }
        if (result.notice) pushToast(result.notice);
        else if (operation === "signOut") pushToast("Signed out of ChatGPT");
        else if (operation === "signIn") pushToast("ChatGPT account connected");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/context cancel+ed/i.test(msg)) {
        pushToast("ChatGPT sign-in canceled");
      } else {
        setError(err);
      }
    } finally {
      setChatGPTBusy("");
    }
  };

  const handleDownloadCleanup = async () => {
    if (!cleanupModel) return;
    try {
      await bridge.rpc("downloadModel", cleanupModel.id);
      pushToast("Qwen model ready");
    } catch (err) {
      setError(err);
    }
  };

  const handleRemoveCleanup = async () => {
    if (!cleanupModel) return;
    if (!window.confirm("Remove the downloaded Qwen cleanup model?")) return;
    try {
      await bridge.rpc("removeModel", cleanupModel.id);
      pushToast("Qwen model removed");
    } catch (err) {
      setError(err);
    }
  };

  const handleToggleSkipConfirm = async (checked: boolean) => {
    setSavingSkipConfirm(true);
    const payload = {
      audioDevice: settings.audioDevice || "",
      retainLiveAudio: Boolean(settings.retainLiveAudio),
      skipCloudConfirm: checked,
    };
    try {
      await bridge.rpc("audioSettings", payload);
      useTalaStore.setState((s) => ({
        settings: { ...s.settings, ...payload },
      }));
    } catch (err) {
      setError(err);
    } finally {
      setSavingSkipConfirm(false);
    }
  };

  const handleSavePrompts = async () => {
    setSavingPrompts(true);
    try {
      const saved = await bridge.rpc<MeetingPrompts>(
        "meetingPrompts",
        promptDraft,
      );
      useTalaStore.setState((s) => ({
        settings: { ...s.settings, meetingPrompts: saved || promptDraft },
      }));
      pushToast("Meeting prompts saved");
    } catch (err) {
      setError(err);
    } finally {
      setSavingPrompts(false);
    }
  };

  const handleChangeTemplates = async (
    operation: "saveMeetingTemplate" | "deleteMeetingTemplate",
    data: unknown,
  ) => {
    if (changingTemplates) return;
    const prevCustomIds = new Set(
      (settings.customTemplates ?? []).map((t) => t.id),
    );
    setChangingTemplates(true);
    try {
      const templates = await bridge.rpc<MeetingTemplate[]>(operation, data);
      if (Array.isArray(templates)) {
        const builtinIds = new Set(
          meetingTemplates
            .filter((t) => !prevCustomIds.has(t.id))
            .map((t) => t.id),
        );
        useTalaStore.setState((s) => ({
          meetingTemplates: templates,
          settings: {
            ...s.settings,
            customTemplates: templates.filter((t) => !builtinIds.has(t.id)),
          },
        }));
      }
      if (operation === "saveMeetingTemplate") {
        setTplName("");
        setTplPrompt("");
        pushToast("Template saved");
      } else {
        pushToast("Template deleted");
      }
    } catch (err) {
      setError(err);
    } finally {
      setChangingTemplates(false);
    }
  };

  const saveProviderDisabled =
    providerBusy ||
    (isChatGPT
      ? !selectedAccount?.authorized || !resolvedChatGPTModel
      : Boolean(activeProvider) && !activeProvider?.hasKey && !apiKeyInput.trim());

  const promptsDirty =
    (promptDraft.documentStyle || "") !== (savedPrompts.documentStyle || "") ||
    (promptDraft.summary || "") !== (savedPrompts.summary || "") ||
    (promptDraft.enhancement || "") !== (savedPrompts.enhancement || "");

  const customTemplates = settings.customTemplates ?? [];

  return (
    <div className="flex flex-col gap-5">
      {/* Provider picker */}
      <div className="flex flex-col gap-2">
        <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          Enhancement Provider
        </div>

        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
          {/* Single Provider select */}
          <div className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <label
              htmlFor="settings-provider-select"
              className="shrink-0 text-[13px] font-medium text-[var(--ink)]"
            >
              Provider
            </label>
            <select
              id="settings-provider-select"
              value={selectedProvider}
              disabled={providerBusy}
              onChange={(e) => handleSelectProvider(e.target.value)}
              className="w-full min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50 sm:max-w-[280px]"
            >
              <option value="">
                Local · {cleanupModel?.name || "Qwen3.5 4B Q4"}
              </option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Active provider configuration */}
          <div className="flex flex-col gap-3 p-3.5">
            {isLocal && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[var(--ink)]">
                    {cleanupModel?.name || "Qwen3.5 4B Q4"}
                  </div>
                  <div className="text-[12px] text-[var(--ink-muted)]">
                    Runs offline on this Mac
                    {cleanupModel ? ` · ${formatBytes(cleanupModel.bytes)}` : ""}
                  </div>
                  {cleanupTransfer && cleanupModel && (
                    <div className="mt-1.5 flex items-center gap-2 text-[11.5px] text-[var(--ink-secondary)]">
                      <RingProgress
                        progress={
                          cleanupModel.bytes > 0
                            ? cleanupTransfer.bytes / cleanupModel.bytes
                            : 0
                        }
                        size={15}
                      />
                      <span>
                        {cleanupTransfer.bytes >= cleanupModel.bytes
                          ? "Verifying download…"
                          : `${formatBytes(cleanupTransfer.bytes)} of ${formatBytes(cleanupModel.bytes)}`}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {cleanupInstalled ? (
                    <>
                      <span className="text-[12px] font-medium text-[var(--success)]">
                        Ready
                      </span>
                      {cleanupStatus?.managed && (
                        <button
                          type="button"
                          disabled={Boolean(modelInventory.busy)}
                          onClick={() => void handleRemoveCleanup()}
                          title="Remove Qwen model"
                          aria-label="Remove Qwen model"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    cleanupModel && (
                      <button
                        type="button"
                        disabled={Boolean(modelInventory.busy)}
                        onClick={() => void handleDownloadCleanup()}
                        className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {cleanupTransfer ? "Downloading…" : "Download"}
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {isChatGPT && (
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="settings-chatgpt-account"
                      className="text-[12px] font-medium text-[var(--ink-secondary)]"
                    >
                      Account
                    </label>
                    <select
                      id="settings-chatgpt-account"
                      value={chatGPTAccountId}
                      disabled={providerBusy}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setChatGPTAccountId(nextId);
                        setChatGPTModelId(
                          nextId === meetingProviders.account
                            ? meetingProviders.model || ""
                            : "",
                        );
                      }}
                      className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                    >
                      <option value="">Connect an account…</option>
                      {chatGPTAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedAccount?.authorized && accountModels.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="settings-chatgpt-model"
                        className="text-[12px] font-medium text-[var(--ink-secondary)]"
                      >
                        Model
                      </label>
                      <select
                        id="settings-chatgpt-model"
                        value={resolvedChatGPTModel}
                        disabled={providerBusy}
                        onChange={(e) => setChatGPTModelId(e.target.value)}
                        className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                      >
                        {accountModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="text-[12px] text-[var(--ink-muted)]">
                  {chatGPTBusy === "signIn"
                    ? "Finish signing in in your browser…"
                    : selectedAccount?.authorized
                      ? "ChatGPT plan usage is enabled for this account."
                      : selectedAccount?.signedIn
                        ? "Allow ChatGPT plan usage to enhance notes."
                        : "Use an eligible ChatGPT plan. Recording stays on this Mac."}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={providerBusy}
                    onClick={() => void handleChatGPTAccount("signIn")}
                    className="rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                  >
                    Continue with ChatGPT
                  </button>
                  {chatGPTBusy === "signIn" && (
                    <button
                      type="button"
                      onClick={() => bridge.fire("cancelChatGPTConnection")}
                      className="rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  {selectedAccount?.authorized && (
                    <button
                      type="button"
                      disabled={providerBusy}
                      onClick={() => void handleChatGPTAccount("refresh")}
                      className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Refresh models
                    </button>
                  )}
                  {selectedAccount?.signedIn && (
                    <button
                      type="button"
                      disabled={providerBusy}
                      onClick={() => void handleChatGPTAccount("signOut")}
                      className="rounded-[7px] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-45 cursor-pointer"
                    >
                      Sign out
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-4 text-[11.5px] text-[var(--ink-muted)]">
                  <button
                    type="button"
                    onClick={() => bridge.fire("manageChatGPTUsage")}
                    className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer"
                  >
                    Manage usage <ExternalLink className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => bridge.fire("chatGPTPrivacy")}
                    className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer"
                  >
                    Privacy <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            {activeProvider && !isChatGPT && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="settings-provider-model"
                    className="text-[12px] font-medium text-[var(--ink-secondary)]"
                  >
                    Model ID
                  </label>
                  <input
                    id="settings-provider-model"
                    value={modelInput}
                    disabled={providerBusy}
                    autoCapitalize="off"
                    spellCheck={false}
                    maxLength={128}
                    onChange={(e) => setModelInput(e.target.value)}
                    placeholder={activeProvider.defaultModel}
                    className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="settings-provider-key"
                      className="text-[12px] font-medium text-[var(--ink-secondary)]"
                    >
                      API key
                    </label>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)]">
                      <KeyRound className="h-3 w-3" />
                      {activeProvider.hasKey
                        ? "Saved in Keychain"
                        : "Stored in Keychain"}
                    </span>
                  </div>
                  <input
                    id="settings-provider-key"
                    type="password"
                    value={apiKeyInput}
                    disabled={providerBusy}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={2048}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      activeProvider.hasKey
                        ? "Enter a new key to replace it"
                        : "Paste your provider API key"
                    }
                    className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Save provider footer */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2">
            <div>
              {activeProvider?.hasKey && !isChatGPT && (
                <button
                  type="button"
                  disabled={providerBusy}
                  onClick={() => void handleRemoveKey()}
                  className="rounded-[7px] px-2 py-1 text-[12px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-40 cursor-pointer"
                >
                  Remove key
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={saveProviderDisabled}
              onClick={() => void handleSaveProvider()}
              className="rounded-[7px] bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-40 cursor-pointer"
            >
              {savingProvider ? "Saving…" : "Save provider"}
            </button>
          </div>
        </div>
      </div>

      {/* Skip cloud confirmation */}
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)]">
        <div
          className="flex items-center justify-between gap-4 px-3.5 py-2.5"
          title="Don’t prompt before sending notes and transcript to a cloud provider"
        >
          <label
            htmlFor="settings-skip-cloud"
            className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
          >
            Skip cloud confirmation
          </label>
          <Switch
            id="settings-skip-cloud"
            checked={Boolean(settings.skipCloudConfirm)}
            disabled={savingSkipConfirm}
            ariaLabel="Skip confirmation for cloud meeting requests"
            onChange={(checked) => void handleToggleSkipConfirm(checked)}
          />
        </div>
      </div>

      {/* Disclosures */}
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
        {meetingPromptDefaults && (
          <div>
            <button
              type="button"
              onClick={() => setPromptsOpen((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]/60 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                Note style & custom prompts
              </span>
              <ChevronRight
                className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform duration-150 ${
                  promptsOpen ? "rotate-90" : ""
                }`}
              />
            </button>
            <AnimatePresence initial={false}>
              {promptsOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.16, ease: easeMac }}
                  className="overflow-hidden border-t border-[var(--line)]"
                >
                  <div className="flex flex-col gap-3 p-3.5">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="settings-note-style"
                        className="text-[12px] font-medium text-[var(--ink-secondary)]"
                      >
                        Note style
                      </label>
                      <select
                        id="settings-note-style"
                        value={promptDraft.documentStyle || ""}
                        disabled={savingPrompts}
                        onChange={(e) =>
                          setPromptDraft((d) => ({
                            ...d,
                            documentStyle: e.target.value,
                          }))
                        }
                        className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                      >
                        {NOTE_STYLES.map((opt) => (
                          <option key={opt.value || "outline"} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!promptDraft.documentStyle && (
                      <div className="flex flex-col gap-3 pt-1">
                        {(
                          [
                            {
                              id: "summary",
                              label: "Empty notebook prompt",
                            },
                            {
                              id: "enhancement",
                              label: "Notebook with written notes prompt",
                            },
                          ] as const
                        ).map((field) => (
                          <div key={field.id} className="flex flex-col gap-1">
                            <div className="flex items-center justify-between">
                              <label
                                htmlFor={`settings-prompt-${field.id}`}
                                className="text-[12px] font-medium text-[var(--ink-secondary)]"
                              >
                                {field.label}
                              </label>
                              <button
                                type="button"
                                disabled={
                                  savingPrompts ||
                                  promptDraft[field.id] ===
                                    meetingPromptDefaults[field.id]
                                }
                                onClick={() =>
                                  setPromptDraft((d) => ({
                                    ...d,
                                    [field.id]: meetingPromptDefaults[field.id] || "",
                                  }))
                                }
                                className="text-[11.5px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
                              >
                                Reset
                              </button>
                            </div>
                            <textarea
                              id={`settings-prompt-${field.id}`}
                              rows={5}
                              value={promptDraft[field.id] || ""}
                              readOnly={savingPrompts}
                              onChange={(e) =>
                                setPromptDraft((d) => ({
                                  ...d,
                                  [field.id]: e.target.value,
                                }))
                              }
                              className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingPrompts || !promptsDirty}
                        onClick={() => void handleSavePrompts()}
                        className="rounded-[7px] bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)] hover:brightness-105 disabled:opacity-40 cursor-pointer"
                      >
                        {savingPrompts ? "Saving…" : "Save prompts"}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={() => setTemplatesOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]/60 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <LayoutTemplate className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              Custom templates
              {customTemplates.length > 0 && (
                <span className="text-[11.5px] font-medium text-[var(--ink-muted)]">
                  · {customTemplates.length}
                </span>
              )}
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform duration-150 ${
                templatesOpen ? "rotate-90" : ""
              }`}
            />
          </button>
          <AnimatePresence initial={false}>
            {templatesOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.16, ease: easeMac }}
                className="overflow-hidden border-t border-[var(--line)]"
              >
                <div className="flex flex-col gap-3 p-3.5">
                  {customTemplates.length > 0 ? (
                    <div className="overflow-hidden rounded-[7px] border border-[var(--line)] bg-[var(--bg)] divide-y divide-[var(--line)]">
                      {customTemplates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className="flex items-center justify-between gap-2 px-3 py-2"
                        >
                          <span className="truncate text-[12.5px] font-medium text-[var(--ink)]">
                            {tpl.name}
                          </span>
                          <button
                            type="button"
                            disabled={changingTemplates}
                            aria-label={`Delete ${tpl.name}`}
                            onClick={() =>
                              void handleChangeTemplates(
                                "deleteMeetingTemplate",
                                tpl.id,
                              )
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[12px] text-[var(--ink-muted)]">
                      No custom templates yet.
                    </div>
                  )}

                  <div className="grid gap-2 border-t border-[var(--line)] pt-2.5 sm:grid-cols-2">
                    <input
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="Template name"
                      className="rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                    />
                    <select
                      value={tplStyle}
                      onChange={(e) => setTplStyle(e.target.value)}
                      className="rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                    >
                      {NOTE_STYLES.map((opt) => (
                        <option key={opt.value || "outline"} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={3}
                    value={tplPrompt}
                    onChange={(e) => setTplPrompt(e.target.value)}
                    placeholder="Instructions for how to structure the notes…"
                    className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={changingTemplates || !tplName.trim() || !tplPrompt.trim()}
                      onClick={() =>
                        void handleChangeTemplates("saveMeetingTemplate", {
                          name: tplName.trim(),
                          style: tplStyle,
                          prompt: tplPrompt.trim(),
                        })
                      }
                      className="rounded-[7px] bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)] hover:brightness-105 disabled:opacity-40 cursor-pointer"
                    >
                      Save template
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
