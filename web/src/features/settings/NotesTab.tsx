import { useEffect, useMemo, useState } from "react";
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
  ReasoningLevel,
} from "@/bridge/types";
import { easeMac } from "@/design/motion";
import { RingProgress, SegmentedControl, Switch } from "@/design/primitives";
import { formatBytes } from "@/lib/format";
import { getModelStatuses, isModelReady } from "@/lib/models";
import { useTalaStore } from "@/store/useTalaStore";

type ProviderCategory = "local" | "plan" | "api";

const NOTE_STYLES = [
  { value: "topic-document-v2", label: "Topic notes refined" },
  { value: "topic-document", label: "Topic notes" },
  { value: "", label: "Keep original outline" },
];

const CATEGORY_OPTIONS: { value: ProviderCategory; label: string }[] = [
  { value: "local", label: "Local" },
  { value: "plan", label: "Subscription plans" },
  { value: "api", label: "API keys" },
];

function categoryForProvider(providerId: string): ProviderCategory {
  if (!providerId) return "local";
  if (providerId === "chatgpt" || providerId === "antigravity") return "plan";
  return "api";
}

function isLocalhostUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

function reasoningOptionsFor(
  providerId: string,
  antigravityVariants?: Record<string, string>,
  antigravitySupportsEffort?: boolean,
): { value: ReasoningLevel; label: string }[] {
  if (providerId === "antigravity") {
    if (!antigravitySupportsEffort && !antigravityVariants) return [];
    const options: { value: ReasoningLevel; label: string }[] = [
      { value: "", label: "Default" },
    ];
    const order: { value: ReasoningLevel; label: string }[] = [
      { value: "low", label: "Low" },
      { value: "medium", label: "Medium" },
      { value: "high", label: "High" },
      { value: "xhigh", label: "Extra high" },
    ];
    const keys = antigravityVariants ? Object.keys(antigravityVariants) : order.map((o) => o.value);
    for (const opt of order) {
      if (keys.includes(opt.value)) {
        options.push(opt);
      }
    }
    return options.length > 1 ? options : [];
  }

  if (providerId === "anthropic") {
    return [
      { value: "", label: "Default" },
      { value: "low", label: "Low" },
      { value: "medium", label: "Medium" },
      { value: "high", label: "High" },
      { value: "xhigh", label: "Max" },
    ];
  }

  return [
    { value: "", label: "Default" },
    { value: "off", label: "Off" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "xhigh", label: "Extra high" },
  ];
}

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
  const planProviders = useMemo(
    () =>
      providers.filter(
        (p) => p.category === "plan" || p.id === "chatgpt" || p.id === "antigravity",
      ),
    [providers],
  );
  const apiProviders = useMemo(
    () =>
      providers.filter(
        (p) => p.category === "api" || (p.id !== "chatgpt" && p.id !== "antigravity"),
      ),
    [providers],
  );

  const [selectedProvider, setSelectedProvider] = useState(
    meetingProviders.provider || "",
  );
  const [modelInput, setModelInput] = useState(meetingProviders.model || "");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [reasoning, setReasoning] = useState<ReasoningLevel>(
    meetingProviders.reasoning || "",
  );
  const [baseUrlInput, setBaseUrlInput] = useState(meetingProviders.baseUrl || "");
  const [labelInput, setLabelInput] = useState(meetingProviders.label || "");
  const [chatGPTAccountId, setChatGPTAccountId] = useState(
    meetingProviders.account || "",
  );
  const [chatGPTModelId, setChatGPTModelId] = useState(
    meetingProviders.provider === "chatgpt" ? meetingProviders.model || "" : "",
  );
  const [antigravityModelId, setAntigravityModelId] = useState(
    meetingProviders.provider === "antigravity" ? meetingProviders.model || "" : "",
  );
  const [savingProvider, setSavingProvider] = useState(false);
  const [chatGPTBusy, setChatGPTBusy] = useState<"" | "signIn" | "refresh" | "signOut">("");
  const [antigravityBusy, setAntigravityBusy] = useState<"" | "signIn" | "refresh" | "signOut">("");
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

  // Sync saved provider fields only when the saved selection itself changes,
  // so async Antigravity startup discovery doesn't reset in-progress edits.
  useEffect(() => {
    const nextProvider = meetingProviders.provider || "";
    setSelectedProvider(nextProvider);
    setModelInput(
      nextProvider && nextProvider !== "chatgpt" && nextProvider !== "antigravity"
        ? meetingProviders.model || ""
        : "",
    );
    setReasoning(meetingProviders.reasoning || "");
    setBaseUrlInput(meetingProviders.baseUrl || "");
    setLabelInput(meetingProviders.label || "");
    setChatGPTAccountId(meetingProviders.account || "");
    setChatGPTModelId(
      nextProvider === "chatgpt" ? meetingProviders.model || "" : "",
    );
    setAntigravityModelId(
      nextProvider === "antigravity" ? meetingProviders.model || "" : "",
    );
  }, [
    meetingProviders.provider,
    meetingProviders.model,
    meetingProviders.account,
    meetingProviders.reasoning,
    meetingProviders.baseUrl,
    meetingProviders.label,
  ]);

  useEffect(() => {
    setPromptDraft({
      documentStyle: "",
      ...(meetingPromptDefaults ?? {}),
      ...(settings.meetingPrompts ?? {}),
    });
  }, [meetingPromptDefaults, settings.meetingPrompts]);

  const category = categoryForProvider(selectedProvider);
  const activeProvider = providers.find((p) => p.id === selectedProvider);
  const isLocal = selectedProvider === "";
  const isChatGPT = selectedProvider === "chatgpt";
  const isAntigravity = selectedProvider === "antigravity";
  const isCustom = selectedProvider === "custom";

  const chatGPTAccounts = meetingProviders.chatGPTAccounts ?? [];
  const selectedAccount = chatGPTAccounts.find((a) => a.id === chatGPTAccountId);
  const accountModels = selectedAccount?.models ?? [];
  const resolvedChatGPTModel = accountModels.some((m) => m.id === chatGPTModelId)
    ? chatGPTModelId
    : accountModels[0]?.id || "";

  const antigravity = meetingProviders.antigravity;
  const antigravityModels = antigravity?.models ?? [];
  const selectedAntigravityModelObj = useMemo(() => {
    if (!antigravityModels.length) return undefined;
    return (
      antigravityModels.find(
        (m) =>
          m.id === antigravityModelId ||
          Object.values(m.variants ?? {}).includes(antigravityModelId),
      ) ?? antigravityModels[0]
    );
  }, [antigravityModels, antigravityModelId]);
  const resolvedAntigravityModel = selectedAntigravityModelObj?.id || "";

  const reasoningOptions = useMemo(
    () =>
      isLocal
        ? []
        : reasoningOptionsFor(
            selectedProvider,
            selectedAntigravityModelObj?.variants,
            selectedAntigravityModelObj?.supportsEffort,
          ),
    [
      isLocal,
      selectedProvider,
      selectedAntigravityModelObj?.variants,
      selectedAntigravityModelObj?.supportsEffort,
    ],
  );

  const effectiveReasoning: ReasoningLevel = reasoningOptions.some(
    (opt) => opt.value === reasoning,
  )
    ? reasoning
    : "";

  const providerBusy =
    savingProvider ||
    Boolean(chatGPTBusy) ||
    Boolean(antigravityBusy) ||
    Boolean(meetingSummary.busy);

  const modelStatuses = getModelStatuses(modelInventory);
  const cleanupStatus = cleanupModel ? modelStatuses[cleanupModel.id] : undefined;
  const cleanupInstalled = isModelReady(cleanupStatus);
  const cleanupTransfer =
    cleanupModel &&
    Boolean(modelInventory.download?.id) &&
    modelInventory.download?.id === cleanupModel.id
      ? modelInventory.download
      : null;

  const handleSelectProvider = (nextId: string) => {
    setSelectedProvider(nextId);
    setApiKeyInput("");
    if (nextId === meetingProviders.provider) {
      setModelInput(
        nextId && nextId !== "chatgpt" && nextId !== "antigravity"
          ? meetingProviders.model || ""
          : "",
      );
      setReasoning(meetingProviders.reasoning || "");
      setBaseUrlInput(meetingProviders.baseUrl || "");
      setLabelInput(meetingProviders.label || "");
      if (nextId === "antigravity") {
        setAntigravityModelId(meetingProviders.model || "");
      }
      if (nextId === "chatgpt") {
        setChatGPTModelId(meetingProviders.model || "");
      }
    } else {
      setModelInput("");
      setReasoning("");
      if (nextId !== "custom") {
        setBaseUrlInput("");
        setLabelInput("");
      }
    }
  };

  const handleSelectCategory = (nextCat: ProviderCategory) => {
    if (nextCat === category) return;
    if (nextCat === "local") {
      handleSelectProvider("");
    } else if (nextCat === "plan") {
      const savedIsPlan = categoryForProvider(meetingProviders.provider || "") === "plan";
      const fallback = planProviders[0]?.id || "chatgpt";
      handleSelectProvider(savedIsPlan ? meetingProviders.provider! : fallback);
    } else {
      const savedIsApi = categoryForProvider(meetingProviders.provider || "") === "api";
      const fallback = apiProviders[0]?.id || "openai";
      handleSelectProvider(savedIsApi ? meetingProviders.provider! : fallback);
    }
  };

  const handleSaveProvider = async () => {
    if (providerBusy) return;
    setSavingProvider(true);
    try {
      const chosenModel = isChatGPT
        ? resolvedChatGPTModel
        : isAntigravity
          ? resolvedAntigravityModel
          : modelInput.trim();
      const result = await bridge.rpc<MeetingProvidersState>("meetingProvider", {
        provider: selectedProvider,
        model: isLocal ? "" : chosenModel,
        key: isChatGPT || isAntigravity || isLocal ? "" : apiKeyInput,
        account: isChatGPT ? chatGPTAccountId : "",
        reasoning: isLocal ? "" : effectiveReasoning,
        baseUrl: isCustom ? baseUrlInput.trim() : "",
        label: isCustom ? labelInput.trim() : "",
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
    if (!activeProvider?.hasKey || providerBusy || isChatGPT || isAntigravity) return;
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

  const handleAntigravityAction = async (
    operation: "signIn" | "refresh" | "signOut",
  ) => {
    if (providerBusy) return;
    setAntigravityBusy(operation);
    try {
      const result = await bridge.rpc<MeetingProvidersState>(
        "antigravityAccount",
        { operation },
      );
      if (result) {
        useTalaStore.setState({ meetingProviders: result });
        if (operation === "signOut") pushToast("Signed out of Google Antigravity");
        else if (operation === "signIn") pushToast("Google Antigravity connected");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/context cancel+ed/i.test(msg)) {
        pushToast("Google Antigravity sign-in canceled");
      } else {
        setError(err);
      }
    } finally {
      setAntigravityBusy("");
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
      : isAntigravity
        ? !antigravity?.installed ||
          !antigravity?.signedIn ||
          !resolvedAntigravityModel
        : isCustom
          ? !baseUrlInput.trim() ||
            !modelInput.trim() ||
            (!activeProvider?.hasKey &&
              !apiKeyInput.trim() &&
              !isLocalhostUrl(baseUrlInput))
          : Boolean(activeProvider) &&
            !activeProvider?.hasKey &&
            !apiKeyInput.trim());

  const promptsDirty =
    (promptDraft.documentStyle || "") !== (savedPrompts.documentStyle || "") ||
    (promptDraft.summary || "") !== (savedPrompts.summary || "") ||
    (promptDraft.enhancement || "") !== (savedPrompts.enhancement || "");

  const customTemplates = settings.customTemplates ?? [];

  const apiProviderHint =
    selectedProvider === "openai"
      ? "Pay-as-you-go API key (separate from ChatGPT subscriptions)."
      : selectedProvider === "gemini"
        ? "API key from Google AI Studio."
        : selectedProvider === "anthropic"
          ? "API key from Anthropic Console."
          : selectedProvider === "custom"
            ? "Any OpenAI-compatible API (OpenRouter, Groq, DeepSeek, Mistral, local server)."
            : "";

  return (
    <div className="flex flex-col gap-5">
      {/* Provider picker */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <span className="text-[12px] font-semibold text-[var(--ink-secondary)]">
            Enhancement Provider
          </span>
          <SegmentedControl<ProviderCategory>
            layoutId="settings-provider-category"
            size="xs"
            ariaLabel="Provider category"
            value={category}
            onChange={handleSelectCategory}
            options={CATEGORY_OPTIONS}
          />
        </div>

        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
          {/* Category-specific provider selector */}
          {category === "plan" && (
            <div className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <label
                htmlFor="settings-provider-select"
                className="shrink-0 text-[13px] font-medium text-[var(--ink)]"
              >
                Plan
              </label>
              <select
                id="settings-provider-select"
                value={selectedProvider}
                disabled={providerBusy}
                onChange={(e) => handleSelectProvider(e.target.value)}
                className="w-full min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50 sm:max-w-[280px]"
              >
                {planProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {category === "api" && (
            <div className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <label
                htmlFor="settings-provider-select"
                className="shrink-0 text-[13px] font-medium text-[var(--ink)]"
              >
                API provider
              </label>
              <select
                id="settings-provider-select"
                value={selectedProvider}
                disabled={providerBusy}
                onChange={(e) => handleSelectProvider(e.target.value)}
                className="w-full min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50 sm:max-w-[280px]"
              >
                {apiProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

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
                      ? "ChatGPT plan usage is enabled for this account (separate from OpenAI API keys)."
                      : selectedAccount?.signedIn
                        ? "Allow ChatGPT plan usage to enhance notes."
                        : "Use an eligible ChatGPT Plus, Pro, or Business plan. Separate from OpenAI API keys."}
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

            {isAntigravity && (
              <div className="flex flex-col gap-3">
                <p className="m-0 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                  Uses your Google account through the official local Antigravity CLI
                  (<code className="rounded bg-[var(--bg)] px-1 font-mono text-[11.5px]">agy</code>).
                  Tala never reads your Google credentials.
                </p>

                {!antigravity?.installed ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="text-[12.5px] font-medium text-[var(--ink)]">
                      Antigravity CLI (agy) not detected
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => bridge.fire("openAntigravityDocs")}
                        className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                      >
                        Install Antigravity
                        <ExternalLink className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={providerBusy}
                        onClick={() => void handleAntigravityAction("refresh")}
                        className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${antigravityBusy === "refresh" ? "animate-spin" : ""}`}
                        />
                        Recheck
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectProvider("gemini")}
                        className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        Use Gemini API key instead
                      </button>
                    </div>
                  </div>
                ) : !antigravity.signedIn ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="text-[12px] text-[var(--ink-secondary)]">
                      {antigravityBusy === "signIn"
                        ? "Finish signing in with Google in your browser…"
                        : "Signed out · Sign in to link your Google AI plan via agy."}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={providerBusy}
                        onClick={() => void handleAntigravityAction("signIn")}
                        className="rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                      >
                        Sign in with Google
                      </button>
                      {antigravityBusy === "signIn" && (
                        <button
                          type="button"
                          onClick={() => bridge.fire("cancelAntigravityConnection")}
                          className="rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={providerBusy}
                        onClick={() => void handleAntigravityAction("refresh")}
                        className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${antigravityBusy === "refresh" ? "animate-spin" : ""}`}
                        />
                        Recheck
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                          Account
                        </span>
                        <div className="flex h-[32px] items-center truncate rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12.5px] text-[var(--ink)]">
                          {antigravity.account || "Signed in"}
                        </div>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor="settings-antigravity-model"
                          className="text-[12px] font-medium text-[var(--ink-secondary)]"
                        >
                          Model
                        </label>
                        <select
                          id="settings-antigravity-model"
                          value={resolvedAntigravityModel}
                          disabled={providerBusy || antigravityModels.length === 0}
                          onChange={(e) => setAntigravityModelId(e.target.value)}
                          className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                        >
                          {antigravityModels.length === 0 ? (
                            <option value="">No models available</option>
                          ) : (
                            antigravityModels.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    </div>

                    {antigravity.error && (
                      <div className="text-[12px] text-[var(--danger)]">
                        {antigravity.error}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={providerBusy}
                        onClick={() => void handleAntigravityAction("refresh")}
                        className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${antigravityBusy === "refresh" ? "animate-spin" : ""}`}
                        />
                        Refresh models
                      </button>
                      <button
                        type="button"
                        disabled={providerBusy}
                        onClick={() => void handleAntigravityAction("signOut")}
                        className="rounded-[7px] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-45 cursor-pointer"
                      >
                        Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeProvider && category === "api" && (
              <div className="flex flex-col gap-3">
                {apiProviderHint && (
                  <p className="m-0 text-[12px] text-[var(--ink-muted)]">
                    {apiProviderHint}
                  </p>
                )}

                {isCustom && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="settings-provider-base-url"
                        className="text-[12px] font-medium text-[var(--ink-secondary)]"
                      >
                        Base URL
                      </label>
                      <input
                        id="settings-provider-base-url"
                        value={baseUrlInput}
                        disabled={providerBusy}
                        autoCapitalize="off"
                        spellCheck={false}
                        onChange={(e) => setBaseUrlInput(e.target.value)}
                        placeholder="https://openrouter.ai/api/v1"
                        className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="settings-provider-label"
                        className="text-[12px] font-medium text-[var(--ink-secondary)]"
                      >
                        Provider name (optional)
                      </label>
                      <input
                        id="settings-provider-label"
                        value={labelInput}
                        disabled={providerBusy}
                        maxLength={60}
                        onChange={(e) => setLabelInput(e.target.value)}
                        placeholder="e.g. OpenRouter, Groq"
                        className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                      />
                    </div>
                  </div>
                )}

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
                    maxLength={160}
                    onChange={(e) => setModelInput(e.target.value)}
                    placeholder={
                      isCustom
                        ? "e.g. openai/gpt-5.4-mini"
                        : activeProvider.defaultModel
                    }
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
                    maxLength={4096}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      activeProvider.hasKey
                        ? "Enter a new key to replace it"
                        : isCustom && isLocalhostUrl(baseUrlInput)
                          ? "Optional for localhost servers"
                          : "Paste any API key"
                    }
                    className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                  />
                </div>
              </div>
            )}

            {/* Shared reasoning level control for Plans & API keys */}
            {!isLocal && reasoningOptions.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                <label
                  htmlFor="settings-provider-reasoning"
                  className="text-[12px] font-medium text-[var(--ink-secondary)]"
                >
                  Reasoning level
                </label>
                <select
                  id="settings-provider-reasoning"
                  value={effectiveReasoning}
                  disabled={providerBusy}
                  onChange={(e) => setReasoning(e.target.value as ReasoningLevel)}
                  className="rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
                >
                  {reasoningOptions.map((opt) => (
                    <option key={opt.value || "default"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Save provider footer */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2">
            <div>
              {activeProvider?.hasKey && category === "api" && (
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
