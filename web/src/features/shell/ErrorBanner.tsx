import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, KeyRound, X } from "lucide-react";
import { quick } from "@/design/motion";
import { useTalaStore } from "@/store/useTalaStore";

export function ErrorBanner() {
  const errorNotice = useTalaStore((s) => s.errorNotice);
  const clearError = useTalaStore((s) => s.clearError);
  const openSettings = useTalaStore((s) => s.openSettings);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[48px] z-40 flex justify-center px-4">
      <AnimatePresence>
        {errorNotice && (
          <motion.div
            key={errorNotice.message}
            role="alert"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
            transition={quick}
            className="pointer-events-auto tala-panel flex max-w-[540px] items-center gap-2.5 rounded-[9px] border-[var(--danger)]/30 px-3.5 py-2.5 text-[12.5px] text-[var(--ink)] shadow-[var(--shadow-md)]"
          >
            <AlertCircle
              className="h-4 w-4 shrink-0 text-[var(--danger)]"
              strokeWidth={1.9}
            />
            <span className="selectable min-w-0 flex-1 leading-snug text-[var(--ink)]">
              {errorNotice.message}
            </span>
            {errorNotice.urlSignInRequired && (
              <button
                type="button"
                onClick={() => {
                  clearError();
                  openSettings("imports");
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-[7px] bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent)] transition-opacity hover:opacity-85 cursor-pointer"
              >
                <KeyRound className="h-3 w-3" strokeWidth={2} />
                <span>URL sign-in settings</span>
              </button>
            )}
            <button
              type="button"
              onClick={clearError}
              aria-label="Dismiss error"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
