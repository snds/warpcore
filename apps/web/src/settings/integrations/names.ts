import { useSyncExternalStore } from "react";

/** The name of each page under Integrations and Connectors by its id, for the title row, and what it's under. On its own, so the first page doesn't carry the rest of them. */
export type ItemPlace = { name: string; parent?: { label: string; href: string } };
let places: ReadonlyMap<string, ItemPlace> = new Map();
const listeners = new Set<() => void>();

export function namePlaces(list: readonly (readonly [string, ItemPlace])[]) {
  places = new Map([...places, ...list]);
  listeners.forEach((listener) => listener());
}
export const nameIntegrations = (list: readonly { id: string; name: string }[]) => namePlaces(list.map((i) => [i.id, i]));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useItemPlaces = () => useSyncExternalStore(subscribe, () => places, () => places);
