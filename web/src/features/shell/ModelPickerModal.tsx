import { useEffect, useMemo, useState } from "react";
import { Check, Cpu, Mic, Settings } from "lucide-react";
import { ModalSheet } from "@/design/primitives";
import { formatBytes } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";

export function ModelPickerModal() {
  const open = useTalaStore((s) => s.modelPickerModalOpen);
  const setOpen = useTalaStore((s) => s.setModelPickerModalOpen);
  const modelCatalog = useTalaStore((s) => s.modelCatalog);
  const modelInventory = useTalaStore((s) => s.modelInventory);
  const defaultModelId = useTalaStore((s) => s.defaultModelId);
  const settings = useTalaStore((s) => s.settings);
  const startRecording = useTalaStore((s) => s.startRecording);
  const openSettings = useTalaStore((s) => s.openSettings);

  const readyModels = useMemo(() => {
    const states = modelInventory.states || {};
    return modelCatalog.filter((spec) => states[spec.id]?.state === "ready");
  }, [modelCatalog, modelInventory.states]);

  const [selectedId, setSelectedId] = useState("");

  useEffect(() => {
    if (!open) return;
    const preferred = settings.defaultModel || defaultModelId;
    const match = readyModels.find((m) => m.id === preferred) || readyModels[0];
    setSelectedId(match?.id || "");
  }, [open, settings.defaultModel, defaultModelId, readyModels]);

  const handleStart = () => {
    if (!selectedId) return;
    setOpen(false);
    void startRecording({ meeting: true, modelId: selectedId });
  };

  return (
    <ModalSheet
      open={open}
      onClose={() => setOpen(false)}
      maxWidthClass="max-w-[420px]"
      ariaLabel="Choose recording model"
    >
      <div className="p-5">
        <div className="mb-4 flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Cpu className="h-[18px] w-[18px]" strokeWidth={1.85} />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Choose recording model
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[var(--ink-secondary)]">
              Pick a ready Whisper model for this session.
            </p>
          </div>
        </div>

        {readyModels.length === 0 ? (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] px-4 py-6 text-center">
            <p className="text-[13px] font-medium text-[var(--ink)]">
              No models are ready yet
            </p>
            <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
              Download a Whisper model in Settings to begin recording.
            </p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openSettings("models");
              }}
              className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-medium text-[var(--accent-ink)] transition-opacity hover:opacity-90 cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" strokeWidth={1.9} />
              <span>Open Models</span>
            </button>
          </div>
        ) : (
          <>
            <div className="flex max-h-[260px] flex-col gap-1.5 overflow-y-auto pr-0.5">
              {readyModels.map((spec) => {
                const active = spec.id === selectedId;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => setSelectedId(spec.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                        : "border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-soft)]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-[var(--ink)]">
                          {spec.name}
                        </span>
                        <span className="shrink-0 rounded-full bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ink-muted)]">
                          {spec.use}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11.5px] text-[var(--ink-muted)]">
                        {formatBytes(spec.bytes)}
                      </p>
                    </div>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
                          : "border-[var(--line-strong)]"
                      }`}
                    >
                      {active && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-8 rounded-full px-3.5 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedId}
                onClick={handleStart}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-medium text-[var(--accent-ink)] transition-all hover:brightness-105 active:scale-[0.98] disabled:opacity-45 cursor-pointer"
              >
                <Mic className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Start Recording</span>
              </button>
            </div>
          </>
        )}
      </div>
    </ModalSheet>
  );
}
