import type { Transition, Variants } from "motion/react";

/** Crisp macOS easing curve */
export const easeMac = [0.2, 0, 0, 1] as const;

/** Quick micro-interaction timing (menus, popovers, state swaps) */
export const quick: Transition = {
  duration: 0.12,
  ease: easeMac,
};

/** Standard calm transition (sheets, split pane, drawers) */
export const standard: Transition = {
  duration: 0.18,
  ease: easeMac,
};

/** Restrained non-overshooting spring for segmented-control indicators and switches */
export const springSnappy: Transition = {
  type: "spring",
  stiffness: 500,
  damping: 40,
  mass: 0.8,
};

/** Smooth transition for sheets and docks (replaces bouncy spring) */
export const springSheet: Transition = standard;

/** Calm transition for height/content reveals */
export const springGentle: Transition = {
  duration: 0.2,
  ease: easeMac,
};

export const fadeSlideUp: Variants = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.15, ease: easeMac } },
  exit: { opacity: 0, transition: { duration: 0.1, ease: easeMac } },
};

export const popoverVariants: Variants = {
  initial: { opacity: 0, y: -3 },
  animate: { opacity: 1, y: 0, transition: quick },
  exit: { opacity: 0, transition: { duration: 0.08, ease: easeMac } },
};

export const popoverUpVariants: Variants = {
  initial: { opacity: 0, y: 3 },
  animate: { opacity: 1, y: 0, transition: quick },
  exit: { opacity: 0, transition: { duration: 0.08, ease: easeMac } },
};

export const sheetBackdropVariants: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.16, ease: easeMac } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: easeMac } },
};

export const sheetPanelVariants: Variants = {
  initial: { opacity: 0, scale: 0.985, y: 6 },
  animate: { opacity: 1, scale: 1, y: 0, transition: standard },
  exit: { opacity: 0, scale: 0.99, y: 4, transition: { duration: 0.12, ease: easeMac } },
};
