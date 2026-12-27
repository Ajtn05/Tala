import { Link2, Loader2, Mic, SquarePen, Upload } from "lucide-react";
import { bridge } from "@/bridge/client";
import { useTalaStore } from "@/store/useTalaStore";
import { AudioModelPopover } from "./AudioModelPopover";

export function CaptureBar() {
  const liveActive = useTalaStore((s) => s.live.active);
  const modelState = useTalaStore((s) => s.model.state);
  const showUrlInput = useTalaStore((s) => s.showUrlInput);
  const urlDraft = useTalaStore((s) => s.urlDraft);
  const urlFetching = useTalaStore((s) => s.urlFetching);
  const createMeetingNote = useTalaStore((s) => s.createMeetingNote);
  const startRecording = useTalaStore((s) => s.startRecording);
  const setShowUrlInput = useTalaStore((s) => s.setShowUrlInput);
  const setUrlDraft = useTalaStore((s) => s.setUrlDraft);
  const fetchUrlMeta = useTalaStore((s) => s.fetchUrlMeta);
  const openSettings = useTalaStore((s) => s.openSettings);

  const modelReady = modelState === "ready";
  const recordDisabled = liveActive || !modelReady;
  const needsModelSetup =
    !liveActive &&
    modelState !== "ready" &&
    modelState !== "checking" &&
    modelState !== "loading";

  const statusColor = liveActive
    ? "var(--danger)"
    : modelState === "ready"
      ? "var(--success)"
      : modelState === "checking" || modelState === "loading"
        ? "var(--warning)"
        : "var(--danger)";

  const statusLabel = liveActive
    ? "Recording"
    : modelState === "ready"
      ? "Ready"
      : modelState === "checking" || modelState === "loading"
        ? "Checking"
        : "Model needed";

  return (
    <div className="pb-4 border-b border-[var(--line)]">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void createMeetingNote()}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-ink)] transition-all duration-120 hover:brightness-105 active:scale-[0.98] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
        >
          <SquarePen className="h-3.5 w-3.5" />
          <span>New note</span>
        </button>

        <button
          type="button"
          disabled={recordDisabled}
          onClick={() => void startRecording({ meeting: false })}
          title={
            liveActive
              ? "Recording already active"
              : !modelReady
                ? "Download or select a Whisper model first"
                : "Quick voice transcript"
          }
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-transparent px-3 text-[13px] font-medium text-[var(--ink)] transition-colors duration-120 hover:bg-[var(--surface-soft)] disabled:opacity-40 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
        >
          <Mic className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
          <span>Record</span>
        </button>

        <span className="h-5 w-px shrink-0 bg-[var(--line)] mx-0.5" aria-hidden="true" />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (urlDraft.trim()) {
              void fetchUrlMeta();
            } else {
              setShowUrlInput(!showUrlInput);
            }
          }}
          className="flex h-9 min-w-0 sm:flex-1 items-center gap-1.5 rounded-[8px] border border-transparent bg-[var(--surface-soft)] px-2 transition-colors focus-within:border-[var(--line-strong)] focus-within:bg-[var(--bg)]"
        >
          <button
            type="button"
            onClick={() => setShowUrlInput(!showUrlInput)}
            title="Import media link (or paste anywhere)"
            aria-label="Import media link"
            aria-pressed={showUrlInput}
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] transition-colors cursor-pointer ${
              showUrlInput
                ? "text-[var(--accent)]"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder="Paste media link…"
            aria-label="Paste media link"
            className="hidden sm:block h-full min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          {urlDraft.trim() && !showUrlInput && (
            <button
              type="submit"
              disabled={urlFetching}
              className="hidden sm:inline-flex h-6 shrink-0 items-center gap-1 rounded-[5px] bg-[var(--accent-soft)] px-2 text-[12px] font-semibold text-[var(--accent)] transition-colors hover:brightness-95 disabled:opacity-50 cursor-pointer"
            >
              {urlFetching ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <span>Fetch</span>
              )}
            </button>
          )}
        </form>

        <button
          type="button"
          onClick={() => bridge.fire("pickFiles")}
          title="Import audio or video"
          aria-label="Import audio or video"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-transparent px-2.5 sm:px-3 text-[13px] font-medium text-[var(--ink)] transition-colors duration-120 hover:bg-[var(--surface-soft)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
        >
          <Upload className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
          <span className="hidden sm:inline">Files</span>
        </button>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[12px] text-[var(--ink-secondary)]">
        <AudioModelPopover />

        {needsModelSetup ? (
          <button
            type="button"
            onClick={() => openSettings("models")}
            className="inline-flex h-7 -mr-2 items-center gap-1.5 rounded-[6px] px-2 shrink-0 text-[12px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
          >
            <span
              className="h-[6px] w-[6px] shrink-0 rounded-full bg-[var(--warning)]"
              aria-hidden="true"
            />
            <span>Model needed</span>
            <span className="text-[var(--ink-muted)]" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-[var(--accent)]">Set up</span>
          </button>
        ) : (
          <div className="inline-flex items-center gap-1.5 shrink-0 select-none">
            <span
              className="h-[6px] w-[6px] shrink-0 rounded-full"
              style={{ backgroundColor: statusColor }}
              aria-hidden="true"
            />
            <span>{statusLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
}
