import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  popoverUpVariants,
  popoverVariants,
  sheetBackdropVariants,
  sheetPanelVariants,
  springSnappy,
} from "@/design/motion";

/* --------------------------------------------------------------------------
   SegmentedControl — classic flat pill track with soft accent active pill
   -------------------------------------------------------------------------- */
export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  size = "sm",
  ariaLabel,
  className = "",
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  size?: "xs" | "sm" | "md";
  ariaLabel?: string;
  className?: string;
}) {
  const pad =
    size === "xs"
      ? "px-2.5 py-[4.5px] text-[12px] leading-none"
      : size === "md"
        ? "px-3.5 py-1.5 text-[13px] leading-none"
        : "px-3 py-1.5 text-[12.5px] leading-none";

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-0.5 rounded-full border border-[var(--line)] bg-transparent p-[3px] ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative inline-flex items-center gap-1.5 rounded-full transition-colors cursor-pointer select-none ${pad} ${
              active
                ? "text-[var(--accent)] font-semibold"
                : "text-[var(--ink-secondary)] font-medium hover:text-[var(--ink)]"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={springSnappy}
                className="absolute inset-0 rounded-full bg-[var(--accent-soft)]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              <span>{opt.label}</span>
              {opt.badge}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* --------------------------------------------------------------------------
   IconButton — crisp desktop button, no press-shrink wobble
   -------------------------------------------------------------------------- */
export interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  tone?: "ghost" | "soft" | "accent" | "danger";
  size?: "sm" | "md";
  tooltip?: string;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      active = false,
      tone = "ghost",
      size = "md",
      tooltip,
      className = "",
      children,
      disabled,
      ...rest
    },
    ref,
  ) {
    const dim = size === "sm" ? "h-7 w-7 rounded-[7px]" : "h-[30px] w-[30px] rounded-[7px]";
    const style =
      tone === "accent"
        ? "bg-[var(--primary)] text-[var(--primary-ink)] hover:brightness-105"
        : tone === "danger"
          ? "text-[var(--danger)] hover:bg-[var(--danger-soft)]"
          : tone === "soft"
            ? "bg-[var(--surface-soft)] text-[var(--ink)] hover:bg-[var(--surface-hover)]"
            : active
              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
              : "text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)]";

    return (
      <button
        ref={ref}
        type="button"
        title={tooltip || rest["aria-label"]}
        disabled={disabled}
        className={`inline-flex items-center justify-center transition-colors duration-120 cursor-pointer disabled:opacity-40 disabled:pointer-events-none ${dim} ${style} ${className}`}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

/* --------------------------------------------------------------------------
   Popover — crisp opaque menu panel with 10px corners & clean 120ms slide
   -------------------------------------------------------------------------- */
export function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  align = "end",
  side = "bottom",
  className = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom";
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onOpenChange]);

  const alignClass =
    align === "start"
      ? "left-0"
      : align === "center"
        ? "left-1/2 -translate-x-1/2"
        : "right-0";
  const sideClass = side === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5";

  return (
    <div ref={containerRef} className="relative inline-flex">
      {trigger}
      <AnimatePresence>
        {open && (
          <motion.div
            variants={side === "top" ? popoverUpVariants : popoverVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className={`absolute z-50 ${alignClass} ${sideClass} tala-panel rounded-[10px] shadow-[var(--shadow-md)] p-1.5 ${className}`}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Switch — crisp macOS toggle
   -------------------------------------------------------------------------- */
export function Switch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:pointer-events-none ${
        checked ? "bg-[var(--primary)]" : "bg-[var(--line-strong)]"
      }`}
    >
      <motion.span
        layout
        transition={springSnappy}
        className={`block h-[14px] w-[14px] rounded-full bg-white ${
          checked ? "translate-x-[19px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  );
}

/* --------------------------------------------------------------------------
   RingProgress — clean circular SVG progress indicator
   -------------------------------------------------------------------------- */
export function RingProgress({
  progress,
  size = 16,
  strokeWidth = 2.1,
  indeterminate = false,
  className = "",
}: {
  progress: number;
  size?: number;
  strokeWidth?: number;
  indeterminate?: boolean;
  className?: string;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, progress));
  const offset = circumference * (1 - (indeterminate ? 0.3 : clamped));

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={`${indeterminate ? "animate-spin" : ""} ${className}`}
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="var(--line-strong)"
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset 200ms ease" }}
      />
    </svg>
  );
}

/* --------------------------------------------------------------------------
   ModalSheet — crisp opaque dialog with plain backdrop (no blur)
   -------------------------------------------------------------------------- */
export function ModalSheet({
  open,
  onClose,
  children,
  maxWidthClass = "max-w-[740px]",
  ariaLabel,
  alignTop = false,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
  ariaLabel?: string;
  alignTop?: boolean;
}) {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!mounted && !open) return null;

  return (
    <AnimatePresence onExitComplete={() => setMounted(false)}>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          variants={sheetBackdropVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          onClick={onClose}
          className={`fixed inset-0 z-50 flex justify-center bg-black/22 p-4 ${
            alignTop ? "items-start pt-[11vh]" : "items-center"
          }`}
        >
          <motion.div
            variants={sheetPanelVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} tala-panel rounded-[12px] shadow-[var(--shadow-lg)] overflow-hidden`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
