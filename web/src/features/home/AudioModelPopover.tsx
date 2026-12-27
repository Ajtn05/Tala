import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Settings2 } from "lucide-react";
import { bridge } from "@/bridge/client";
import { useTalaStore } from "@/store/useTalaStore";
import { Popover } from "@/design/primitives";

const AUDIO_MODES = [
  { mode: 0, label: "Mic + system" },
  { mode: 1, label: "Mic only" },
  { mode: 2, label: "System only" },
] as const;

function shortModelName(name: string): string {
  return name
    .replace(/^Whisper\s+/i, "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .trim();
}

export function AudioModelPopover() {
  const [open, setOpen] = useState(false);

  const liveMode = useTalaStore((s) => s.live.mode);
  const modelCatalog = useTalaStore((s) => s.modelCatalog);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const defaultModelId = useTalaStore((s) => s.defaultModelId);
  const settings = useTalaStore((s) => s.settings);
  const audioDevices = useTalaStore((s) => s.audioDevices);
  const recordingModelChoice = useTalaStore((s) => s.recordingModelChoice);
  const setAudioMode = useTalaStore((s) => s.setAudioMode);
  const loadMicrophones = useTalaStore((s) => s.loadMicrophones);
  const setRecordingModelChoice = useTalaStore((s) => s.setRecordingModelChoice);
  const openSettings = useTalaStore((s) => s.openSettings);
  const setError = useTalaStore((s) => s.setError);

  useEffect(() => {
    if (open) {
      void loadMicrophones();
    }
  }, [open, loadMicrophones]);

  const readyModels = useMemo(() => {
    const states = modelInventory.states || {};
    return modelCatalog.filter((spec) => states[spec.id]?.state === "ready");
  }, [modelCatalog, modelInventory.states]);

  const activeModelId =
    recordingModelChoice || settings.defaultModel || defaultModelId || "";

  const activeModelSpec = useMemo(() => {
    return (
      readyModels.find((m) => m.id === activeModelId) ||
      readyModels[0] ||
      modelCatalog.find((m) => m.id === activeModelId) ||
      null
    );
  }, [readyModels, modelCatalog, activeModelId]);

  const sourceLabel =
    liveMode === 1 ? "Mic only" : liveMode === 2 ? "System only" : "Mic + system";

  const modelLabel = activeModelSpec
    ? shortModelName(activeModelSpec.name)
    : "No model";

  const handleDeviceChange = async (audioDevice: string) => {
    try {
      await bridge.rpc("audioSettings", {
        audioDevice,
        retainLiveAudio: Boolean(settings.retainLiveAudio),
        skipCloudConfirm: Boolean(settings.skipCloudConfirm),
      });
      useTalaStore.setState((s) => ({
        settings: { ...s.settings, audioDevice },
      }));
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="start"
      side="bottom"
      className="w-[276px] p-3"
      trigger={
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Audio source and model"
          className="inline-flex h-7 -ml-2 items-center gap-1.5 rounded-[6px] px-2 text-[12px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer select-none"
        >
          <span>{sourceLabel}</span>
          <span className="text-[var(--ink-muted)]" aria-hidden="true">
            ·
          </span>
          <span className="truncate max-w-[180px]">{modelLabel}</span>
          <ChevronDown
            className={`h-3 w-3 shrink-0 text-[var(--ink-muted)] transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        {/* Audio source */}
        <div className="flex flex-col gap-1.5">
          <div className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
            Audio source
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--surface-soft)] p-0.5">
            {AUDIO_MODES.map(({ mode, label }) => {
              const active = liveMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void setAudioMode(mode)}
                  className={`rounded-[6px] px-1.5 py-1.5 text-[11.5px] font-medium leading-tight transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--bg)] text-[var(--ink)] font-semibold border border-[var(--line)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Microphone */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="home-mic-select"
            className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]"
          >
            Microphone
          </label>
          <select
            id="home-mic-select"
            value={settings.audioDevice || ""}
            onChange={(e) => void handleDeviceChange(e.target.value)}
            disabled={liveMode === 2}
            className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12.5px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-45"
          >
            <option value="">System default</option>
            {audioDevices.map((device) => {
              const val = device.id || device.name;
              return (
                <option key={val} value={val}>
                  {device.name}
                </option>
              );
            })}
          </select>
        </div>

        {/* Whisper model */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="home-model-select"
            className="px-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]"
          >
            Whisper model
          </label>
          {readyModels.length > 0 ? (
            <select
              id="home-model-select"
              value={
                readyModels.some((m) => m.id === activeModelId)
                  ? activeModelId
                  : readyModels[0].id
              }
              onChange={(e) => setRecordingModelChoice(e.target.value)}
              className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12.5px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
            >
              {readyModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="rounded-[7px] border border-[var(--line)] bg-[var(--surface-soft)] px-2.5 py-2 text-[12px] text-[var(--ink-secondary)]">
              No ready model yet
            </div>
          )}
        </div>

        <div className="h-px bg-[var(--line)]" />

        <button
          type="button"
          onClick={() => {
            setOpen(false);
            openSettings("models");
          }}
          className="flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span>More settings</span>
        </button>
      </div>
    </Popover>
  );
}
