import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  ChevronUp,
  Film,
  Link2,
  List,
  Minus,
  RotateCcw,
  X,
} from "lucide-react";
import type { Job } from "@/bridge/types";
import { useTalaStore } from "@/store/useTalaStore";
import { formatBytes, formatClock } from "@/lib/format";
import { popoverUpVariants } from "@/design/motion";

function isTerminal(state: string): boolean {
  return state === "completed" || state === "failed" || state === "cancelled";
}

function jobProgress(job: Job): number {
  if (job.state === "completed") return 1;
  if (job.state === "downloading" && job.download?.total && job.download.total > 0) {
    return Math.max(0, Math.min(1, (job.download.downloaded || 0) / job.download.total));
  }
  return Math.max(0, Math.min(1, job.progress || 0));
}

function jobStateLabel(job: Job): string {
  switch (job.state) {
    case "waiting":
      return "Queued";
    case "downloading":
      return "Downloading";
    case "preparing":
      return "Preparing";
    case "transcribing":
      return "Transcribing";
    case "paused":
      return "Paused";
    case "completed":
      return "Done";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    default:
      return job.state;
  }
}

export function QueuePill() {
  const jobs = useTalaStore((s) => s.jobs);
  const queueExpanded = useTalaStore((s) => s.queueExpanded);
  const setQueueExpanded = useTalaStore((s) => s.setQueueExpanded);
  const cancelJob = useTalaStore((s) => s.cancelJob);
  const retryJob = useTalaStore((s) => s.retryJob);
  const clearQueue = useTalaStore((s) => s.clearQueue);
  const openSession = useTalaStore((s) => s.openSession);
  const openSettings = useTalaStore((s) => s.openSettings);

  if (jobs.length === 0) return null;

  const activeJobs = jobs.filter((j) => !isTerminal(j.state));
  const finishedJobs = jobs.filter((j) => isTerminal(j.state)).reverse();
  const orderedJobs = [...activeJobs, ...finishedJobs];
  const failedAny = activeJobs.length === 0 && finishedJobs.some((j) => j.state === "failed");
  const primaryActive = activeJobs[0] || null;

  const activeProgress = primaryActive ? jobProgress(primaryActive) : 0;
  const pct = Math.round(activeProgress * 100);
  const statusText = primaryActive
    ? primaryActive.state === "waiting" || primaryActive.state === "preparing"
      ? jobStateLabel(primaryActive)
      : `${pct}%`
    : failedAny
      ? "Failed"
      : "Done";

  return (
    <div className="fixed bottom-[18px] right-5 z-30 max-w-[calc(100vw-2rem)]">
      <AnimatePresence mode="wait" initial={false}>
        {queueExpanded ? (
          <motion.div
            key="queue-panel"
            variants={popoverUpVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{ transformOrigin: "bottom right" }}
            className="flex w-[350px] max-w-[calc(100vw-2rem)] max-h-[360px] flex-col tala-panel rounded-[13px] shadow-[var(--shadow-lg)] overflow-hidden"
          >
            <div className="flex h-[46px] shrink-0 items-center gap-2 border-b border-[var(--line)] pl-3.5 pr-3">
              <List className="h-[16px] w-[16px] shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <span className="text-[13px] font-[700] text-[var(--ink)]">Queue</span>
              <span className="inline-grid h-[20px] min-w-[20px] place-items-center rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] font-[700] tabular-nums text-[var(--accent)]">
                {jobs.length}
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                {finishedJobs.length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear finished"
                    onClick={() => {
                      if (
                        activeJobs.length > 0 &&
                        !window.confirm("Cancel active imports and clear the queue?")
                      ) {
                        return;
                      }
                      void clearQueue();
                    }}
                    className="rounded-[6px] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQueueExpanded(false)}
                  aria-label="Minimize queue"
                  title="Minimize queue"
                  aria-expanded="true"
                  className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-[6px] text-[var(--ink-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                >
                  <Minus className="h-[15px] w-[15px]" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto divide-y divide-[var(--line)]">
              {orderedJobs.map((job) => {
                const progress = jobProgress(job);
                const percent = Math.round(progress * 100);
                const active = !isTerminal(job.state);
                const canOpen = job.state === "completed" && Boolean(job.sessionId);
                const dl = job.download;

                return (
                  <article
                    key={job.id}
                    className="flex items-start gap-2.5 px-3.5 py-2.5"
                  >
                    <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center text-[var(--ink-muted)]">
                      {job.kind === "url" ? (
                        <Link2 className="h-[15px] w-[15px]" />
                      ) : (
                        <Film className="h-[15px] w-[15px]" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <strong
                          title={job.customTitle || job.title || job.source}
                          className="truncate text-[12.5px] font-semibold text-[var(--ink)]"
                        >
                          {job.customTitle || job.title || job.source}
                        </strong>
                        {active && job.state !== "waiting" && (
                          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[var(--accent)]">
                            {percent}%
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] tabular-nums text-[var(--ink-secondary)]">
                        <span
                          className={
                            job.state === "failed"
                              ? "text-[var(--danger)]"
                              : job.state === "completed"
                                ? "text-[var(--success)]"
                                : ""
                          }
                        >
                          {jobStateLabel(job)}
                        </span>
                        {dl && dl.downloaded ? (
                          <span>
                            · {formatBytes(dl.downloaded)}
                            {dl.total ? ` / ${formatBytes(dl.total)}` : ""}
                          </span>
                        ) : null}
                        {dl && dl.speed ? (
                          <span>· {formatBytes(dl.speed)}/s</span>
                        ) : null}
                        {dl && dl.eta && dl.eta > 0 ? (
                          <span>· ETA {formatClock(dl.eta)}</span>
                        ) : null}
                      </div>

                      {active && (
                        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--accent-soft)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
                            style={{
                              width: `${job.state === "waiting" ? 0 : Math.max(4, percent)}%`,
                            }}
                          />
                        </div>
                      )}

                      {job.error && job.state === "failed" && (
                        <p className="mt-1.5 mb-0 text-[11.5px] leading-snug text-[var(--danger)] line-clamp-2">
                          {job.error}
                        </p>
                      )}

                      {(canOpen || job.urlSignInRequired) && (
                        <div className="mt-1.5 flex items-center gap-3">
                          {canOpen && job.sessionId && (
                            <button
                              type="button"
                              onClick={() => {
                                setQueueExpanded(false);
                                void openSession(job.sessionId!);
                              }}
                              className="text-[11.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              Open transcript
                            </button>
                          )}
                          {job.urlSignInRequired && (
                            <button
                              type="button"
                              onClick={() => {
                                setQueueExpanded(false);
                                openSettings("imports");
                              }}
                              className="text-[11.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              URL sign-in settings
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center">
                      {active ? (
                        <button
                          type="button"
                          onClick={() => void cancelJob(job.id)}
                          aria-label={`Cancel ${job.customTitle || job.title}`}
                          title="Cancel"
                          className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-[6px] text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                        >
                          <X className="h-[15px] w-[15px]" />
                        </button>
                      ) : job.state !== "completed" ? (
                        <button
                          type="button"
                          onClick={() => void retryJob(job.id)}
                          aria-label={`Retry ${job.customTitle || job.title}`}
                          title="Retry"
                          className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-[6px] text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                        >
                          <RotateCcw className="h-[14px] w-[14px]" />
                        </button>
                      ) : (
                        <span
                          aria-label="Completed"
                          className="inline-flex h-[26px] w-[26px] items-center justify-center text-[var(--success)]"
                        >
                          <Check className="h-[15px] w-[15px]" />
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="queue-pill"
            variants={popoverUpVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{ transformOrigin: "bottom right" }}
            className="min-w-[188px] overflow-hidden rounded-[13px] border border-[var(--line)] bg-[var(--surface-elevated)] shadow-[var(--shadow-md)]"
          >
            <button
              type="button"
              onClick={() => setQueueExpanded(true)}
              aria-expanded={false}
              aria-label="Toggle transcription queue"
              className="flex h-[44px] w-full items-center gap-2 px-3.5 text-[13px] transition-colors hover:bg-[var(--surface-hover)]/65 cursor-pointer select-none"
            >
              <List className="h-[16px] w-[16px] shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <span className="font-[700] text-[var(--ink)]">Queue</span>
              <span className="inline-grid h-[20px] min-w-[20px] place-items-center rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] font-[700] tabular-nums text-[var(--accent)]">
                {jobs.length}
              </span>
              <span
                className={`ml-auto text-[12px] font-semibold tabular-nums ${
                  primaryActive
                    ? "text-[var(--accent)]"
                    : failedAny
                      ? "text-[var(--danger)]"
                      : "text-[var(--success)]"
                }`}
              >
                {statusText}
              </span>
              <ChevronUp className="h-[15px] w-[15px] shrink-0 text-[var(--ink-muted)]" />
            </button>
            {primaryActive && (
              <div className="h-[3px] w-full bg-[var(--accent-soft)]">
                <div
                  className="h-full bg-[var(--accent)] transition-[width] duration-200"
                  style={{
                    width: `${primaryActive.state === "waiting" ? 0 : Math.max(4, pct)}%`,
                  }}
                />
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
