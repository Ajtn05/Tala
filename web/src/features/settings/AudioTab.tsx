import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { bridge } from "@/bridge/client";
import { CALENDAR_LOOKAHEAD_OPTIONS } from "@/bridge/preferences";
import { SegmentedControl, Switch } from "@/design/primitives";
import { useTalaStore } from "@/store/useTalaStore";

const AUDIO_MODE_OPTIONS = [
  { value: "0", label: "Mic + system" },
  { value: "1", label: "Mic only" },
  { value: "2", label: "System only" },
];

export function AudioTab() {
  const mode = useTalaStore((s) => s.live.mode);
  const settings = useTalaStore((s) => s.settings);
  const audioDevices = useTalaStore((s) => s.audioDevices);
  const calendarEnabled = useTalaStore((s) => s.calendarEnabled);
  const calendarLookaheadDays = useTalaStore((s) => s.calendarLookaheadDays);
  const calendarStatus = useTalaStore((s) => s.calendarStatus);
  const globalHotkeyEnabled = useTalaStore((s) => s.globalHotkeyEnabled);

  const setAudioMode = useTalaStore((s) => s.setAudioMode);
  const loadMicrophones = useTalaStore((s) => s.loadMicrophones);
  const setCalendarEnabled = useTalaStore((s) => s.setCalendarEnabled);
  const setCalendarLookaheadDays = useTalaStore((s) => s.setCalendarLookaheadDays);
  const setGlobalHotkeyEnabled = useTalaStore((s) => s.setGlobalHotkeyEnabled);
  const setError = useTalaStore((s) => s.setError);
  const pushToast = useTalaStore((s) => s.pushToast);

  const [refreshingMics, setRefreshingMics] = useState(false);
  const [savingAudio, setSavingAudio] = useState(false);

  useEffect(() => {
    void loadMicrophones();
  }, [loadMicrophones]);

  const handleRefreshMics = async () => {
    setRefreshingMics(true);
    try {
      await loadMicrophones();
    } finally {
      setRefreshingMics(false);
    }
  };

  const saveAudioPrefs = async (
    next: Partial<{ audioDevice: string; retainLiveAudio: boolean }>,
  ) => {
    const payload = {
      audioDevice: next.audioDevice ?? settings.audioDevice ?? "",
      retainLiveAudio: next.retainLiveAudio ?? Boolean(settings.retainLiveAudio),
      skipCloudConfirm: Boolean(settings.skipCloudConfirm),
    };
    setSavingAudio(true);
    try {
      await bridge.rpc("audioSettings", payload);
      useTalaStore.setState((s) => ({
        settings: { ...s.settings, ...payload },
      }));
      pushToast("Audio settings saved");
    } catch (err) {
      setError(err);
    } finally {
      setSavingAudio(false);
    }
  };

  const selectedDevice = settings.audioDevice || "";
  const hasSelectedDevice =
    !selectedDevice || audioDevices.some((d) => (d.id || d.name) === selectedDevice);

  const calendarBadge = (() => {
    if (!calendarEnabled) {
      return {
        label: "Off",
        cls: "text-[var(--ink-muted)]",
      };
    }
    switch (calendarStatus) {
      case "authorized":
        return {
          label: "Authorized",
          cls: "text-[var(--success)]",
        };
      case "denied":
      case "restricted":
        return {
          label: "Denied",
          cls: "text-[var(--danger)]",
        };
      default:
        return {
          label: "Not connected",
          cls: "text-[var(--ink-muted)]",
        };
    }
  })();

  return (
    <div className="flex flex-col gap-5">
      {/* Capture settings */}
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
          title="Mix microphone with call audio, or record one source"
        >
          <span className="text-[13px] font-medium text-[var(--ink)]">
            Capture source
          </span>
          <SegmentedControl
            layoutId="settings-audio-mode"
            ariaLabel="Capture source"
            value={String(mode)}
            onChange={(val) => void setAudioMode(Number(val))}
            options={AUDIO_MODE_OPTIONS}
          />
        </div>

        <div className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <label
            htmlFor="settings-mic-select"
            className="shrink-0 text-[13px] font-medium text-[var(--ink)]"
          >
            Microphone
          </label>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 sm:max-w-[290px]">
            <select
              id="settings-mic-select"
              value={selectedDevice}
              disabled={savingAudio}
              onChange={(e) => void saveAudioPrefs({ audioDevice: e.target.value })}
              className="w-full min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50"
            >
              <option value="">System default</option>
              {audioDevices.map((d) => {
                const value = d.id || d.name;
                return (
                  <option key={value} value={value}>
                    {d.name}
                    {d.default ? " (Default)" : ""}
                  </option>
                );
              })}
              {!hasSelectedDevice && (
                <option value={selectedDevice}>{selectedDevice} (Unavailable)</option>
              )}
            </select>
            <button
              type="button"
              onClick={() => void handleRefreshMics()}
              disabled={refreshingMics}
              title="Refresh microphones"
              aria-label="Refresh microphones"
              className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg)] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] disabled:opacity-45 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingMics ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>

        <div
          className="flex items-center justify-between gap-4 px-3.5 py-2.5"
          title="Keep audio from new recordings inside each session for playback"
        >
          <label
            htmlFor="settings-retain-audio"
            className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
          >
            Retain live audio
          </label>
          <Switch
            id="settings-retain-audio"
            checked={Boolean(settings.retainLiveAudio)}
            disabled={savingAudio}
            ariaLabel="Retain live audio for playback"
            onChange={(checked) => void saveAudioPrefs({ retainLiveAudio: checked })}
          />
        </div>
      </div>

      {/* macOS integrations */}
      <div className="flex flex-col gap-2">
        <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          macOS integrations
        </div>

        <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-soft)] divide-y divide-[var(--line)]">
          <div
            className="flex items-center justify-between gap-4 px-3.5 py-2.5"
            title="Read macOS Calendar to offer one-click meeting notes"
          >
            <div className="flex min-w-0 items-baseline gap-2">
              <label
                htmlFor="settings-calendar-switch"
                className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
              >
                Upcoming meetings
              </label>
              <span className={`text-[11.5px] font-medium ${calendarBadge.cls}`}>
                {calendarBadge.label}
              </span>
            </div>
            <Switch
              id="settings-calendar-switch"
              checked={calendarEnabled}
              ariaLabel="Upcoming meetings from macOS Calendar"
              onChange={(checked) => void setCalendarEnabled(checked)}
            />
          </div>

          <div
            className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            title="How far ahead to look in macOS Calendar for upcoming events"
          >
            <label
              htmlFor="settings-calendar-lookahead"
              className={`shrink-0 text-[13px] font-medium ${
                calendarEnabled ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"
              }`}
            >
              Calendar lookahead
            </label>
            <select
              id="settings-calendar-lookahead"
              value={String(calendarLookaheadDays)}
              disabled={!calendarEnabled}
              onChange={(e) => void setCalendarLookaheadDays(Number(e.target.value))}
              className="w-full min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-50 sm:max-w-[200px]"
            >
              {CALENDAR_LOOKAHEAD_OPTIONS.map((opt) => (
                <option key={opt.days} value={String(opt.days)}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div
            className="flex items-center justify-between gap-4 px-3.5 py-2.5"
            title="Use system-wide shortcuts even when Tala is in the background"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <label
                htmlFor="settings-hotkeys-switch"
                className="text-[13px] font-medium text-[var(--ink)] cursor-pointer"
              >
                Global hotkeys
              </label>
              <div className="flex items-center gap-2.5 text-[11.5px] text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg)] px-1 py-0.5 font-sans text-[10.5px] font-medium text-[var(--ink-secondary)]">
                    ⌥⌘N
                  </kbd>
                  <span>New note</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg)] px-1 py-0.5 font-sans text-[10.5px] font-medium text-[var(--ink-secondary)]">
                    ⌥⌘R
                  </kbd>
                  <span>Record</span>
                </span>
              </div>
            </div>
            <Switch
              id="settings-hotkeys-switch"
              checked={globalHotkeyEnabled}
              ariaLabel="Global hotkeys"
              onChange={(checked) => void setGlobalHotkeyEnabled(checked)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
