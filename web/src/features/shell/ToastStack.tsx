import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { quick } from "@/design/motion";
import { useTalaStore } from "@/store/useTalaStore";

export function ToastStack() {
  const toasts = useTalaStore((s) => s.toasts);
  const dismissToast = useTalaStore((s) => s.dismissToast);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 left-4 z-40 flex flex-col gap-2"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4, transition: { duration: 0.1 } }}
            transition={quick}
            className="pointer-events-auto tala-panel flex max-w-[320px] items-center gap-2 rounded-[9px] px-3 py-2 text-[12.5px] font-medium text-[var(--ink)] shadow-[var(--shadow-md)]"
          >
            <span className="truncate">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3 w-3" strokeWidth={2} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
