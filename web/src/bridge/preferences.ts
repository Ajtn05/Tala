import type {
  AppearanceMode,
  ColorSchemeId,
  DisplayMode,
  HistoryGroup,
  HistorySort,
  ResolvedAppearance,
} from "./types";

declare global {
  interface Window {
    talaPreferences?: Record<string, string>;
    receive?: (event: { type: string; data?: unknown }) => void;
    webkit?: {
      messageHandlers?: {
        tala?: {
          postMessage: (payload: unknown) => void;
        };
      };
    };
  }
}

export interface ColorSchemeMeta {
  id: ColorSchemeId;
  name: string;
  tagline: string;
  lightSwatches: [string, string, string]; // [bg, surface, accent]
  darkSwatches: [string, string, string];
}

export const COLOR_SCHEMES: ColorSchemeMeta[] = [
  {
    id: "linen",
    name: "Linen",
    tagline: "Warm paper & sage",
    lightSwatches: ["#FAF8F4", "#F2EFE8", "#2D6A4F"],
    darkSwatches: ["#161614", "#21211E", "#72C29E"],
  },
  {
    id: "slate",
    name: "Slate",
    tagline: "Crisp cobalt",
    lightSwatches: ["#FAF9F6", "#EFF0F6", "#244DD5"],
    darkSwatches: ["#191B24", "#232635", "#6B8CFF"],
  },
  {
    id: "graphite",
    name: "Graphite",
    tagline: "Neutral monochrome",
    lightSwatches: ["#FCFCFD", "#F1F3F6", "#4D5B73"],
    darkSwatches: ["#1C1E23", "#262930", "#B4C2DC"],
  },
  {
    id: "evergreen",
    name: "Evergreen",
    tagline: "Deep botanical",
    lightSwatches: ["#FAFDFA", "#EDF4EE", "#206447"],
    darkSwatches: ["#18231E", "#22322A", "#8FD0A6"],
  },
  {
    id: "iris",
    name: "Iris",
    tagline: "Soft lavender",
    lightSwatches: ["#FDFBFF", "#F4EEFC", "#7546B1"],
    darkSwatches: ["#1E1A28", "#2A2438", "#C7A6F5"],
  },
  {
    id: "tangerine",
    name: "Tangerine",
    tagline: "Warm terracotta",
    lightSwatches: ["#FFFDFA", "#F9EFE4", "#A04720"],
    darkSwatches: ["#241D19", "#312722", "#F0B078"],
  },
  {
    id: "lagoon",
    name: "Lagoon",
    tagline: "Calm coastal teal",
    lightSwatches: ["#F9FDFF", "#EBF5F8", "#066D83"],
    darkSwatches: ["#172227", "#213138", "#82CEDB"],
  },
];

export const DEFAULT_SCHEME: ColorSchemeId = "linen";

const localFallback: Record<string, string> = {};

function readStore(): Record<string, string> {
  if (typeof window !== "undefined" && window.talaPreferences) {
    return window.talaPreferences;
  }
  return localFallback;
}

export const preferences = {
  get(key: string): string | null {
    const store = readStore();
    if (Object.prototype.hasOwnProperty.call(store, key) && store[key] !== "") {
      return store[key];
    }
    if (typeof window !== "undefined" && !window.webkit?.messageHandlers?.tala) {
      try {
        return window.localStorage.getItem(`Tala.${key}`);
      } catch {
        return null;
      }
    }
    return null;
  },

  set(key: string, value: string): void {
    const store = readStore();
    store[key] = String(value);
    if (typeof window !== "undefined") {
      if (window.webkit?.messageHandlers?.tala) {
        window.webkit.messageHandlers.tala.postMessage({
          id: -1,
          action: "preference",
          data: { key, value: String(value) },
        });
      } else {
        try {
          window.localStorage.setItem(`Tala.${key}`, String(value));
        } catch {
          // ignore storage errors in restricted contexts
        }
      }
    }
  },

  remove(key: string): void {
    const store = readStore();
    delete store[key];
    if (typeof window !== "undefined") {
      if (window.webkit?.messageHandlers?.tala) {
        window.webkit.messageHandlers.tala.postMessage({
          id: -1,
          action: "preference",
          data: { key, value: "" },
        });
      } else {
        try {
          window.localStorage.removeItem(`Tala.${key}`);
        } catch {
          // ignore
        }
      }
    }
  },

  hasAny(): boolean {
    const store = readStore();
    return Object.keys(store).some((k) => store[k] !== "");
  },
};

export function getSavedScheme(): ColorSchemeId {
  const saved = preferences.get("colorScheme");
  if (saved && COLOR_SCHEMES.some((s) => s.id === saved)) {
    return saved as ColorSchemeId;
  }
  return DEFAULT_SCHEME;
}

export function getSavedAppearance(): AppearanceMode {
  const saved = preferences.get("appearance");
  if (saved === "light" || saved === "dark" || saved === "system") {
    return saved;
  }
  return "system";
}

export function resolveAppearance(mode: AppearanceMode): ResolvedAppearance {
  if (mode === "light" || mode === "dark") return mode;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return "light";
}

export function applyThemeToDOM(
  scheme: ColorSchemeId,
  appearance: AppearanceMode,
): ResolvedAppearance {
  const resolved = resolveAppearance(appearance);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.scheme = scheme;
    document.documentElement.dataset.appearance = resolved;
  }
  return resolved;
}

export function getSavedDisplayMode(): DisplayMode {
  const saved = preferences.get("displayMode");
  if (
    saved === "clean" ||
    saved === "continuous" ||
    saved === "timestamps" ||
    saved === "sources"
  ) {
    return saved;
  }
  return "clean";
}

export function getSavedFontSize(): number {
  const n = Number(preferences.get("fontSize"));
  return Number.isFinite(n) && n >= 12 && n <= 28 ? n : 17;
}

export function getSavedHistorySort(): HistorySort {
  const saved = preferences.get("historySort");
  if (
    saved === "newest" ||
    saved === "oldest" ||
    saved === "title" ||
    saved === "title-desc" ||
    saved === "longest" ||
    saved === "shortest"
  ) {
    return saved;
  }
  return "newest";
}

export function getSavedHistoryGroup(): HistoryGroup {
  const saved = preferences.get("historyGroup");
  if (
    saved === "none" ||
    saved === "date" ||
    saved === "type" ||
    saved === "tag"
  ) {
    return saved;
  }
  return "date";
}

export function getSavedDraftMap(key: "meetingDrafts" | "enhancedMeetingDrafts"): Record<string, string> {
  try {
    const raw = preferences.get(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") out[k] = v;
      }
      return out;
    }
  } catch {
    // ignore malformed drafts
  }
  return {};
}

export function saveDraftMap(
  key: "meetingDrafts" | "enhancedMeetingDrafts",
  map: Record<string, string>,
): void {
  const entries = Object.entries(map);
  if (!entries.length) {
    preferences.remove(key);
  } else {
    preferences.set(key, JSON.stringify(map));
  }
}
