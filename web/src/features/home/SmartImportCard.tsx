import { useMemo } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Film, KeyRound, Link2, Loader2, X } from "lucide-react";
import { useTalaStore } from "@/store/useTalaStore";
import { formatDuration } from "@/lib/format";
import { springSheet } from "@/design/motion";

function fileBaseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

export function SmartImportCard() {
  const showUrlInput = useTalaStore((s) => s.showUrlInput);
  const importFiles = useTalaStore((s) => s.importFiles);
  const urlDraft = useTalaStore((s) => s.urlDraft);
  const urlMeta = useTalaStore((s) => s.urlMeta);
  const urlTitle = useTalaStore((s) => s.urlTitle);
  const urlRange = useTalaStore((s) => s.urlRange);
  const urlFetching = useTalaStore((s) => s.urlFetching);
  const urlError = useTalaStore((s) => s.urlError);
  const urlSignInNeeded = useTalaStore((s) => s.urlSignInNeeded);
  const retainMedia = useTalaStore((s) => s.retainMedia);
  const importModelChoice = useTalaStore((s) => s.importModelChoice);
  const modelCatalog = useTalaStore((s) => s.modelCatalog);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const defaultModelId = useTalaStore((s) => s.defaultModelId);
  const settingsDefaultModel = useTalaStore((s) => s.settings.defaultModel);

  const setUrlDraft = useTalaStore((s) => s.setUrlDraft);
  const setShowUrlInput = useTalaStore((s) => s.setShowUrlInput);
  const fetchUrlMeta = useTalaStore((s) => s.fetchUrlMeta);
  const setUrlTitle = useTalaStore((s) => s.setUrlTitle);
  const setUrlRange = useTalaStore((s) => s.setUrlRange);
  const setRetainMedia = useTalaStore((s) => s.setRetainMedia);
  const setImportModelChoice = useTalaStore((s) => s.setImportModelChoice);
  const removeImportFile = useTalaStore((s) => s.removeImportFile);
  const updateImportFileRange = useTalaStore((s) => s.updateImportFileRange);
  const enqueueFiles = useTalaStore((s) => s.enqueueFiles);
  const enqueueUrl = useTalaStore((s) => s.enqueueUrl);
  const clearImportDrafts = useTalaStore((s) => s.clearImportDrafts);
  const openSettings = useTalaStore((s) => s.openSettings);

  const showUrlSection =
    showUrlInput || Boolean(urlMeta) || Boolean(urlError) || urlFetching;
  const visible = showUrlSection || importFiles.length > 0;

  const readyModels = useMemo(() => {
    const states = modelInventory.states || {};
    return modelCatalog.filter((spec) => states[spec.id]?.state === "ready");
  }, [modelCatalog, modelInventory.states]);

  const effectiveModelId =
    importModelChoice || settingsDefaultModel || defaultModelId || "";

  const dismissUrl = () => {
    setUrlDraft("");
    setShowUrlInput(false);
  };

  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          key="smart-import-card"
          initial={{ opacity: 0, height: 0, y: -4 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={{ opacity: 0, height: 0, y: -4 }}
          transition={springSheet}
          className="overflow-hidden"
        >
          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] p-3.5">
            {/* URL Import Section */}
            {showUrlSection && (
              <div className="flex flex-col gap-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void fetchUrlMeta();
                  }}
                  className="flex items-center gap-2"
                >
                  <Link2 className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                  <input
                    type="url"
                    value={urlDraft}
                    onChange={(e) => setUrlDraft(e.target.value)}
                    placeholder="Paste YouTube or media link…"
                    autoFocus={showUrlInput && !urlMeta}
                    className="h-8 flex-1 min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                  />
                  <button
                    type="submit"
                    disabled={!urlDraft.trim() || urlFetching}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45 disabled:pointer-events-none cursor-pointer"
                  >
                    {urlFetching ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Fetching</span>
                      </>
                    ) : (
                      <span>Fetch</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={dismissUrl}
                    aria-label="Close link import"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>

                {urlError && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--danger)]">
                    <span className="min-w-0 flex-1">{urlError}</span>
                    {urlSignInNeeded && (
                      <button
                        type="button"
                        onClick={() => openSettings("imports")}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer"
                      >
                        <KeyRound className="h-3 w-3" />
                        <span>Open URL sign-in helper</span>
                      </button>
                    )}
                  </div>
                )}

                {urlMeta && (
                  <div className="flex flex-col gap-2.5 border-t border-[var(--line)] pt-3">
                    <div className="flex flex-col gap-1">
                      <input
                        type="text"
                        value={urlTitle}
                        onChange={(e) => setUrlTitle(e.target.value)}
                        placeholder="Transcript title"
                        aria-label="Transcript title"
                        className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[13px] font-medium text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                      />
                      <div className="flex items-center gap-2 px-0.5 text-[11.5px] text-[var(--ink-secondary)]">
                        {urlMeta.duration > 0 && (
                          <span className="tabular-nums">{formatDuration(urlMeta.duration)}</span>
                        )}
                        {urlMeta.extractor && <span>· {urlMeta.extractor}</span>}
                        {urlMeta.format && !urlMeta.extractor && <span>· {urlMeta.format}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                          <span>Trim</span>
                          <input
                            type="text"
                            value={urlRange.start}
                            onChange={(e) => setUrlRange("start", e.target.value)}
                            placeholder="0:00"
                            aria-label="Start time"
                            className="h-7 w-[64px] rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[12px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                          />
                          <span className="text-[var(--ink-muted)]">–</span>
                          <input
                            type="text"
                            value={urlRange.end}
                            onChange={(e) => setUrlRange("end", e.target.value)}
                            placeholder="end"
                            aria-label="End time"
                            className="h-7 w-[64px] rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[12px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                          />
                        </div>

                        <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={retainMedia}
                            onChange={(e) => setRetainMedia(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>Keep media</span>
                        </label>

                        {readyModels.length > 1 && (
                          <select
                            aria-label="Whisper model for URL import"
                            value={
                              readyModels.some((m) => m.id === effectiveModelId)
                                ? effectiveModelId
                                : readyModels[0].id
                            }
                            onChange={(e) => setImportModelChoice(e.target.value)}
                            className="h-7 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[12px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                          >
                            {readyModels.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void enqueueUrl()}
                        className="inline-flex h-8 items-center rounded-[8px] bg-[var(--primary)] px-3.5 text-[12.5px] font-semibold text-[var(--primary-ink)] transition-all hover:brightness-105 active:scale-[0.98] cursor-pointer"
                      >
                        Add to queue
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Files Import Section */}
            {importFiles.length > 0 && (
              <div
                className={`flex flex-col gap-2.5 ${
                  showUrlSection ? "mt-3 border-t border-[var(--line)] pt-3" : ""
                }`}
              >
                <div className="flex flex-col">
                  {importFiles.map((file, idx) => (
                    <div
                      key={file.path}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] py-2 first:pt-0"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <Film className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium text-[var(--ink)]">
                            {fileBaseName(file.path)}
                          </div>
                          <div className="text-[11.5px] text-[var(--ink-secondary)] flex items-center gap-1.5">
                            {file.pending ? (
                              <span className="inline-flex items-center gap-1">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Inspecting…
                              </span>
                            ) : file.error ? (
                              <span className="text-[var(--danger)] truncate">{file.error}</span>
                            ) : (
                              <>
                                {file.meta?.duration ? (
                                  <span className="tabular-nums">
                                    {formatDuration(file.meta.duration)}
                                  </span>
                                ) : null}
                                {file.meta?.format ? (
                                  <span>
                                    {file.meta.duration ? "· " : ""}
                                    {file.meta.format}
                                  </span>
                                ) : null}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="text"
                          value={file.rangeDraft.start}
                          onChange={(e) =>
                            updateImportFileRange(idx, "start", e.target.value)
                          }
                          placeholder="0:00"
                          aria-label={`Start time for ${fileBaseName(file.path)}`}
                          className="h-7 w-[58px] rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-1.5 text-[11.5px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                        />
                        <span className="text-[11px] text-[var(--ink-muted)]">–</span>
                        <input
                          type="text"
                          value={file.rangeDraft.end}
                          onChange={(e) =>
                            updateImportFileRange(idx, "end", e.target.value)
                          }
                          placeholder="end"
                          aria-label={`End time for ${fileBaseName(file.path)}`}
                          className="h-7 w-[58px] rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-1.5 text-[11.5px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                        />
                        <button
                          type="button"
                          onClick={() => removeImportFile(idx)}
                          aria-label={`Remove ${fileBaseName(file.path)}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={retainMedia}
                        onChange={(e) => setRetainMedia(e.target.checked)}
                        className="accent-[var(--accent)]"
                      />
                      <span>Keep media</span>
                    </label>
                    {readyModels.length > 1 && (
                      <select
                        aria-label="Whisper model for file import"
                        value={
                          readyModels.some((m) => m.id === effectiveModelId)
                            ? effectiveModelId
                            : readyModels[0].id
                        }
                        onChange={(e) => setImportModelChoice(e.target.value)}
                        className="h-7 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[12px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                      >
                        {readyModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={clearImportDrafts}
                      className="text-[12px] text-[var(--ink-secondary)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void enqueueFiles()}
                    className="inline-flex h-8 items-center rounded-[8px] bg-[var(--primary)] px-3.5 text-[12.5px] font-semibold text-[var(--primary-ink)] transition-all hover:brightness-105 active:scale-[0.98] cursor-pointer"
                  >
                    Add to queue
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
