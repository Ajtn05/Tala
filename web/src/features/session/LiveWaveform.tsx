import { useEffect, useRef } from "react";
import { bridge } from "@/bridge/client";

interface LiveWaveformProps {
  paused?: boolean;
  barCount?: number;
  className?: string;
}

/**
 * 60fps live audio waveform driven directly via rAF and DOM refs.
 * Zero React re-renders per audio level event.
 */
export function LiveWaveform({
  paused = false,
  barCount = 14,
  className = "",
}: LiveWaveformProps) {
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const pausedRef = useRef(paused);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    let targetMic = bridge.getAudioLevels().mic;
    let targetSys = bridge.getAudioLevels().system;
    let smoothMic = targetMic;
    let smoothSys = targetSys;
    const heights = new Float32Array(barCount);
    heights.fill(0.18);

    const unsubscribe = bridge.subscribeAudioLevels((levels) => {
      targetMic = levels.mic;
      targetSys = levels.system;
    });

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const t = (now - startTime) * 0.001;
      const isPaused = pausedRef.current;

      // Fast attack, gentle release
      const micTarget = isPaused ? 0 : targetMic;
      const sysTarget = isPaused ? 0 : targetSys;
      smoothMic += (micTarget - smoothMic) * (micTarget > smoothMic ? 0.38 : 0.14);
      smoothSys += (sysTarget - smoothSys) * (sysTarget > smoothSys ? 0.34 : 0.12);

      const center = (barCount - 1) / 2;

      for (let i = 0; i < barCount; i++) {
        const el = barRefs.current[i];
        if (!el) continue;

        const dist = Math.abs(i - center) / Math.max(1, center);
        const envelope = 1 - dist * 0.45;
        // Blend mic (warmer center) and system (subtle outer breadth)
        const level =
          dist < 0.55
            ? smoothMic * 0.8 + smoothSys * 0.28
            : smoothSys * 0.72 + smoothMic * 0.35;

        const organic =
          Math.sin(t * 7.2 + i * 0.85) * 0.22 +
          Math.sin(t * 11.4 - i * 1.15) * 0.14;

        const desired = isPaused
          ? 0.16
          : Math.max(
              0.16,
              Math.min(1, 0.16 + level * envelope * (0.95 + organic) + Math.abs(organic) * 0.06),
            );

        heights[i] += (desired - heights[i]) * 0.28;

        const px = (heights[i] * 18).toFixed(2);
        el.style.height = `${px}px`;
        el.style.opacity = isPaused ? "0.35" : String((0.48 + heights[i] * 0.52).toFixed(2));
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      unsubscribe();
    };
  }, [barCount]);

  return (
    <div
      className={`inline-flex items-center justify-center gap-[2px] h-[20px] px-0.5 ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: barCount }).map((_, idx) => (
        <span
          key={idx}
          ref={(el) => {
            barRefs.current[idx] = el;
          }}
          className="w-[2.5px] rounded-full bg-[var(--danger)] transition-colors duration-200"
          style={{ height: "3px", opacity: 0.45 }}
        />
      ))}
    </div>
  );
}
