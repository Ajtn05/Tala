import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { useTalaStore } from "@/store/useTalaStore";
import { formatClock } from "@/lib/format";
import { fadeSlideUp } from "@/design/motion";
import { ComingUpStrip } from "./ComingUpStrip";
import { CaptureBar } from "./CaptureBar";
import { SmartImportCard } from "./SmartImportCard";
import { SessionsFeed } from "./SessionsFeed";
import { QueuePill } from "./QueuePill";

function LiveRecordingStrip() {
  const live = useTalaStore((s) => s.live);
  const openSession = useTalaStore((s) => s.openSession);
  const togglePause = useTalaStore((s) => s.togglePause);
  const stopRecording = useTalaStore((s) => s.stopRecording);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!live.active || !live.started) {
      setElapsed(0);
      return;
    }
    const startMs = new Date(live.started).getTime();
    const tick = () => {
      if (Number.isNaN(startMs)) return;
      setElapsed(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    tick();
    if (live.paused) return;
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [live.active, live.started, live.paused]);

  return (
    <motion.div
      variants={fadeSlideUp}
      initial="initial"
      animate="animate"
      exit="exit"
      className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--surface-soft)] px-3.5 py-2"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{
            backgroundColor: live.paused ? "var(--warning)" : "var(--danger)",
          }}
          aria-hidden="true"
        />
        <span className="text-[13px] font-semibold text-[var(--ink)]">
          {live.paused ? "Paused" : "Recording"}
        </span>
        <span className="text-[13px] font-medium tabular-nums text-[var(--danger)]">
          {formatClock(elapsed)}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {live.sessionId && (
          <button
            type="button"
            onClick={() => void openSession(live.sessionId)}
            className="inline-flex h-7 items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <span>Open</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => void togglePause()}
          aria-label={live.paused ? "Resume recording" : "Pause recording"}
          className="inline-flex h-7 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          {live.paused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          onClick={() => void stopRecording()}
          aria-label="Stop recording"
          className="inline-flex h-7 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] hover:border-transparent transition-colors cursor-pointer"
        >
          Stop
        </button>
      </div>
    </motion.div>
  );
}

export function HomeView() {
  const liveActive = useTalaStore((s) => s.live.active);

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="max-w-[820px] mx-auto px-[clamp(20px,4.5vw,48px)] pt-5 pb-24 space-y-5">
        <CaptureBar />

        <AnimatePresence initial={false}>
          {liveActive && <LiveRecordingStrip key="live-strip" />}
        </AnimatePresence>

        <SmartImportCard />

        <ComingUpStrip />

        <SessionsFeed />
      </div>

      <QueuePill />
    </div>
  );
}
