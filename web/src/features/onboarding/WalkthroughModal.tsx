import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, FileAudio, Mic, Sparkles } from "lucide-react";
import { preferences } from "@/bridge/preferences";
import { springSheet, springSnappy } from "@/design/motion";
import { ModalSheet } from "@/design/primitives";
import { useTalaStore } from "@/store/useTalaStore";

interface Step {
  icon: ReactNode;
  title: string;
  body: string;
}

const STEPS: Step[] = [
  {
    icon: <Mic className="h-6 w-6" strokeWidth={1.7} />,
    title: "Capture & write effortlessly",
    body: "Record mic and system audio while writing clean notes on a calm, distraction-free page.",
  },
  {
    icon: <FileAudio className="h-6 w-6" strokeWidth={1.7} />,
    title: "Bring files or links",
    body: "Drop audio or video anywhere in the window, or paste a link to queue a transcript.",
  },
  {
    icon: <Sparkles className="h-6 w-6" strokeWidth={1.7} />,
    title: "Enhance locally or in the cloud",
    body: "Turn rough outlines into cited recaps with local Qwen or your preferred AI provider.",
  },
];

export function WalkthroughModal() {
  const open = useTalaStore((s) => s.walkthroughOpen);
  const setOpen = useTalaStore((s) => s.setWalkthroughOpen);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const finish = (outcome: "completed" | "skipped") => {
    preferences.set("walkthrough", outcome);
    setOpen(false);
  };

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return (
    <ModalSheet
      open={open}
      onClose={() => finish("skipped")}
      maxWidthClass="max-w-[440px]"
      ariaLabel="Welcome to Tala"
    >
      <div className="flex flex-col px-7 pb-6 pt-8">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={springSheet}
            className="flex flex-col items-center text-center"
          >
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] text-[var(--accent)]">
              {current.icon}
            </div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
              {current.title}
            </h2>
            <p className="mt-2 max-w-[330px] text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
              {current.body}
            </p>
          </motion.div>
        </AnimatePresence>

        {/* Step dots */}
        <div className="mt-7 flex items-center justify-center gap-1.5">
          {STEPS.map((item, idx) => {
            const active = idx === step;
            return (
              <button
                key={item.title}
                type="button"
                aria-label={`Go to step ${idx + 1}`}
                onClick={() => setStep(idx)}
                className="relative flex h-2 items-center justify-center cursor-pointer"
              >
                <motion.span
                  animate={{ width: active ? 20 : 6 }}
                  transition={springSnappy}
                  className={`block h-1.5 rounded-full transition-colors ${
                    active ? "bg-[var(--accent)]" : "bg-[var(--line-strong)]"
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Controls */}
        <div className="mt-7 flex items-center justify-between gap-2">
          {step === 0 ? (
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
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-[8px] px-3 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.9} />
              <span>Back</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (isLast) finish("completed");
              else setStep((s) => Math.min(STEPS.length - 1, s + 1));
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-[12.5px] font-medium text-[var(--primary-ink)] transition-colors hover:brightness-105 cursor-pointer"
          >
            <span>{isLast ? "Get started" : "Next"}</span>
            {!isLast && <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />}
          </button>
        </div>
      </div>
    </ModalSheet>
  );
}
