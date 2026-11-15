import { useSyncExternalStore } from "react";
import type { ProvidersResponse } from "@warpcore/contracts";
import { api } from "../../chat/api";
import { wordsFor } from "./words";

/**
 * The providers as the server last said, shared by the Models section, a provider's detail (a pushed
 * screen on a phone, outside the section) and the phone's Settings rows. Every change the server
 * answers with the whole list, which replaces this one. Nothing secret is ever kept here: keys go
 * to the gateway and never come back.
 */
export type ProvidersState = {
  data: ProvidersResponse | null;
  failed: string | null;
};

let state: ProvidersState = { data: null, failed: null };
let asked = 0;
const listeners = new Set<() => void>();
const set = (next: ProvidersState) => {
  state = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Ask the server again. A failure keeps the last good list, with what went wrong. */
export async function loadProviders(): Promise<void> {
  const mine = ++asked;
  if (state.failed) set({ ...state, failed: null });
  try {
    const data = await api.providers();
    if (mine === asked) set({ data, failed: null });
  } catch (err) {
    if (mine === asked) set({ ...state, failed: wordsFor(err) });
  }
}

/** The list a change came back with. */
export function applyProviders(data: ProvidersResponse) {
  asked += 1;
  set({ data, failed: null });
}

export function useProviders(): ProvidersState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}

/** For tests that draw the section more than once with different servers. */
export function resetProviders() {
  asked += 1;
  state = { data: null, failed: null };
}
