import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { bridge } from "@/bridge/client";
import { COLOR_SCHEMES } from "@/bridge/preferences";
import type { AppearanceMode } from "@/bridge/types";
import { SegmentedControl, Switch } from "@/design/primitives";
import { useTalaStore } from "@/store/useTalaStore";

const APPEARANCE_OPTIONS: {
  value: AppearanceMode;
  label: string;
  icon: React.ReactNode;
}[] = [
  { value: "system", label: "System", icon: <Monitor className="h-3.5 w-3.5" /> },
  { value: "light", label: "Light", icon: <Sun className="h-3.5 w-3.5" /> },
  { value: "dark", label: "Dark", icon: <Moon className="h-3.5 w-3.5" /> },
];

export function AppearanceTab() {
  const appearance = useTalaStore((s) => s.appearance);
  const resolvedAppearance = useTalaStore((s) => s.resolvedAppearance);
  const colorScheme = useTalaStore((s) => s.colorScheme);
  const menuBarIcon = useTalaStore((s) => s.settings.menuBarIcon);
  const output = useTalaStore((s) => s.output);
  const setAppearance = useTalaStore((s) => s.setAppearance);
  const setColorScheme = useTalaStore((s) => s.setColorScheme);
  const setError = useTalaStore((s) => s.setError);
  const [savingMenuBar, setSavingMenuBar] = useState(false);

  const handleMenuBarChange = async (checked: boolean) => {
    setSavingMenuBar(true);
    useTalaStore.setState((s) => ({
      settings: { ...s.settings, menuBarIcon: checked },
    }));
    try {
      await bridge.rpc("menuBarIcon", checked);
    } catch (err) {
      useTalaStore.setState((s) => ({
        settings: { ...s.settings, menuBarIcon: !checked },
      }));
      setError(err);
    } finally {
      setSavingMenuBar(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Appearance mode */}
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)]">
        <div
          className="flex items-center justify-between gap-4 px-3.5 py-2.5"
          title="Match macOS or lock light/dark appearance"
        >
          <span className="text-[13px] font-medium text-[var(--ink)]">Mode</span>
          <SegmentedControl
            layoutId="settings-appearance"
            ariaLabel="Appearance mode"
            value={appearance}
            onChange={setAppearance}
            options={APPEARANCE_OPTIONS}
          />
        </div>
      </div>

      {/* Classic 3-stripe theme picker */}
      <div className="flex flex-col gap-2">
        <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          Color themes
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {COLOR_SCHEMES.map((scheme) => {
            const active = scheme.id === colorScheme;
            const [bg, soft, accent] =
              resolvedAppearance === "dark"
                ? scheme.darkSwatches
                : scheme.lightSwatches;

            return (
              <button
                key={scheme.id}
                type="button"
                aria-pressed={active}
                title={scheme.tagline}
                onClick={() => setColorScheme(scheme.id)}
                className={`flex flex-col items-start gap-2 rounded-[8px] border bg-[var(--bg)] p-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]/35 shadow-[inset_0_0_0_1px_var(--accent)]"
                    : "border-[var(--line)] hover:border-[var(--line-strong)]"
                }`}
              >
                <span
                  className="flex h-[16px] w-[28px] overflow-hidden rounded-[4px] border border-[var(--line)]"
                  aria-hidden="true"
                >
                  <span className="flex-[2]" style={{ backgroundColor: bg }} />
                  <span className="flex-1" style={{ backgroundColor: soft }} />
                  <span className="flex-1" style={{ backgroundColor: accent }} />
                </span>
                <span className="truncate w-full text-[12.5px] font-semibold text-[var(--ink)]">
                  {scheme.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* General preferences */}
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
        <div
          className="flex items-center justify-between gap-4 px-3.5 py-2.5"
          title="Quick capture controls when the window is closed"
        >
          <label
            htmlFor="menu-bar-icon-switch"
            className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
          >
            Show Tala in menu bar
          </label>
          <Switch
            id="menu-bar-icon-switch"
            checked={menuBarIcon}
            disabled={savingMenuBar}
            ariaLabel="Show Tala in menu bar"
            onChange={(checked) => void handleMenuBarChange(checked)}
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-3.5 py-2.5"
          title={output || "~/Documents/Tala/"}
        >
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--ink)]">
              Transcript folder
            </div>
            <div className="truncate font-mono text-[11.5px] text-[var(--ink-muted)]">
              {output || "~/Documents/Tala/"}
            </div>
          </div>
          <button
            type="button"
            onClick={() => bridge.fire("reveal", "")}
            className="shrink-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            Reveal
          </button>
        </div>
      </div>
    </div>
  );
}
