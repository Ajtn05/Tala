import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronRight, Download, FolderSearch, Trash2, Zap } from "lucide-react";
import { bridge } from "@/bridge/client";
import type { ModelStatus } from "@/bridge/types";
import { easeMac } from "@/design/motion";
import { RingProgress, SegmentedControl, Switch } from "@/design/primitives";
import { formatBytes } from "@/lib/format";
import { getModelStatuses, isModelReady } from "@/lib/models";
import { useTalaStore } from "@/store/useTalaStore";

const LANGUAGE_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "taglish", label: "Taglish" },
  { value: "en", label: "English" },
  { value: "tl", label: "Filipino" },
];

export function ModelsTab() {
  const modelCatalog = useTalaStore((s) => s.modelCatalog);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const defaultModelId = useTalaStore((s) => s.defaultModelId);
  const settings = useTalaStore((s) => s.settings);
  const cleanupModel = useTalaStore((s) => s.cleanupModel);
  const tensorAcceleration = useTalaStore((s) => s.tensorAcceleration);
  const liveActive = useTalaStore((s) => s.live.active);
  const setError = useTalaStore((s) => s.setError);
  const pushToast = useTalaStore((s) => s.pushToast);

  const [ggmlOpen, setGgmlOpen] = useState(false);
  const [modelPath, setModelPath] = useState(settings.modelPath || "");
  const [modelDir, setModelDir] = useState(settings.modelDir || "");
  const [savingPref, setSavingPref] = useState(false);
  const [savingFiles, setSavingFiles] = useState(false);

  const [language, setLanguage] = useState(settings.language || "auto");
  const [prompt, setPrompt] = useState(settings.prompt || "");
  const [skipQuietImports, setSkipQuietImports] = useState(
    Boolean(settings.skipQuietImports),
  );
  const [savingRecognition, setSavingRecognition] = useState(false);

  const [liveReviewEnabled, setLiveReviewEnabled] = useState(
    Boolean(settings.liveReview),
  );
  const [liveReviewModel, setLiveReviewModel] = useState(
    settings.liveReviewModel || "",
  );
  const [savingReview, setSavingReview] = useState(false);

  useEffect(() => {
    setModelPath(settings.modelPath || "");
    setModelDir(settings.modelDir || "");
  }, [settings.modelPath, settings.modelDir]);

  useEffect(() => {
    setLanguage(settings.language || "auto");
    setPrompt(settings.prompt || "");
    setSkipQuietImports(Boolean(settings.skipQuietImports));
  }, [settings.language, settings.prompt, settings.skipQuietImports]);

  useEffect(() => {
    setLiveReviewEnabled(Boolean(settings.liveReview));
    setLiveReviewModel(settings.liveReviewModel || "");
  }, [settings.liveReview, settings.liveReviewModel]);

  useEffect(() => {
    return bridge.subscribe((evt) => {
      if (evt.type === "modelFile" && Array.isArray(evt.data) && evt.data[0]) {
        const picked = String(evt.data[0]);
        setModelPath(picked);
        void bridge
          .rpc("modelFileSettings", { modelPath: picked, modelDir: modelDir.trim() })
          .then(() => {
            useTalaStore.setState((s) => ({
              settings: { ...s.settings, modelPath: picked },
            }));
            pushToast("Model file updated");
          })
          .catch((err) => setError(err));
      }
    });
  }, [modelDir, pushToast, setError]);

  const statuses = getModelStatuses(modelInventory);
  const getStatus = (id: string): ModelStatus =>
    statuses[id] ?? { path: "", state: "missing", detail: "" };

  const preferredId = settings.defaultModel || defaultModelId;
  const busy = Boolean(modelInventory.busy);
  const transfer = modelInventory.download ?? null;

  const handleModelPref = async (id: string, ask: boolean) => {
    setSavingPref(true);
    try {
      await bridge.rpc("modelPreference", { id, ask });
      useTalaStore.setState((s) => ({
        settings: {
          ...s.settings,
          askModel: ask,
          ...(id ? { defaultModel: id } : {}),
        },
      }));
    } catch (err) {
      setError(err);
    } finally {
      setSavingPref(false);
    }
  };

  const handleDownload = async (id: string) => {
    try {
      await bridge.rpc("downloadModel", id);
      pushToast("Model ready");
    } catch (err) {
      setError(err);
    }
  };

  const handleRemove = async (id: string, name: string) => {
    if (!window.confirm(`Remove ${name}? You can download it again later.`)) return;
    try {
      await bridge.rpc("removeModel", id);
      pushToast("Model removed");
    } catch (err) {
      setError(err);
    }
  };

  const handleSaveModelFiles = async () => {
    const trimmedPath = modelPath.trim();
    const trimmedDir = modelDir.trim();
    const pathsUnchanged =
      trimmedPath === (settings.modelPath || "") &&
      trimmedDir === (settings.modelDir || "");
    setSavingFiles(true);
    try {
      await bridge.rpc("modelFileSettings", {
        modelPath: trimmedPath,
        modelDir: trimmedDir,
      });
      useTalaStore.setState((s) => ({
        settings: {
          ...s.settings,
          modelPath: trimmedPath,
          modelDir: trimmedDir,
        },
      }));
      if (pathsUnchanged) {
        bridge.fire("verifyModel");
      }
      pushToast("Verifying model file…");
    } catch (err) {
      setError(err);
    } finally {
      setSavingFiles(false);
    }
  };

  const handleSaveRecognition = async () => {
    setSavingRecognition(true);
    try {
      await bridge.rpc("recognitionSettings", {
        language,
        prompt,
        skipQuietImports,
      });
      useTalaStore.setState((s) => ({
        settings: {
          ...s.settings,
          language,
          prompt,
          skipQuietImports,
        },
      }));
      pushToast("Recognition settings saved");
    } catch (err) {
      setError(err);
    } finally {
      setSavingRecognition(false);
    }
  };

  const reviewSpec =
    liveReviewModel === cleanupModel?.id
      ? cleanupModel
      : modelCatalog.find((m) => m.id === liveReviewModel);
  const reviewInstalled = !liveReviewModel || isModelReady(getStatus(liveReviewModel));

  const handleSaveReview = async () => {
    setSavingReview(true);
    try {
      await bridge.rpc("liveReview", {
        enabled: liveReviewEnabled,
        modelId: liveReviewModel,
      });
      useTalaStore.setState((s) => ({
        settings: {
          ...s.settings,
          liveReview: liveReviewEnabled,
          liveReviewModel,
        },
      }));
      pushToast("Live review saved");
    } catch (err) {
      setError(err);
    } finally {
      setSavingReview(false);
    }
  };

  const recognitionDirty =
    language !== (settings.language || "auto") ||
    prompt !== (settings.prompt || "") ||
    skipQuietImports !== Boolean(settings.skipQuietImports);

  const reviewDirty =
    liveReviewEnabled !== Boolean(settings.liveReview) ||
    liveReviewModel !== (settings.liveReviewModel || "");

  return (
    <div className="flex flex-col gap-5">
      {/* Whisper model catalog */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3 px-0.5">
          <span className="text-[12px] font-semibold text-[var(--ink-secondary)]">
            Whisper Models
          </span>
          {tensorAcceleration && (
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--success)]">
              <Zap className="h-3 w-3" />
              {tensorAcceleration}
            </span>
          )}
        </div>

        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
          {modelCatalog.map((m) => {
            const status = getStatus(m.id);
            const installed = isModelReady(status);
            const isDefault = m.id === preferredId;
            const activeDownload = Boolean(transfer?.id) && transfer?.id === m.id;
            const progress =
              activeDownload && m.bytes > 0 ? (transfer?.bytes ?? 0) / m.bytes : 0;
            const hasChecksumErr =
              status.state === "missing" && status.detail?.includes("SHA-256");

            return (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-[13px] font-semibold text-[var(--ink)]">
                      {m.name}
                    </span>
                    <span className="shrink-0 text-[11.5px] text-[var(--ink-muted)]">
                      {formatBytes(m.bytes)}
                    </span>
                  </div>
                  <div className="truncate text-[12px] text-[var(--ink-secondary)]">
                    {m.use}
                  </div>
                  {hasChecksumErr && (
                    <div className="mt-0.5 text-[11.5px] text-[var(--danger)]">
                      {status.detail}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {activeDownload ? (
                    <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--ink-secondary)]">
                      <RingProgress progress={progress} size={15} strokeWidth={2.2} />
                      <span>
                        {(transfer?.bytes ?? 0) >= m.bytes
                          ? "Verifying…"
                          : formatBytes(transfer?.bytes ?? 0)}
                      </span>
                    </div>
                  ) : installed ? (
                    <>
                      {isDefault ? (
                        <span
                          className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--accent)]"
                          title="Default model"
                          aria-label="Default model"
                        >
                          <Check className="h-4 w-4 stroke-[2.5]" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={savingPref || busy}
                          onClick={() =>
                            void handleModelPref(m.id, Boolean(settings.askModel))
                          }
                          className="rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                        >
                          Set default
                        </button>
                      )}
                      {status.managed && (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Remove ${m.name}`}
                          title={`Remove ${m.name}`}
                          onClick={() => void handleRemove(m.id, m.name)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDownload(m.id)}
                      className={`inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition-colors disabled:opacity-45 cursor-pointer ${
                        isDefault
                          ? "bg-[var(--primary)] text-[var(--primary-ink)] hover:brightness-105"
                          : "border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Ask model & Existing GGML file */}
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
        <div
          className="flex items-center justify-between gap-4 px-3.5 py-2.5"
          title="Show a quick picker instead of starting with the default"
        >
          <label
            htmlFor="settings-ask-model"
            className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
          >
            Ask before transcription
          </label>
          <Switch
            id="settings-ask-model"
            checked={Boolean(settings.askModel)}
            disabled={savingPref}
            ariaLabel="Ask model before each transcription"
            onChange={(checked) => void handleModelPref("", checked)}
          />
        </div>

        <div>
          <button
            type="button"
            onClick={() => setGgmlOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-hover)]/60 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <FolderSearch className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              Existing GGML file
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform duration-150 ${
                ggmlOpen ? "rotate-90" : ""
              }`}
            />
          </button>
          <AnimatePresence initial={false}>
            {ggmlOpen && (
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
                      htmlFor="settings-model-path"
                      className="text-[12px] font-medium text-[var(--ink-secondary)]"
                    >
                      Model path
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="settings-model-path"
                        value={modelPath}
                        onChange={(e) => setModelPath(e.target.value)}
                        placeholder="/path/to/ggml-model.bin"
                        className="min-w-0 flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                      />
                      <button
                        type="button"
                        onClick={() => bridge.fire("pickModel")}
                        className="shrink-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                      >
                        Choose…
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="settings-model-dir"
                      className="text-[12px] font-medium text-[var(--ink-secondary)]"
                    >
                      Additional directory
                    </label>
                    <input
                      id="settings-model-dir"
                      value={modelDir}
                      onChange={(e) => setModelDir(e.target.value)}
                      placeholder="Optional directory to search"
                      className="w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingFiles}
                      onClick={() => void handleSaveModelFiles()}
                      className="rounded-[7px] bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-45 cursor-pointer"
                    >
                      {savingFiles ? "Verifying…" : "Verify"}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Recognition */}
      <div className="flex flex-col gap-2">
        <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          Recognition
        </div>
        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-[13px] font-medium text-[var(--ink)]">
              Language
            </span>
            <SegmentedControl
              layoutId="settings-language"
              ariaLabel="Recognition language"
              value={language}
              onChange={setLanguage}
              options={LANGUAGE_OPTIONS}
            />
          </div>

          <div className="flex flex-col gap-1.5 px-3.5 py-2.5">
            <label
              htmlFor="settings-vocab-hints"
              className="text-[12.5px] font-medium text-[var(--ink)]"
            >
              Vocabulary hints
            </label>
            <textarea
              id="settings-vocab-hints"
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Tala, Ateneo de Manila, Kubernetes, barangay"
              className="w-full resize-none rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
            />
          </div>

          <div
            className="flex items-center justify-between gap-4 px-3.5 py-2.5"
            title="Faster imports while keeping timestamps aligned"
          >
            <label
              htmlFor="settings-skip-quiet"
              className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
            >
              Skip quiet pauses
            </label>
            <Switch
              id="settings-skip-quiet"
              checked={skipQuietImports}
              ariaLabel="Skip quiet pauses in imports"
              onChange={setSkipQuietImports}
            />
          </div>

          <div className="flex items-center justify-end px-3.5 py-2">
            <button
              type="button"
              disabled={savingRecognition || !recognitionDirty}
              onClick={() => void handleSaveRecognition()}
              className="rounded-[7px] bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-40 cursor-pointer"
            >
              {savingRecognition ? "Saving…" : "Save recognition"}
            </button>
          </div>
        </div>
      </div>

      {/* Live transcript review */}
      <div className="flex flex-col gap-2">
        <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          Live transcript review
        </div>
        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
          <div
            className="flex items-center justify-between gap-4 px-3.5 py-2.5"
            title="Review wording suggestions without interrupting capture"
          >
            <label
              htmlFor="settings-live-review"
              className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
            >
              Suggest corrections while recording
            </label>
            <Switch
              id="settings-live-review"
              checked={liveReviewEnabled}
              disabled={liveActive}
              ariaLabel="Suggest corrections while recording"
              onChange={setLiveReviewEnabled}
            />
          </div>

          <div className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <label
              htmlFor="settings-review-model"
              className="text-[13px] font-medium text-[var(--ink)]"
            >
              Review model
            </label>
            <select
              id="settings-review-model"
              value={liveReviewModel}
              disabled={liveActive}
              onChange={(e) => setLiveReviewModel(e.target.value)}
              className="w-full min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50 sm:max-w-[260px]"
            >
              <option value="">Reuse recording model</option>
              {modelCatalog.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · audio review
                </option>
              ))}
              {cleanupModel && (
                <option value={cleanupModel.id}>
                  {cleanupModel.name} · text cleanup
                </option>
              )}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 px-3.5 py-2">
            <span className="truncate text-[11.5px] text-[var(--ink-muted)]">
              {reviewSpec
                ? reviewInstalled
                  ? `Ready · ${formatBytes(reviewSpec.bytes)}`
                  : `Download required · ${formatBytes(reviewSpec.bytes)}`
                : "No extra download required"}
            </span>
            <div className="flex items-center gap-1.5">
              {reviewSpec && !reviewInstalled && (
                <button
                  type="button"
                  disabled={busy || liveActive}
                  onClick={() => void handleDownload(reviewSpec.id)}
                  className="rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer"
                >
                  Download
                </button>
              )}
              <button
                type="button"
                disabled={
                  savingReview ||
                  liveActive ||
                  !reviewDirty ||
                  (liveReviewEnabled && !reviewInstalled)
                }
                onClick={() => void handleSaveReview()}
                className="rounded-[7px] bg-[var(--primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)] transition-all hover:brightness-105 disabled:opacity-40 cursor-pointer"
              >
                {savingReview ? "Saving…" : "Save review"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
