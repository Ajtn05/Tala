import type { ModelInventory, ModelSpec, ModelStatus } from "@/bridge/types";

export function getModelStatuses(
  inventory?: ModelInventory | null,
): Record<string, ModelStatus> {
  return inventory?.statuses ?? inventory?.states ?? {};
}

export function isModelReady(status?: ModelStatus | null): boolean {
  return Boolean(status?.path);
}

export function getReadyWhisperModels(
  catalog: ModelSpec[],
  inventory?: ModelInventory | null,
): ModelSpec[] {
  const statuses = getModelStatuses(inventory);
  return catalog.filter((spec) => isModelReady(statuses[spec.id]));
}

export function isModelChecking(
  model?: ModelStatus | null,
  inventory?: ModelInventory | null,
): boolean {
  return (
    model?.state === "checking" ||
    (Boolean(inventory?.busy) && !inventory?.download?.id)
  );
}

export function resolveActiveWhisperModelId(opts: {
  choice?: string;
  model?: ModelStatus | null;
  settingsDefault?: string;
  defaultModelId?: string;
  catalog: ModelSpec[];
  inventory?: ModelInventory | null;
}): string {
  const readyModels = getReadyWhisperModels(opts.catalog, opts.inventory);
  const readyIds = new Set(readyModels.map((m) => m.id));

  if (opts.choice && readyIds.has(opts.choice)) {
    return opts.choice;
  }
  if (isModelReady(opts.model)) {
    if (opts.model?.id && (readyIds.size === 0 || readyIds.has(opts.model.id))) {
      return opts.model.id;
    }
    if (opts.model?.id) {
      return opts.model.id;
    }
  }
  if (opts.settingsDefault && readyIds.has(opts.settingsDefault)) {
    return opts.settingsDefault;
  }
  if (opts.defaultModelId && readyIds.has(opts.defaultModelId)) {
    return opts.defaultModelId;
  }
  return readyModels[0]?.id || "";
}
