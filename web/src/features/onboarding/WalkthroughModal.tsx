import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlignLeft,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Link2,
  List,
  Lock,
  MessageSquare,
  Mic,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Search,
  Settings,
  Share,
  Sparkles,
  SquarePen,
  Upload,
  Users,
  X,
  Zap,
} from "lucide-react";
import { bridge } from "@/bridge/client";
import { preferences } from "@/bridge/preferences";
import type {
  DependenciesReport,
  MeetingProvidersState,
  URLAuth,
} from "@/bridge/types";
import { easeMac } from "@/design/motion";
import { ModalSheet, SegmentedControl } from "@/design/primitives";
import { formatBytes } from "@/lib/format";
import {
  getModelStatuses,
  getReadyWhisperModels,
  isModelChecking,
  isModelReady,
} from "@/lib/models";
import { useTalaStore } from "@/store/useTalaStore";

type TourStepId =
  | "tour-capture"
  | "tour-import"
  | "tour-session"
  | "tour-shortcuts";
type SetupStepId = "whisper" | "ai" | "media" | "urlAuth";
type StepId = TourStepId | SetupStepId;
type AiCategory = "plan" | "local" | "api";
type ApiProviderKey = "gemini" | "openai" | "anthropic" | "custom";

interface StepItem {
  id: StepId;
  label: string;
}

const TOUR_STEPS: { id: TourStepId; label: string }[] = [
  { id: "tour-capture", label: "Capture" },
  { id: "tour-import", label: "Import" },
  { id: "tour-session", label: "Session" },
  { id: "tour-shortcuts", label: "Shortcuts" },
];

function isTourStep(id: StepId): id is TourStepId {
  return TOUR_STEPS.some((t) => t.id === id);
}

const TOOL_SPECS = [
  {
    name: "ffmpeg" as const,
    role: "Reads audio and video files you drop into Tala",
  },
  {
    name: "ffprobe" as const,
    role: "Checks recording length and chapters",
  },
  {
    name: "yt-dlp" as const,
    role: "Downloads audio from pasted web links",
  },
];

const BROWSER_TILES = [
  { id: "", label: "Public only" },
  { id: "chrome", label: "Chrome" },
  { id: "safari", label: "Safari" },
  { id: "firefox", label: "Firefox" },
  { id: "zen", label: "Zen" },
  { id: "edge", label: "Edge" },
  { id: "brave", label: "Brave" },
  { id: "other", label: "Dia / Other" },
] as const;

const API_PROVIDER_GUIDE: Record<
  ApiProviderKey,
  {
    name: string;
    short: string;
    defaultModel: string;
    linkLabel: string;
    url: string;
    step2: string;
  }
> = {
  gemini: {
    name: "Google Gemini (free tier available)",
    short: "Google Gemini",
    defaultModel: "gemini-3.8-flash",
    linkLabel: "Open Google AI Studio",
    url: "https://aistudio.google.com/apikey",
    step2: "Sign in with Google, click Create API key, and copy it.",
  },
  openai: {
    name: "OpenAI API",
    short: "OpenAI",
    defaultModel: "gpt-5.4-mini",
    linkLabel: "Open OpenAI API keys",
    url: "https://platform.openai.com/api-keys",
    step2:
      "Click Create new secret key and copy it (separate from ChatGPT Plus).",
  },
  anthropic: {
    name: "Anthropic Claude",
    short: "Anthropic Claude",
    defaultModel: "claude-haiku-5-5",
    linkLabel: "Open Anthropic Console",
    url: "https://console.anthropic.com/settings/keys",
    step2: "Click Create Key and copy the key starting with sk-ant-.",
  },
  custom: {
    name: "Other provider (OpenRouter, Groq, local)",
    short: "Custom API",
    defaultModel: "llama-3.3-70b",
    linkLabel: "OpenRouter keys",
    url: "https://openrouter.ai/keys",
    step2: "Enter your provider’s API base URL, model name, and key below.",
  },
};

function shortWhisperName(name: string): string {
  return name.replace(/^Whisper\s+/i, "").trim();
}

