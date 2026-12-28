import { useSyncExternalStore } from "react";

/** Each integration's name by its id, for the title row. On its own, so the first page doesn't carry the rest of Integrations. */
let names: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

export function nameIntegrations(list: readonly { id: string; name: string }[]) {
  names = new Map(list.map((i) => [i.id, i.name]));
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useIntegrationNames = () => useSyncExternalStore(subscribe, () => names, () => names);
