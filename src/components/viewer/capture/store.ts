"use client";

import { useSyncExternalStore } from "react";
import type { CaptureRect } from "@/lib/figures/model";

/**
 * The capture rectangle being drawn or adjusted. It changes on every pointer move, so it lives in
 * a small store that only the rectangle, the form's preview and its anchor subscribe to, instead
 * of re-rendering the whole viewer.
 */
export type CaptureDraft = {
  page: number;
  rect: CaptureRect;
  /** A new rectangle is being drawn (the pointer is still down). */
  drawing: boolean;
};

export type CaptureStore = {
  get(): CaptureDraft | null;
  set(next: CaptureDraft | null): void;
  subscribe(listener: () => void): () => void;
};

export function createCaptureStore(): CaptureStore {
  let value: CaptureDraft | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const none = () => null;

export function useCaptureDraft(store: CaptureStore): CaptureDraft | null {
  return useSyncExternalStore(store.subscribe, store.get, none);
}