function browserLabel(id: string): string {
  return BROWSER_TILES.find((b) => b.id === id)?.label || id;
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

function readCookiesFile(auth?: URLAuth): string {
  if (!auth) return "";
  return auth.cookiesFile || auth.cookiesPath || "";
}

function openExternalUrl(url: string) {
  bridge.fire("openSignIn", { browser: "other", url });
}

export function WalkthroughModal() {
  const open = useTalaStore((s) => s.walkthroughOpen);
  const setOpen = useTalaStore((s) => s.setWalkthroughOpen);
  const model = useTalaStore((s) => s.model);
  const modelCatalog = useTalaStore((s) => s.modelCatalog);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const defaultModelId = useTalaStore((s) => s.defaultModelId);
  const settings = useTalaStore((s) => s.settings);
  const tensorAcceleration = useTalaStore((s) => s.tensorAcceleration);
  const dependencies = useTalaStore((s) => s.dependencies);
  const meetingSummary = useTalaStore((s) => s.meetingSummary);
  const meetingProviders = useTalaStore((s) => s.meetingProviders);
  const cleanupModel = useTalaStore((s) => s.cleanupModel);
  const setError = useTalaStore((s) => s.setError);
  const pushToast = useTalaStore((s) => s.pushToast);

  // Live readiness checks
  const checkingModels = isModelChecking(model, modelInventory);
  const readyWhisperModels = useMemo(
    () => getReadyWhisperModels(modelCatalog, modelInventory),
    [modelCatalog, modelInventory],
  );
  const whisperReady = readyWhisperModels.length > 0 || isModelReady(model);
  const aiReady = Boolean(meetingSummary.ready);
  const missingTools = useMemo(() => {
    if (!dependencies.tools) return [];
    return TOOL_SPECS.map((t) => t.name).filter(
      (name) => !dependencies.tools?.[name]?.available,
    );
  }, [dependencies.tools]);
  const mediaReady = missingTools.length === 0;
  const urlAuthConfigured = Boolean(
    settings.urlAuth?.browser || readCookiesFile(settings.urlAuth),
  );

  // Snapshot which steps were missing when the modal opened (waiting for initial model scan).
  const [sessionIncluded, setSessionIncluded] = useState({
    whisper: false,
    ai: false,
    media: false,
    urlAuth: false,
  });
  const lockedSessionRef = useRef(false);
  const [activeStepId, setActiveStepId] = useState<StepId>("tour-capture");

  // Transcription step state
  const [selectedModelId, setSelectedModelId] = useState(
    settings.defaultModel || defaultModelId || "large-v3-turbo-q5",
  );

  // AI Notes step state
  const [aiCategory, setAiCategory] = useState<AiCategory>("plan");
  const [chatGPTBusy, setChatGPTBusy] = useState(false);
  const [antigravityBusy, setAntigravityBusy] = useState<"" | "signIn" | "refresh">("");
  const [apiProvider, setApiProvider] = useState<ApiProviderKey>("gemini");
  const [apiModel, setApiModel] = useState("");
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showModelOverride, setShowModelOverride] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);

  // Media tools step state
  const [checkingDeps, setCheckingDeps] = useState(false);

  // Private links step state
  const [urlBrowser, setUrlBrowser] = useState(settings.urlAuth?.browser || "");
  const [urlProfile, setUrlProfile] = useState(settings.urlAuth?.profile || "");
  const [showProfileField, setShowProfileField] = useState(false);
  const [urlCookiesFile, setUrlCookiesFile] = useState(
    readCookiesFile(settings.urlAuth),
  );
  const [savingUrlAuth, setSavingUrlAuth] = useState(false);

  // Initialize state each time walkthrough opens
  useEffect(() => {
    if (!open) {
      lockedSessionRef.current = false;
      return;
    }
    setActiveStepId("tour-capture");
    setSelectedModelId(
      settings.defaultModel || defaultModelId || modelCatalog[0]?.id || "large-v3-turbo-q5",
    );
    setAiCategory("plan");
    setApiKey("");
    setApiModel("");
    setApiBaseUrl("");
    setShowModelOverride(false);
    const savedBrowser = settings.urlAuth?.browser || "";
    setUrlBrowser(
      savedBrowser === "dia" ? "other" : savedBrowser,
    );
    setUrlProfile(settings.urlAuth?.profile || "");
    setShowProfileField(Boolean(settings.urlAuth?.profile));
    setUrlCookiesFile(readCookiesFile(settings.urlAuth));
  }, [open]);

  // Capture missing items once model discovery settles
  useEffect(() => {
    if (!open || lockedSessionRef.current) return;
    setSessionIncluded({
      whisper: !whisperReady,
      ai: !aiReady,
      media: !mediaReady,
      urlAuth: !urlAuthConfigured,
    });
    if (!checkingModels) {
      lockedSessionRef.current = true;
    }
  }, [
    open,
    checkingModels,
    whisperReady,
    aiReady,
    mediaReady,
    urlAuthConfigured,
  ]);

  // Listen for native file pickers (existing GGML model & cookies.txt) while open
  useEffect(() => {
    if (!open) return;
    return bridge.subscribe((evt) => {
      if (evt.type === "modelFile" && Array.isArray(evt.data) && evt.data[0]) {
        const picked = String(evt.data[0]);
        void bridge
          .rpc("modelFileSettings", {
            modelPath: picked,
            modelDir: settings.modelDir || "",
          })
          .then(() => {
            useTalaStore.setState((s) => ({
              settings: { ...s.settings, modelPath: picked },
            }));
            pushToast("Model file verified");
          })
          .catch((err) => setError(err));
      } else if (
        evt.type === "cookiesFile" &&
        Array.isArray(evt.data) &&
        evt.data[0]
      ) {
        setUrlBrowser("other");
        setUrlCookiesFile(String(evt.data[0]));
      }
    });
  }, [open, settings.modelDir, pushToast, setError]);

  const setupSteps = useMemo<{ id: SetupStepId; label: string }[]>(() => {
    const list: { id: SetupStepId; label: string }[] = [];
    if (sessionIncluded.whisper) list.push({ id: "whisper", label: "Transcription" });
    if (sessionIncluded.ai) list.push({ id: "ai", label: "AI Notes" });
    if (sessionIncluded.media) list.push({ id: "media", label: "Media Tools" });
    if (sessionIncluded.urlAuth) list.push({ id: "urlAuth", label: "Private Links" });
    return list;
  }, [sessionIncluded]);

  const steps = useMemo<StepItem[]>(
    () => [...TOUR_STEPS, ...setupSteps],
    [setupSteps],
  );

  const resolvedStepId: StepId = steps.some((s) => s.id === activeStepId)
    ? activeStepId
    : "tour-capture";
  const inTour = isTourStep(resolvedStepId);
  const tourIdx = inTour
    ? TOUR_STEPS.findIndex((t) => t.id === resolvedStepId)
    : -1;
  const curIdx = steps.findIndex((s) => s.id === resolvedStepId);
  const isLast = curIdx === steps.length - 1;
  const pendingCount = setupSteps.length;

  const isStepDone = (id: StepId): boolean => {
    if (id === "whisper") return whisperReady;
    if (id === "ai") return aiReady;
    if (id === "media") return mediaReady;
    if (id === "urlAuth") return urlAuthConfigured;
    return false;
  };

  const finish = (outcome: "completed" | "skipped") => {
    preferences.set("walkthrough", outcome);
    setOpen(false);
  };

  const goBack = () => {
    if (curIdx > 0) setActiveStepId(steps[curIdx - 1].id);
  };

  const goNext = (outcome: "completed" | "skipped" = "completed") => {
    if (isLast) {
      finish(outcome);
    } else {
      setActiveStepId(steps[curIdx + 1].id);
    }
  };

  // Model download helpers
  const transfer = modelInventory.download ?? null;
  const modelBusy = Boolean(modelInventory.busy);
  const selectedWhisper =
    modelCatalog.find((m) => m.id === selectedModelId) || modelCatalog[0] || null;
  const whisperDownloading = Boolean(
    transfer?.id &&
      modelCatalog.some((m) => m.id === transfer.id),
  );
  const activeWhisperDownloadSpec = whisperDownloading
    ? modelCatalog.find((m) => m.id === transfer?.id) || selectedWhisper
    : null;
  const whisperDlProgress =
    activeWhisperDownloadSpec && activeWhisperDownloadSpec.bytes > 0
      ? Math.min(1, (transfer?.bytes ?? 0) / activeWhisperDownloadSpec.bytes)
      : 0;

  const statuses = getModelStatuses(modelInventory);
  const cleanupInstalled = Boolean(
    cleanupModel && isModelReady(statuses[cleanupModel.id]),
  );
  const cleanupDownloading = Boolean(
    cleanupModel && transfer?.id && transfer.id === cleanupModel.id,
  );
  const cleanupDlProgress =
    cleanupDownloading && cleanupModel && cleanupModel.bytes > 0
      ? Math.min(1, (transfer?.bytes ?? 0) / cleanupModel.bytes)
      : 0;

  const handleDownloadWhisper = async () => {
    if (!selectedWhisper || modelBusy) return;
    try {
      await bridge.rpc("downloadModel", selectedWhisper.id);
      pushToast("Transcription model ready");
    } catch (err) {
      setError(err);
    }
  };

  const handleDownloadCleanup = async () => {
    if (!cleanupModel || modelBusy) return;
    try {
      await bridge.rpc("downloadModel", cleanupModel.id);
      if (meetingProviders.provider) {
        const res = await bridge.rpc<MeetingProvidersState>("meetingProvider", {
          provider: "",
          model: "",
          key: "",
          account: "",
          reasoning: "",
          baseUrl: "",
          label: "",
        });
        if (res) useTalaStore.setState({ meetingProviders: res });
      }
      pushToast("Offline assistant ready");
    } catch (err) {
      setError(err);
    }
  };

  const handleConnectChatGPT = async () => {
    if (chatGPTBusy || savingProvider) return;
    setChatGPTBusy(true);
    try {
      const result = await bridge.rpc<MeetingProvidersState>("chatGPTAccount", {
        operation: "signIn",
        account: "",
      });
      if (result) {
        useTalaStore.setState({ meetingProviders: result });
        const accId = result.selected || result.chatGPTAccounts?.[0]?.id || "";
        const acc = result.chatGPTAccounts?.find((a) => a.id === accId);
        const defaultModel = acc?.models?.[0]?.id || "";
        if (acc?.authorized && defaultModel) {
          const saved = await bridge.rpc<MeetingProvidersState>(
            "meetingProvider",
            {
              provider: "chatgpt",
              model: defaultModel,
              key: "",
              account: acc.id,
              reasoning: "",
              baseUrl: "",
              label: "",
            },
          );
          if (saved) useTalaStore.setState({ meetingProviders: saved });
          pushToast("ChatGPT connected");
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/context cancel+ed/i.test(msg)) {
        pushToast("ChatGPT sign-in canceled");
      } else {
        setError(err);
      }
    } finally {
      setChatGPTBusy(false);
    }
  };

  const handleConnectAntigravity = async (operation: "signIn" | "refresh") => {
    if (antigravityBusy || savingProvider) return;
    setAntigravityBusy(operation);
    try {
      const result = await bridge.rpc<MeetingProvidersState>(
        "antigravityAccount",
        { operation },
      );
      if (result) {
        useTalaStore.setState({ meetingProviders: result });
        const agy = result.antigravity;
        const defaultModel = agy?.models?.[0]?.id || "";
        if (operation === "signIn" && agy?.installed && agy?.signedIn && defaultModel) {
          const saved = await bridge.rpc<MeetingProvidersState>(
            "meetingProvider",
            {
              provider: "antigravity",
              model: defaultModel,
              key: "",
              account: "",
              reasoning: "",
              baseUrl: "",
              label: "",
            },
          );
          if (saved) useTalaStore.setState({ meetingProviders: saved });
          pushToast("Google Antigravity connected");
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/context cancel+ed/i.test(msg)) {
        pushToast("Google sign-in canceled");
      } else {
        setError(err);
      }
    } finally {
      setAntigravityBusy("");
    }
  };

  const handleSaveApiProvider = async () => {
    if (savingProvider) return;
    const guide = API_PROVIDER_GUIDE[apiProvider];
    const isCustom = apiProvider === "custom";
    const chosenModel = apiModel.trim() || (isCustom ? "" : guide.defaultModel);
    setSavingProvider(true);
    try {
      const result = await bridge.rpc<MeetingProvidersState>("meetingProvider", {
        provider: apiProvider,
        model: chosenModel,
        key: apiKey.trim(),
        account: "",
        reasoning: "",
        baseUrl: isCustom ? apiBaseUrl.trim() : "",
        label: "",
      });
      if (result) {
        useTalaStore.setState({ meetingProviders: result });
      }
      setApiKey("");
      pushToast("AI Notes assistant saved");
    } catch (err) {
      setError(err);
    } finally {
      setSavingProvider(false);
    }
  };

  const handleRecheckDeps = async () => {
    setCheckingDeps(true);
    try {
      const report = await bridge.rpc<DependenciesReport>("dependencies");
      if (report) {
        useTalaStore.setState({ dependencies: report });
        const stillMissing = TOOL_SPECS.some(
          (t) => !report.tools?.[t.name]?.available,
        );
        if (!stillMissing) {
          pushToast("All media tools detected");
        }
      }
    } catch (err) {
      setError(err);
    } finally {
      setCheckingDeps(false);
    }
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await bridge.rpc("copyText", {
        text: cmd,
        toast: "Install command copied",
      });
    } catch {
      try {
        await navigator.clipboard?.writeText(cmd);
        pushToast("Install command copied");
      } catch (err) {
        setError(err);
      }
    }
  };

  const handleFinishUrlAuth = async () => {
    if (savingUrlAuth) return;
    if (!urlBrowser) {
      goNext("completed");
      return;
    }
    const isCookieFile = urlBrowser === "other";
    if (isCookieFile && !urlCookiesFile.trim()) {
      goNext("skipped");
      return;
    }
    setSavingUrlAuth(true);
    const payload: { browser: string; profile: string; cookiesFile?: string } = {
      browser: urlBrowser,
      profile:
        isCookieFile || urlBrowser === "safari" ? "" : urlProfile.trim(),
      ...(isCookieFile ? { cookiesFile: urlCookiesFile.trim() } : {}),
    };
    try {
      await bridge.rpc("urlAuth", payload);
      useTalaStore.setState((s) => ({
        settings: { ...s.settings, urlAuth: payload as URLAuth },
      }));
      pushToast(
        isCookieFile
          ? "Saved cookies.txt for private links"
          : `Using ${browserLabel(urlBrowser)} for private links`,
      );
      goNext("completed");
    } catch (err) {
      setError(err);
    } finally {
      setSavingUrlAuth(false);
    }
  };

  // Derived AI state
  const aiSourceCat: AiCategory | "" = !aiReady
    ? ""
    : !meetingSummary.provider
      ? "local"
      : meetingSummary.provider === "chatgpt" ||
          meetingSummary.provider === "antigravity"
        ? "plan"
        : "api";
  const activeAiLabel =
    meetingSummary.providerName ||
    (cleanupModel && !meetingSummary.provider ? cleanupModel.name : "Configured");
  const chatGPTConnected =
    aiReady && meetingSummary.provider === "chatgpt";
  const antigravity = meetingProviders.antigravity;
  const antigravityConnected =
    aiReady && meetingSummary.provider === "antigravity";

  const aiCategoryOptions: { value: AiCategory; label: string }[] = cleanupModel
    ? [
        { value: "plan", label: "Sign in (Easiest)" },
        { value: "local", label: "Offline on Mac" },
        { value: "api", label: "API key" },
      ]
    : [
        { value: "plan", label: "Sign in (Easiest)" },
        { value: "api", label: "API key" },
      ];

  const activeApiInfo = meetingProviders.providers?.find(
    (p) => p.id === apiProvider,
  );
  const apiGuide = API_PROVIDER_GUIDE[apiProvider];
  const isCustomApi = apiProvider === "custom";
  const apiSaveDisabled =
    savingProvider ||
    (isCustomApi
      ? !apiBaseUrl.trim() ||
        !apiModel.trim() ||
        (!activeApiInfo?.hasKey &&
          !apiKey.trim() &&
          !isLocalhostUrl(apiBaseUrl))
      : !activeApiInfo?.hasKey && !apiKey.trim());

  const installCommand =
    dependencies.url?.installCommand ||
    dependencies.file?.installCommand ||
    `brew install ${Array.from(
      new Set(missingTools.map((t) => (t === "ffprobe" ? "ffmpeg" : t))),
    ).join(" ")}`;

  const readyWhisperLabel =
    readyWhisperModels[0]?.name ||
    selectedWhisper?.name ||
    "Whisper model";

  const urlFinishLabel = !urlBrowser
    ? isLast
      ? "Finish — public links only"
      : "Continue — public links only"
    : urlBrowser === "other"
      ? urlCookiesFile.trim()
        ? isLast
          ? "Save & finish"
          : "Save & continue"
        : "Skip for now"
      : isLast
        ? `Use ${browserLabel(urlBrowser)} & finish`
        : `Use ${browserLabel(urlBrowser)} & continue`;

  const urlFinishPrimary =
    !urlBrowser || urlBrowser !== "other" || Boolean(urlCookiesFile.trim());

  return (
    <ModalSheet
      open={open}
      onClose={() => finish("skipped")}
      maxWidthClass="max-w-[560px]"
      ariaLabel="Welcome to Tala"
    >
      <div className="flex max-h-[min(568px,88vh)] flex-col">
        {/* Header — compact tour dots during Quick tour, adaptive stepper during Setup */}
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-[var(--line)] bg-[var(--surface-soft)] px-4.5 py-2.5">
          {inTour ? (
            <>
              <nav
                aria-label="Quick tour"
                className="flex items-center gap-1.5"
              >
                <span className="mr-1 text-[11.5px] font-semibold text-[var(--ink-secondary)]">
                  Quick tour
                </span>
                {TOUR_STEPS.map((t, idx) => {
                  const active = idx === tourIdx;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveStepId(t.id)}
                      aria-label={`Tour page ${idx + 1}: ${t.label}`}
                      aria-current={active ? "step" : undefined}
                      className={`h-[6px] rounded-full transition-all duration-150 cursor-pointer ${
                        active
                          ? "w-[22px] bg-[var(--accent)]"
                          : "w-[6px] bg-[var(--line-strong)] hover:bg-[var(--ink-muted)]"
                      }`}
                    />
                  );
                })}
              </nav>
              <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                {pendingCount > 0
                  ? `Next: Setup (${pendingCount})`
                  : `${tourIdx + 1} of ${TOUR_STEPS.length}`}
              </span>
            </>
          ) : (
            <nav
              aria-label="Setup steps"
              className="flex min-w-0 items-center gap-1 overflow-x-auto"
            >
              {setupSteps.map((s, idx) => {
                const active = s.id === resolvedStepId;
                const done = isStepDone(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveStepId(s.id)}
                    aria-current={active ? "step" : undefined}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-[7px] border px-2 py-1 text-[11.5px] transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--line)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink)]"
                        : done
                          ? "border-transparent font-medium text-[var(--accent)] hover:bg-[var(--surface-hover)]"
                          : "border-transparent font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span
                      className={`inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                        active
                          ? "bg-[var(--primary)] text-[var(--primary-ink)]"
                          : done
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--line)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {done ? (
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </nav>
          )}
        </div>

        {/* Scrollable step content */}
        <div className="flex-1 overflow-y-auto px-5 py-4.5">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={resolvedStepId}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.14, ease: easeMac }}
              className="flex flex-col gap-3.5"
            >
              {/* TOUR PAGE 1: CAPTURE */}
              {resolvedStepId === "tour-capture" && (
                <>
                  <div className="flex flex-col gap-2.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface-soft)] p-3.5 select-none">
                    <div
                      aria-hidden="true"
                      className="flex flex-col gap-2.5 rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 py-3 shadow-[var(--shadow-md)]"
                    >
                      {/* CaptureBar row */}
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-flex h-7 items-center gap-1.5 rounded-[7px] bg-[var(--primary)] px-2.5 text-[11.5px] font-semibold text-[var(--primary-ink)] whitespace-nowrap"
                          style={{
                            boxShadow:
                              "0 0 0 2px var(--accent), 0 0 0 4.5px var(--accent-ring)",
                          }}
                        >
                          <SquarePen className="h-3 w-3" strokeWidth={2.1} />
                          <span>New note</span>
                        </span>
                        <span className="inline-flex h-7 items-center gap-1.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[11.5px] font-medium text-[var(--ink)] whitespace-nowrap">
                          <Mic className="h-3 w-3" strokeWidth={2} />
                          <span>Record</span>
                        </span>
                        <span className="h-4 w-px shrink-0 bg-[var(--line)]" />
                        <span className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-[7px] bg-[var(--surface-soft)] px-2 text-[11px] text-[var(--ink-muted)]">
                          <Link2 className="h-3 w-3 shrink-0" strokeWidth={2} />
                          <span className="truncate">Paste media link…</span>
                        </span>
                        <span className="inline-flex h-7 items-center gap-1.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[11.5px] font-medium text-[var(--ink)] whitespace-nowrap">
                          <Upload className="h-3 w-3" strokeWidth={2} />
                          <span>Files</span>
                        </span>
                      </div>

                      {/* AudioModelPopover trigger */}
                      <div className="flex items-center justify-between border-b border-[var(--line)] pb-1.5 text-[11px] text-[var(--ink-secondary)]">
                        <span className="-ml-1.5 inline-flex items-center gap-1 rounded-[5px] bg-[var(--surface-soft)] px-1.5 py-0.5 text-[var(--ink)]">
                          <span>Mic + system</span>
                          <span className="text-[var(--ink-muted)]">·</span>
                          <span>Large v3 Turbo Q5</span>
                          <ChevronDown className="h-2.5 w-2.5" strokeWidth={2.2} />
                        </span>
                      </div>

                      {/* ComingUpStrip */}
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                            Coming up
                          </span>
                          <span className="h-px flex-1 bg-[var(--line)]" />
                        </div>
                        <div className="flex items-center gap-2.5 px-0.5 py-0.5 text-[11.5px]">
                          <span className="w-[60px] shrink-0 whitespace-nowrap tabular-nums text-[var(--ink-secondary)]">
                            11:15 AM
                          </span>
                          <span className="min-w-0 flex-1 truncate font-semibold text-[var(--ink)]">
                            Weekly Engineering Sync
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--ink-secondary)]">
                            <Users className="h-3 w-3" strokeWidth={2} />
                            <span>3</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          New note
                        </strong>
                        <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-soft)] px-1 text-[10px] font-semibold text-[var(--ink)]">
                          ⌘N
                        </kbd>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Audio &amp; model
                        </strong>
                        selector
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Coming up
                        </strong>
                        calendar
                      </span>
                    </div>
                  </div>

                  <div className="px-3 text-center">
                    <h2 className="text-[18px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                      Start from Home
                    </h2>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                      Open a live meeting note, switch mic or system audio, or
                      jump in from your calendar.
                    </p>
                  </div>
                </>
              )}

              {/* TOUR PAGE 2: IMPORT */}
              {resolvedStepId === "tour-import" && (
                <>
                  <div className="flex flex-col gap-2.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface-soft)] p-3.5 select-none">
                    <div
                      aria-hidden="true"
                      className="flex flex-col gap-2.5 rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 py-3 shadow-[var(--shadow-md)]"
                    >
                      {/* SmartImportCard */}
                      <div className="flex flex-col gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--surface-soft)] px-2.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <Link2
                            className="h-3 w-3 shrink-0 text-[var(--ink-muted)]"
                            strokeWidth={2}
                          />
                          <span className="flex h-[25px] min-w-0 flex-1 items-center truncate rounded-[6px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[10.5px] text-[var(--ink)]">
                            https://www.youtube.com/watch?v=example
                          </span>
                          <span className="inline-flex h-[25px] shrink-0 items-center rounded-[6px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[10.5px] font-medium text-[var(--ink)]">
                            Fetch
                          </span>
                          <X
                            className="h-3 w-3 shrink-0 text-[var(--ink-muted)]"
                            strokeWidth={2.2}
                          />
                        </div>
                        <div className="h-px bg-[var(--line)]" />
                        <div className="flex flex-col gap-0.5">
                          <div className="flex h-[25px] items-center rounded-[6px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[11px] font-normal text-[var(--ink)]">
                            Introduction to qualitative research
                          </div>
                          <div className="pl-0.5 text-[10px] text-[var(--ink-secondary)]">
                            48:58 · YouTube
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--ink-secondary)]">
                            <span>Trim</span>
                            <span className="inline-flex h-[23px] items-center rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-1.5 tabular-nums text-[var(--ink)]">
                              03:20
                            </span>
                            <span>–</span>
                            <span className="inline-flex h-[23px] items-center rounded-[5px] border border-[var(--accent)] bg-[var(--bg)] px-1.5 tabular-nums text-[var(--ink)]">
                              12:45
                            </span>
                            <span className="ml-1 inline-flex items-center gap-1">
                              <span className="inline-block h-[11px] w-[11px] rounded-[3px] border border-[var(--line-strong)] bg-[var(--bg)]" />
                              <span>Keep media</span>
                            </span>
                          </div>
                          <span
                            className="inline-flex h-[25px] items-center rounded-[7px] bg-[var(--primary)] px-2.5 text-[10.5px] font-semibold text-[var(--primary-ink)] whitespace-nowrap"
                            style={{
                              boxShadow:
                                "0 0 0 2px var(--accent), 0 0 0 4.5px var(--accent-ring)",
                            }}
                          >
                            Add to queue
                          </span>
                        </div>
                      </div>

                      {/* Drop hint + QueuePill */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--ink-secondary)]">
                          <Upload
                            className="h-3 w-3 text-[var(--accent)]"
                            strokeWidth={2}
                          />
                          <span>Or drop audio/video files anywhere</span>
                        </span>
                        <div className="min-w-[158px] overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-elevated)] shadow-[var(--shadow-md)]">
                          <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px]">
                            <List
                              className="h-3 w-3 text-[var(--accent)]"
                              strokeWidth={2.1}
                            />
                            <strong className="font-semibold text-[var(--ink)]">
                              Queue
                            </strong>
                            <span className="inline-grid h-[17px] min-w-[17px] place-items-center rounded-full bg-[var(--accent-soft)] px-1 text-[10px] font-bold text-[var(--accent)]">
                              2
                            </span>
                            <span className="ml-auto font-semibold tabular-nums text-[var(--accent)]">
                              42%
                            </span>
                            <ChevronUp
                              className="h-3 w-3 text-[var(--ink-muted)]"
                              strokeWidth={2}
                            />
                          </div>
                          <div className="h-[2.5px] bg-[var(--accent-soft)]">
                            <span className="block h-full w-[42%] bg-[var(--accent)]" />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Paste link
                        </strong>
                        &amp; trim
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Drop files
                        </strong>
                        anywhere
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Queue
                        </strong>
                        pill
                      </span>
                    </div>
                  </div>

                  <div className="px-3 text-center">
                    <h2 className="text-[18px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                      Drop files or paste links
                    </h2>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                      Queue recordings, videos, or web links and trim the exact
                      time range you want transcribed.
                    </p>
                  </div>
                </>
              )}

              {/* TOUR PAGE 3: SESSION WORKSPACE */}
              {resolvedStepId === "tour-session" && (
                <>
                  <div className="flex flex-col gap-2.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface-soft)] p-3.5 select-none">
                    <div
                      aria-hidden="true"
                      className="overflow-hidden rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg)] shadow-[var(--shadow-md)]"
                    >
                      {/* Workspace top bar */}
                      <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                          <ArrowLeft className="h-3 w-3" strokeWidth={2} />
                          <span>Back</span>
                        </span>
                        <div className="inline-flex items-center gap-1.5">
                          <div className="inline-flex gap-0.5 rounded-full border border-[var(--line)] p-0.5 text-[10px]">
                            <span className="px-1.5 py-0.5 text-[var(--ink-secondary)]">
                              Notes
                            </span>
                            <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">
                              Split
                            </span>
                            <span className="px-1.5 py-0.5 text-[var(--ink-secondary)]">
                              Transcript
                            </span>
                          </div>
                          <MoreHorizontal
                            className="h-3.5 w-3.5 text-[var(--ink-secondary)]"
                            strokeWidth={2}
                          />
                        </div>
                      </div>

                      {/* Flat paper 2-column split */}
                      <div className="grid grid-cols-[1.12fr_0.88fr]">
                        <div className="flex flex-col gap-1.5 border-r border-[var(--line)] px-3 py-2.5">
                          <div className="text-[13px] font-bold tracking-[-0.02em] text-[var(--ink)]">
                            Org fair planning
                          </div>
                          <div className="flex items-center gap-1.5 text-[9.5px] text-[var(--ink-secondary)]">
                            <span>Meeting · 25:43</span>
                            <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">
                              Campus
                            </span>
                          </div>
                          <div className="inline-flex items-center gap-1.5 text-[10px]">
                            <span className="text-[var(--ink-secondary)]">
                              My notes
                            </span>
                            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)]">
                              Enhanced
                            </span>
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="inline-flex items-center gap-1 text-[9.5px] text-[var(--ink-muted)]">
                              <span>Sources · 2</span>
                              <ChevronUp className="h-2.5 w-2.5" strokeWidth={2} />
                            </span>
                            <span className="inline-flex items-center gap-1 self-start rounded-[5px] border border-[var(--line)] bg-[var(--surface-soft)] px-1.5 py-0.5 text-[9.5px] text-[var(--ink-secondary)]">
                              <span className="font-semibold tabular-nums text-[var(--accent)]">
                                [00:42]
                              </span>
                              <span>Room 304, Friday 3–5 PM</span>
                            </span>
                          </div>
                          <div className="text-[10.5px] leading-snug text-[var(--ink)]">
                            <div className="font-semibold">Venue</div>
                            <div className="text-[var(--ink-secondary)]">
                              • Room 304 reserved for Friday, 3–5 PM.
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col gap-1.5 px-2.5 py-2">
                          <div className="flex items-center justify-between border-b border-[var(--line)] pb-1 text-[9.5px] text-[var(--ink-secondary)]">
                            <span>Transcript · 5</span>
                            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
                              <Search className="h-2.5 w-2.5" strokeWidth={2} />
                              <AlignLeft className="h-2.5 w-2.5" strokeWidth={2} />
                              <span className="text-[10px] font-semibold">T</span>
                            </span>
                          </div>
                          <div className="text-[10px] leading-snug">
                            <div className="text-[9px] tabular-nums text-[var(--ink-muted)]">
                              00:22
                            </div>
                            <div className="text-[var(--ink)]">
                              Did we get the room for Friday?
                            </div>
                          </div>
                          <div className="-mx-1.5 rounded-[6px] bg-[var(--accent-soft)] px-1.5 py-1 text-[10px] leading-snug">
                            <div className="text-[9px] font-semibold tabular-nums text-[var(--accent)]">
                              00:42
                            </div>
                            <div className="text-[var(--ink)]">
                              Yes, Room 304 is ours from 3 to 5 PM.
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Centered FloatingDock */}
                      <div className="flex justify-center bg-[var(--bg)] pb-2.5 pt-1.5">
                        <div
                          className="inline-flex items-center gap-1 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-elevated)] px-1.5 py-1 shadow-[var(--shadow-md)]"
                          style={{
                            boxShadow:
                              "0 0 0 2px var(--accent), 0 0 0 4.5px var(--accent-ring)",
                          }}
                        >
                          <span className="inline-flex h-[26px] items-center gap-1 rounded-[6px] px-2 text-[11px] font-medium text-[var(--ink-secondary)]">
                            <Mic className="h-3 w-3" strokeWidth={2} />
                            <span>Record</span>
                          </span>
                          <span className="h-3.5 w-px bg-[var(--line)]" />
                          <span className="inline-flex h-[26px] items-center overflow-hidden rounded-[6px] bg-[var(--primary)] text-[11px] font-semibold text-[var(--primary-ink)]">
                            <span className="inline-flex items-center gap-1 px-2">
                              <Sparkles className="h-3 w-3" strokeWidth={2} />
                              <span>Enhance</span>
                            </span>
                            <span className="h-3.5 w-px bg-white/25" />
                            <span className="inline-flex items-center px-1.5">
                              <ChevronDown className="h-3 w-3" strokeWidth={2.2} />
                            </span>
                          </span>
                          <span className="h-3.5 w-px bg-[var(--line)]" />
                          <span className="inline-flex h-[26px] items-center gap-1 rounded-[6px] px-2 text-[11px] font-medium text-[var(--ink-secondary)]">
                            <MessageSquare className="h-3 w-3" strokeWidth={2} />
                            <span>Ask</span>
                          </span>
                          <span className="inline-flex h-[26px] items-center rounded-[6px] px-1.5 text-[var(--ink-secondary)]">
                            <Share className="h-3 w-3" strokeWidth={2} />
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Enhance
                        </strong>
                        templates
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Ask
                        </strong>
                        <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-soft)] px-1 text-[10px] font-semibold text-[var(--ink)]">
                          ⌘J
                        </kbd>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Copy &amp; Export
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="px-3 text-center">
                    <h2 className="text-[18px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                      Enhance, ask, and export
                    </h2>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                      Switch between Notes, Split, and Transcript, click cited
                      sources, and use the bottom dock.
                    </p>
                  </div>
                </>
              )}

              {/* TOUR PAGE 4: SHORTCUTS & COMMAND PALETTE */}
              {resolvedStepId === "tour-shortcuts" && (
                <>
                  <div className="flex flex-col gap-2.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface-soft)] p-3.5 select-none">
                    <div
                      aria-hidden="true"
                      className="overflow-hidden rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg)] shadow-[var(--shadow-md)]"
                    >
                      {/* Clean flat Titlebar */}
                      <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg)] px-3 py-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-[#ff5f57]" />
                          <span className="h-2 w-2 rounded-full bg-[#febc2e]" />
                          <span className="h-2 w-2 rounded-full bg-[#28c840]" />
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-[var(--accent)]">
                          <svg
                            viewBox="0 0 32 32"
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          >
                            <path
                              d="M4 11v10M10 6v20M16 2v28M22 6v20M28 11v10"
                              stroke="currentColor"
                              strokeWidth="3"
                              strokeLinecap="round"
                              fill="none"
                            />
                          </svg>
                          <span className="text-[12px] font-[680] text-[var(--ink)]">
                            Tala
                          </span>
                        </span>
                        <div className="inline-flex items-center gap-2 text-[var(--ink-secondary)]">
                          <Search className="h-3 w-3" strokeWidth={2} />
                          <Settings className="h-3 w-3" strokeWidth={2} />
                          <Pin className="h-3 w-3 rotate-45" strokeWidth={2} />
                        </div>
                      </div>

                      {/* Dimmed app area with separate floating CommandPalette modal */}
                      <div className="bg-black/15 px-7 pb-3.5 pt-3">
                        <div className="overflow-hidden rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-elevated)] shadow-[var(--shadow-lg)]">
                          <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-1.5 text-[11px] text-[var(--ink-muted)]">
                            <span className="inline-flex items-center gap-1.5">
                              <Search className="h-3 w-3" strokeWidth={2} />
                              <span>Search Tala…</span>
                            </span>
                            <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-soft)] px-1 text-[10px] font-semibold text-[var(--ink)]">
                              Esc
                            </kbd>
                          </div>
                          <div className="flex flex-col gap-0.5 px-2 py-1.5 text-[11px]">
                            <div className="px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--ink-secondary)]">
                              Actions
                            </div>
                            <div className="flex items-center justify-between rounded-[6px] bg-[var(--accent-soft)] px-2 py-1 font-semibold text-[var(--accent)]">
                              <span className="inline-flex items-center gap-1.5">
                                <FilePlus2 className="h-3 w-3" strokeWidth={2} />
                                <span>New meeting note</span>
                              </span>
                              <span className="text-[10px]">⌘N</span>
                            </div>
                            <div className="flex items-center justify-between rounded-[6px] px-2 py-1 text-[var(--ink)]">
                              <span className="inline-flex items-center gap-1.5">
                                <Settings
                                  className="h-3 w-3 text-[var(--ink-secondary)]"
                                  strokeWidth={2}
                                />
                                <span>Open Settings</span>
                              </span>
                              <span className="text-[10px] text-[var(--ink-secondary)]">
                                ⌘,
                              </span>
                            </div>
                            <div className="flex items-center justify-between rounded-[6px] px-2 py-1 text-[var(--ink)]">
                              <span className="inline-flex items-center gap-1.5">
                                <Pin
                                  className="h-3 w-3 rotate-45 text-[var(--ink-secondary)]"
                                  strokeWidth={2}
                                />
                                <span>Toggle always on top</span>
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Command palette
                        </strong>
                        <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-soft)] px-1 text-[10px] font-semibold text-[var(--ink)]">
                          ⌘K
                        </kbd>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Settings
                        </strong>
                        <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-soft)] px-1 text-[10px] font-semibold text-[var(--ink)]">
                          ⌘,
                        </kbd>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                        <strong className="font-semibold text-[var(--ink)]">
                          Pin
                        </strong>
                        above calls
                      </span>
                    </div>
                  </div>

                  <div className="px-3 text-center">
                    <h2 className="text-[18px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                      Everything at your fingertips
                    </h2>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                      Jump to any note, switch themes with ⌘K, or pin Tala above
                      your video calls.
                    </p>
                  </div>
                </>
              )}

              {/* STEP: TRANSCRIPTION MODEL */}
              {resolvedStepId === "whisper" && (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[17px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                          Transcription model
                        </h2>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            whisperReady
                              ? "bg-[var(--accent-soft)] text-[var(--success)]"
                              : "bg-[var(--surface-soft)] text-[var(--warning)]"
                          }`}
                        >
                          {whisperReady ? "Ready" : "Required"}
                        </span>
                      </div>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                        Downloads once to your Mac so live recording and imports
                        work completely offline. Spoken languages are detected
                        automatically.
                      </p>
                    </div>
                    {tensorAcceleration && (
                      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11.5px] font-semibold text-[var(--success)]">
                        <Zap className="h-3 w-3" />
                        {tensorAcceleration}
                      </span>
                    )}
                  </div>

                  <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
                    {modelCatalog.map((m) => {
                      const selected = m.id === selectedWhisper?.id;
                      const installed = isModelReady(statuses[m.id]);
                      const recommended = m.id === defaultModelId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={whisperDownloading}
                          onClick={() => setSelectedModelId(m.id)}
                          className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                            selected
                              ? "bg-[var(--surface-elevated)]"
                              : "hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px] ${
                              selected
                                ? "border-[var(--accent)] bg-[var(--accent)]"
                                : "border-[var(--line-strong)]"
                            }`}
                          >
                            {selected && (
                              <span className="h-1.5 w-1.5 rounded-full bg-white" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[12.5px] font-semibold text-[var(--ink)]">
                                {m.name}
                              </span>
                              <span className="text-[11.5px] tabular-nums text-[var(--ink-muted)]">
                                {formatBytes(m.bytes)}
                              </span>
                              {recommended && (
                                <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                  Recommended
                                </span>
                              )}
                              {installed && (
                                <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--success)]">
                                  Installed
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                              {m.description || m.use}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {whisperDownloading && activeWhisperDownloadSpec ? (
                    <div className="flex flex-col gap-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-semibold text-[var(--ink)]">
                          {(transfer?.bytes ?? 0) >=
                          activeWhisperDownloadSpec.bytes
                            ? "Verifying download…"
                            : `Downloading ${activeWhisperDownloadSpec.name}…`}
                        </span>
                        <span className="tabular-nums text-[var(--ink-secondary)]">
                          {formatBytes(transfer?.bytes ?? 0)} /{" "}
                          {formatBytes(activeWhisperDownloadSpec.bytes)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--line)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
                          style={{
                            width: `${Math.max(4, Math.round(whisperDlProgress * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : whisperReady ? (
                    <div className="flex items-center gap-2 rounded-[9px] border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] font-medium text-[var(--ink)]">
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-[var(--success)]"
                        strokeWidth={2.5}
                      />
                      <span>{readyWhisperLabel} is ready on this Mac</span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => bridge.fire("pickModel")}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Already have a model file?</span>
                      </button>
                      {selectedWhisper && (
                        <button
                          type="button"
                          disabled={modelBusy}
                          onClick={() => void handleDownloadWhisper()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[7px] bg-[var(--primary)] px-3.5 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>
                            Download {shortWhisperName(selectedWhisper.name)} (
                            {formatBytes(selectedWhisper.bytes)})
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* STEP: AI NOTES ASSISTANT */}
              {resolvedStepId === "ai" && (
                <>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[17px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                        AI Notes assistant
                      </h2>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          aiReady
                            ? "bg-[var(--accent-soft)] text-[var(--success)]"
                            : "border border-[var(--line)] bg-[var(--surface-soft)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        {aiReady ? "Ready" : "Optional"}
                      </span>
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                      Turn rough meeting notes into clean, cited recaps and ask
                      questions about transcripts.
                    </p>
                  </div>

                  <div>
                    <SegmentedControl<AiCategory>
                      layoutId="walkthrough-ai-category"
                      size="xs"
                      ariaLabel="AI Notes setup method"
                      value={aiCategory}
                      onChange={setAiCategory}
                      options={aiCategoryOptions}
                    />
                  </div>

                  {aiCategory === "plan" &&
                    (chatGPTBusy || antigravityBusy === "signIn" ? (
                      <div className="flex items-center justify-between gap-3 rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 py-2.5 text-[12px]">
                        <div>
                          <div className="font-semibold text-[var(--ink)]">
                            Waiting for your browser…
                          </div>
                          <div className="text-[11.5px] text-[var(--ink-secondary)]">
                            Finish signing in to{" "}
                            {chatGPTBusy ? "ChatGPT" : "Google"} in the tab that
                            opened — Tala will connect automatically.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            bridge.fire(
                              chatGPTBusy
                                ? "cancelChatGPTConnection"
                                : "cancelAntigravityConnection",
                            )
                          }
                          className="shrink-0 rounded-[7px] border border-[var(--line-strong)] bg-[var(--surface-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {/* ChatGPT card */}
                        <div
                          className={`flex flex-col justify-between gap-2.5 rounded-[9px] border p-3 ${
                            chatGPTConnected
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                              : "border-[var(--line)] bg-[var(--bg)]"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[12.5px] font-semibold text-[var(--ink)]">
                                ChatGPT
                              </span>
                              <span className="rounded-full border border-[var(--line)] bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                                Plus / Pro / Business
                              </span>
                            </div>
                            <p className="mt-1 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                              Opens your browser to sign in once, then returns
                              to Tala automatically. No API keys needed.
                            </p>
                          </div>
                          {chatGPTConnected ? (
                            <div className="inline-flex h-8 items-center justify-center gap-1.5 text-[12px] font-semibold text-[var(--success)]">
                              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                              <span>Connected</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={savingProvider}
                              onClick={() => void handleConnectChatGPT()}
                              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[7px] bg-[var(--primary)] px-3 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
                            >
                              <span>Sign in in browser</span>
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        {/* Google Antigravity card */}
                        <div
                          className={`flex flex-col justify-between gap-2.5 rounded-[9px] border p-3 ${
                            antigravityConnected
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                              : "border-[var(--line)] bg-[var(--bg)]"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[12.5px] font-semibold text-[var(--ink)]">
                                Google Antigravity
                              </span>
                              <span className="rounded-full border border-[var(--line)] bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                                Google account
                              </span>
                            </div>
                            <p className="mt-1 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                              {antigravity?.installed === false
                                ? "Install Antigravity first, then click Check again to sign in with Google."
                                : "Sign in with your Google account in your browser and return to Tala automatically."}
                            </p>
                          </div>
                          {antigravityConnected ? (
                            <div className="inline-flex h-8 items-center justify-center gap-1.5 text-[12px] font-semibold text-[var(--success)]">
                              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                              <span>Connected</span>
                            </div>
                          ) : antigravity?.installed === false ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  bridge.fire("openAntigravityDocs")
                                }
                                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-[7px] border border-[var(--line-strong)] bg-[var(--surface-soft)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                              >
                                <span>Install</span>
                                <ExternalLink className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(antigravityBusy)}
                                onClick={() =>
                                  void handleConnectAntigravity("refresh")
                                }
                                className="inline-flex h-8 items-center justify-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${
                                    antigravityBusy === "refresh"
                                      ? "animate-spin"
                                      : ""
                                  }`}
                                />
                                <span>Check</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={savingProvider}
                              onClick={() =>
                                void handleConnectAntigravity("signIn")
                              }
                              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[7px] bg-[var(--primary)] px-3 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
                            >
                              <span>Sign in with Google</span>
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}

                  {aiCategory === "local" && cleanupModel && (
                    cleanupDownloading ? (
                      <div className="flex flex-col gap-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2.5">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="font-semibold text-[var(--ink)]">
                            {(transfer?.bytes ?? 0) >= cleanupModel.bytes
                              ? "Verifying offline assistant…"
                              : `Downloading ${cleanupModel.name}…`}
                          </span>
                          <span className="tabular-nums text-[var(--ink-secondary)]">
                            {formatBytes(transfer?.bytes ?? 0)} /{" "}
                            {formatBytes(cleanupModel.bytes)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--line)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
                            style={{
                              width: `${Math.max(4, Math.round(cleanupDlProgress * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-3">
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2">
                            <span className="text-[12.5px] font-semibold text-[var(--ink)]">
                              Built-in Offline Assistant ({cleanupModel.name})
                            </span>
                            <span className="text-[11.5px] tabular-nums text-[var(--ink-muted)]">
                              {formatBytes(cleanupModel.bytes)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                            No account, no subscription, and no internet
                            required. Everything stays on your Mac.
                          </p>
                        </div>
                        {cleanupInstalled && aiSourceCat === "local" ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--success)]">
                            <Check className="h-3 w-3" strokeWidth={2.5} />
                            Ready
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={modelBusy}
                            onClick={() => void handleDownloadCleanup()}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[7px] bg-[var(--primary)] px-3 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>
                              {cleanupInstalled ? "Use offline" : "Download"}
                            </span>
                          </button>
                        )}
                      </div>
                    )
                  )}

                  {aiCategory === "api" && (
                    <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
                      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <label
                          htmlFor="wt-api-provider"
                          className="text-[12.5px] font-medium text-[var(--ink)]"
                        >
                          Provider
                        </label>
                        <select
                          id="wt-api-provider"
                          value={apiProvider}
                          onChange={(e) => {
                            setApiProvider(e.target.value as ApiProviderKey);
                            setApiModel("");
                            setShowModelOverride(false);
                          }}
                          className="max-w-[270px] rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                        >
                          {(
                            Object.entries(API_PROVIDER_GUIDE) as [
                              ApiProviderKey,
                              (typeof API_PROVIDER_GUIDE)[ApiProviderKey],
                            ][]
                          ).map(([id, item]) => (
                            <option key={id} value={id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-2.5 px-3.5 py-3">
                        <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12px] text-[var(--ink-secondary)]">
                          <li className="flex items-start gap-2">
                            <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                              1
                            </span>
                            <span>
                              <button
                                type="button"
                                onClick={() => openExternalUrl(apiGuide.url)}
                                className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
                              >
                                {apiGuide.linkLabel}
                                <ExternalLink className="h-3 w-3" />
                              </button>{" "}
                              in your browser.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                              2
                            </span>
                            <span>{apiGuide.step2}</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                              3
                            </span>
                            <span>
                              Paste your key below
                              {isCustomApi
                                ? "."
                                : ` — Tala automatically uses ${apiGuide.defaultModel}.`}
                            </span>
                          </li>
                        </ol>

                        {isCustomApi && (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor="wt-api-base-url"
                                className="mb-1 block text-[11px] font-semibold text-[var(--ink-secondary)]"
                              >
                                Base URL
                              </label>
                              <input
                                id="wt-api-base-url"
                                value={apiBaseUrl}
                                onChange={(e) => setApiBaseUrl(e.target.value)}
                                placeholder="https://openrouter.ai/api/v1"
                                className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="wt-api-custom-model"
                                className="mb-1 block text-[11px] font-semibold text-[var(--ink-secondary)]"
                              >
                                Model
                              </label>
                              <input
                                id="wt-api-custom-model"
                                value={apiModel}
                                onChange={(e) => setApiModel(e.target.value)}
                                placeholder={apiGuide.defaultModel}
                                className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]"
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <input
                            type="password"
                            value={apiKey}
                            autoComplete="off"
                            spellCheck={false}
                            onChange={(e) => setApiKey(e.target.value)}
                            aria-label={`${apiGuide.short} API key`}
                            placeholder={
                              activeApiInfo?.hasKey
                                ? "Key saved in Keychain (paste to replace)"
                                : `Paste your ${apiGuide.short} API key…`
                            }
                            className="h-8 min-w-0 flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]"
                          />
                          <button
                            type="button"
                            disabled={apiSaveDisabled}
                            onClick={() => void handleSaveApiProvider()}
                            className="inline-flex h-8 shrink-0 items-center rounded-[7px] bg-[var(--primary)] px-3 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
                          >
                            {savingProvider ? "Saving…" : "Save key"}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Lock className="h-3 w-3" />
                            <span>Saved securely in your Mac’s Keychain.</span>
                          </span>
                          {!isCustomApi && (
                            <button
                              type="button"
                              onClick={() => setShowModelOverride((v) => !v)}
                              className="font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              {showModelOverride
                                ? "Hide model option"
                                : "Change model…"}
                            </button>
                          )}
                        </div>

                        {!isCustomApi && showModelOverride && (
                          <input
                            value={apiModel}
                            onChange={(e) => setApiModel(e.target.value)}
                            placeholder={`Default: ${apiGuide.defaultModel}`}
                            aria-label="Override model ID"
                            className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]"
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {aiReady &&
                    (aiSourceCat !== aiCategory || aiCategory === "api") && (
                      <div className="flex items-center gap-2 rounded-[9px] border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] font-medium text-[var(--ink)]">
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[var(--success)]"
                          strokeWidth={2.5}
                        />
                        <span>Active assistant: {activeAiLabel}</span>
                      </div>
                    )}
                </>
              )}

              {/* STEP: MEDIA TOOLS */}
              {resolvedStepId === "media" && (
                <>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[17px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                        Media tools
                      </h2>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          mediaReady
                            ? "bg-[var(--accent-soft)] text-[var(--success)]"
                            : "bg-[var(--surface-soft)] text-[var(--warning)]"
                        }`}
                      >
                        {mediaReady ? "All ready" : "Needed for imports"}
                      </span>
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                      Live recording already works without these, but importing
                      files or web links needs the missing tools below.
                    </p>
                  </div>

                  <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
                    {TOOL_SPECS.map((tool) => {
                      const check = dependencies.tools?.[tool.name];
                      const available = Boolean(check?.available);
                      return (
                        <div
                          key={tool.name}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {available ? (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-[var(--success)]"
                                  strokeWidth={2.5}
                                />
                              ) : (
                                <X className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
                              )}
                              <span className="font-mono text-[12.5px] font-semibold text-[var(--ink)]">
                                {tool.name}
                              </span>
                            </div>
                            <p className="ml-[22px] text-[11.5px] text-[var(--ink-secondary)]">
                              {tool.role}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 truncate max-w-[170px] font-mono text-[11px] ${
                              available
                                ? "text-[var(--ink-muted)]"
                                : "text-[var(--danger)]"
                            }`}
                          >
                            {check?.path ||
                              (available ? "Available" : "Not found")}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {mediaReady ? (
                    <div className="flex items-center gap-2 rounded-[9px] border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] font-medium text-[var(--ink)]">
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-[var(--success)]"
                        strokeWidth={2.5}
                      />
                      <span>File &amp; link imports are ready</span>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-3">
                      <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12px] text-[var(--ink-secondary)]">
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            1
                          </span>
                          <span>
                            Open the <strong className="text-[var(--ink)]">Terminal</strong> app (press{" "}
                            <strong className="text-[var(--ink)]">⌘ Space</strong>, type{" "}
                            <code className="rounded bg-[var(--bg)] px-1 font-mono text-[11.5px]">
                              Terminal
                            </code>
                            , press Return).
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            2
                          </span>
                          <span>
                            Paste this command and press Return (requires{" "}
                            <button
                              type="button"
                              onClick={() => openExternalUrl("https://brew.sh")}
                              className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
                            >
                              Homebrew
                              <ExternalLink className="h-3 w-3" />
                            </button>
                            ):
                          </span>
                        </li>
                      </ol>

                      <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5">
                        <code className="selectable min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[11.5px] text-[var(--ink)]">
                          {installCommand}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyCommand(installCommand)}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface-soft)] px-2 text-[11.5px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] text-[var(--ink-muted)]">
                          When it finishes, click Check again.
                        </span>
                        <button
                          type="button"
                          disabled={checkingDeps}
                          onClick={() => void handleRecheckDeps()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[7px] bg-[var(--primary)] px-3 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${checkingDeps ? "animate-spin" : ""}`}
                          />
                          <span>Check again</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* STEP: PRIVATE LINKS (URL SIGN-IN) */}
              {resolvedStepId === "urlAuth" && (
                <>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[17px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
                        Private &amp; sign-in links
                      </h2>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          urlAuthConfigured
                            ? "bg-[var(--accent-soft)] text-[var(--success)]"
                            : "border border-[var(--line)] bg-[var(--surface-soft)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        {urlAuthConfigured ? "Connected" : "Optional"}
                      </span>
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                      Pick the browser where you’re already signed in so Tala
                      can import private class recordings, unlisted links, or
                      Drive videos.
                    </p>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Choose browser for private links"
                    className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
                  >
                    {BROWSER_TILES.map((item) => {
                      const active = urlBrowser === item.id;
                      return (
                        <button
                          key={item.id || "public"}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setUrlBrowser(item.id);
                            setShowProfileField(false);
                          }}
                          className={`rounded-[8px] border px-2 py-2 text-[11.5px] transition-colors cursor-pointer ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                              : "border-[var(--line)] bg-[var(--bg)] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>

                  {!urlBrowser ? (
                    <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-3 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                      <strong className="font-semibold text-[var(--ink)]">
                        No setup needed for public links.
                      </strong>{" "}
                      YouTube and open web links work automatically. Pick your
                      browser above only if you import private or login-only
                      recordings.
                    </div>
                  ) : urlBrowser === "safari" ? (
                    <div className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-3">
                      <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12px] text-[var(--ink-secondary)]">
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            1
                          </span>
                          <span>
                            Open <strong className="text-[var(--ink)]">Safari</strong> and sign in to the
                            sites you import from (e.g., class portal, Drive,
                            YouTube).
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            2
                          </span>
                          <span>
                            macOS protects Safari logins: click{" "}
                            <button
                              type="button"
                              onClick={() =>
                                bridge.fire(
                                  "openSystemSettings",
                                  "fullDiskAccess",
                                )
                              }
                              className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
                            >
                              Open System Settings
                              <ExternalLink className="h-3 w-3" />
                            </button>{" "}
                            → <strong className="text-[var(--ink)]">Privacy &amp; Security → Full Disk Access</strong>{" "}
                            and toggle <strong className="text-[var(--ink)]">Tala</strong> on.
                          </span>
                        </li>
                      </ol>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                        <Lock className="h-3 w-3" />
                        <span>Logins never leave your Mac.</span>
                      </span>
                    </div>
                  ) : urlBrowser === "other" ? (
                    <div className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-3">
                      <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12px] text-[var(--ink-secondary)]">
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            1
                          </span>
                          <span>
                            In your browser, sign in to the site and export a{" "}
                            <code className="rounded bg-[var(--bg)] px-1 font-mono text-[11.5px]">
                              cookies.txt
                            </code>{" "}
                            file (
                            <button
                              type="button"
                              onClick={() =>
                                openExternalUrl(
                                  "https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp",
                                )
                              }
                              className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
                            >
                              See guide
                              <ExternalLink className="h-3 w-3" />
                            </button>
                            ).
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            2
                          </span>
                          <span>
                            Choose that file below — Tala reads it only when you
                            import a link.
                          </span>
                        </li>
                      </ol>

                      <div className="flex items-center gap-2">
                        <input
                          value={urlCookiesFile}
                          onChange={(e) => setUrlCookiesFile(e.target.value)}
                          placeholder="Choose exported cookies.txt…"
                          aria-label="cookies.txt file path"
                          className="h-8 min-w-0 flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]"
                        />
                        <button
                          type="button"
                          onClick={() => bridge.fire("pickCookies")}
                          className="inline-flex h-8 shrink-0 items-center rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          Choose…
                        </button>
                      </div>

                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                        <Lock className="h-3 w-3" />
                        <span>File stays locally on this Mac.</span>
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-3">
                      <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12px] text-[var(--ink-secondary)]">
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            1
                          </span>
                          <span>
                            Make sure you’re signed in to your video sites
                            inside{" "}
                            <strong className="text-[var(--ink)]">
                              {browserLabel(urlBrowser)}
                            </strong>
                            .
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[10.5px] font-bold text-[var(--ink)]">
                            2
                          </span>
                          <span>
                            When you import a private link, macOS may ask once
                            for Keychain permission — click{" "}
                            <strong className="text-[var(--ink)]">
                              Always Allow
                            </strong>
                            .
                          </span>
                        </li>
                      </ol>

                      {showProfileField && (
                        <div>
                          <label
                            htmlFor="wt-browser-profile"
                            className="mb-1 block text-[11px] font-semibold text-[var(--ink-secondary)]"
                          >
                            {browserLabel(urlBrowser)} profile name (optional)
                          </label>
                          <input
                            id="wt-browser-profile"
                            value={urlProfile}
                            onChange={(e) => setUrlProfile(e.target.value)}
                            placeholder="Leave blank for default, or e.g. Profile 1"
                            className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]"
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <Lock className="h-3 w-3" />
                          <span>Logins stay on this Mac.</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowProfileField((v) => !v)}
                          className="font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          {showProfileField
                            ? "Hide profile option"
                            : `Using multiple ${browserLabel(urlBrowser)} profiles?`}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Footer — at most 1 left action and 1 right action */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--surface-elevated)] px-5 py-3">
          {resolvedStepId === "tour-capture" ? (
            <button
              type="button"
              onClick={() => finish("skipped")}
              className="h-8 rounded-[8px] px-3 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
            >
              Skip
            </button>
          ) : (
            <button
              type="button"
              onClick={goBack}
              className="inline-flex h-8 items-center gap-1 rounded-[8px] px-3 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.9} />
              <span>Back</span>
            </button>
          )}

          {inTour && (
            <button
              type="button"
              onClick={() => goNext("completed")}
              className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-[12.5px] font-medium text-[var(--primary-ink)] transition-colors hover:brightness-105 cursor-pointer"
            >
              <span>
                {resolvedStepId === "tour-shortcuts"
                  ? pendingCount > 0
                    ? "Set up Tala"
                    : "Get started"
                  : "Next"}
              </span>
              {(resolvedStepId !== "tour-shortcuts" || pendingCount > 0) && (
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />
              )}
            </button>
          )}

          {resolvedStepId === "whisper" &&
            (whisperReady ? (
              <button
                type="button"
                onClick={() => goNext("completed")}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-[12.5px] font-medium text-[var(--primary-ink)] transition-colors hover:brightness-105 cursor-pointer"
              >
                <span>{isLast ? "Finish" : "Next"}</span>
                {!isLast && (
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={whisperDownloading}
                onClick={() => goNext("skipped")}
                className="h-8 rounded-[8px] px-3 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] disabled:opacity-45 cursor-pointer"
              >
                Skip for now
              </button>
            ))}

          {resolvedStepId === "ai" &&
            (aiReady ? (
              <button
                type="button"
                onClick={() => goNext("completed")}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-[12.5px] font-medium text-[var(--primary-ink)] transition-colors hover:brightness-105 cursor-pointer"
              >
                <span>{isLast ? "Finish" : "Next"}</span>
                {!isLast && (
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  cleanupDownloading ||
                  chatGPTBusy ||
                  antigravityBusy === "signIn"
                }
                onClick={() => goNext("skipped")}
                className="h-8 rounded-[8px] px-3 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] disabled:opacity-45 cursor-pointer"
              >
                Skip for now
              </button>
            ))}

          {resolvedStepId === "media" &&
            (mediaReady ? (
              <button
                type="button"
                onClick={() => goNext("completed")}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-[12.5px] font-medium text-[var(--primary-ink)] transition-colors hover:brightness-105 cursor-pointer"
              >
                <span>{isLast ? "Finish" : "Next"}</span>
                {!isLast && (
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => goNext("skipped")}
                className="h-8 rounded-[8px] px-3 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
              >
                Skip for now
              </button>
            ))}

          {resolvedStepId === "urlAuth" && (
            <button
              type="button"
              disabled={savingUrlAuth}
              onClick={() => void handleFinishUrlAuth()}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[8px] px-4 text-[12.5px] font-medium transition-colors disabled:opacity-45 cursor-pointer ${
                urlFinishPrimary
                  ? "bg-[var(--primary)] text-[var(--primary-ink)] hover:brightness-105"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
              }`}
            >
              <span>{savingUrlAuth ? "Saving…" : urlFinishLabel}</span>
            </button>
          )}
        </div>
      </div>
    </ModalSheet>
  );
}
