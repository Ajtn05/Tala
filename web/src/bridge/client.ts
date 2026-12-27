import type { BridgeEvent } from "./types";
import { createMockHandler } from "./mock";

export class BridgeError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
  }
}

type EventListener = (event: BridgeEvent) => void;
type AudioLevelListener = (levels: { mic: number; system: number }) => void;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

class TalaBridgeClient {
  private seq = 0;
  private pending = new Map<number, PendingRequest>();
  private listeners = new Set<EventListener>();
  private audioListeners = new Set<AudioLevelListener>();
  private audioLevels = { mic: 0, system: 0 };
  private mockHandler: ((action: string, data: unknown) => Promise<unknown>) | null =
    null;

  constructor() {
    if (typeof window !== "undefined") {
      window.receive = (event: BridgeEvent) => this.handleIncoming(event);
    }
  }

  isNative(): boolean {
    return (
      typeof window !== "undefined" &&
      Boolean(window.webkit?.messageHandlers?.tala)
    );
  }

  setMockHandler(
    handler: ((action: string, data: unknown) => Promise<unknown>) | null,
  ): void {
    this.mockHandler = handler;
  }

  emitSynthetic(event: BridgeEvent): void {
    this.handleIncoming(event);
  }

  getAudioLevels(): { mic: number; system: number } {
    return this.audioLevels;
  }

  subscribeAudioLevels(listener: AudioLevelListener): () => void {
    this.audioListeners.add(listener);
    return () => {
      this.audioListeners.delete(listener);
    };
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private handleIncoming(event: BridgeEvent): void {
    if (!event || typeof event.type !== "string") return;

    if (event.type === "reply") {
      const payload = (event.data || {}) as {
        id?: number;
        result?: unknown;
        error?: string;
        errorCode?: string;
      };
      if (typeof payload.id === "number") {
        const entry = this.pending.get(payload.id);
        if (entry) {
          this.pending.delete(payload.id);
          if (payload.error) {
            entry.reject(new BridgeError(payload.error, payload.errorCode));
          } else {
            entry.resolve(payload.result);
          }
        }
      }
      return;
    }

    // Fast path: audio levels bypass React state re-renders via direct rAF subscribers
    if (event.type === "audioLevel") {
      const payload = (event.data || {}) as { source?: string; level?: number };
      const level = Math.max(0, Math.min(1, Number(payload.level) || 0));
      if (payload.source === "mic") {
        this.audioLevels = { ...this.audioLevels, mic: level };
      } else if (payload.source === "system") {
        this.audioLevels = { ...this.audioLevels, system: level };
      }
      for (const listener of this.audioListeners) {
        listener(this.audioLevels);
      }
      return;
    }

    if (event.type === "live") {
      const live = (event.data || {}) as { active?: boolean };
      if (!live.active) {
        this.audioLevels = { mic: 0, system: 0 };
        for (const listener of this.audioListeners) {
          listener(this.audioLevels);
        }
      }
    }

    for (const listener of this.listeners) {
      listener(event);
    }
  }

  rpc<T = unknown>(action: string, data: unknown = null): Promise<T> {
    if (this.isNative()) {
      const id = ++this.seq;
      return new Promise<T>((resolve, reject) => {
        this.pending.set(id, {
          resolve: resolve as (v: unknown) => void,
          reject,
        });
        window.webkit!.messageHandlers!.tala!.postMessage({
          id,
          action,
          data,
        });
      });
    }

    if (!this.mockHandler) {
      this.mockHandler = createMockHandler((evt) => this.handleIncoming(evt));
    }
    return this.mockHandler(action, data) as Promise<T>;
  }

  fire(action: string, data: unknown = null): void {
    if (this.isNative()) {
      window.webkit!.messageHandlers!.tala!.postMessage({
        id: -1,
        action,
        data,
      });
      return;
    }
    void this.rpc(action, data).catch(() => {});
  }
}

export const bridge = new TalaBridgeClient();
