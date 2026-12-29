import { useEffect, useSyncExternalStore } from "react";
import {
  ApprovalsResponse,
  Approved,
  GalleryResponse,
  IntegrationChanged,
  IntegrationsResponse,
  Look,
  type AddIntegrationRequest,
  type ApproveRequest,
  type Integration,
  type IntegrationSettings,
  type PartChoice,
  SourceCheck,
} from "@warpcore/contracts/integrations";
import { LessonsResponse } from "@warpcore/contracts/this-computer";
import { ApiFailure, apiRequest } from "../../chat/api";
import { wordsFor } from "../models/words";
import { nameIntegrations } from "./names";

/** Integrations as the server last said, shared by the list, each one's page, and Find. A failed read keeps the last good list. */
export type IntegrationsState = { data: IntegrationsResponse | null; failed: string | null; ownersOnly: boolean };

let state: IntegrationsState = { data: null, failed: null, ownersOnly: false };
let asked = 0;
/** Changes on their way. Saving takes seconds, so the screen shows each at once and reads the list again after the last. */
let saving = 0;
const listeners = new Set<() => void>();
const set = (next: IntegrationsState) => {
  state = next;
  if (next.data) nameIntegrations(next.data.integrations);
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const at = (id: string) => `/integrations/${encodeURIComponent(id)}`;

async function read(ask: () => Promise<IntegrationsResponse>): Promise<void> {
  const mine = ++asked;
  try {
    const data = await ask();
    if (mine === asked && !saving) set({ data, failed: null, ownersOnly: false });
  } catch (err) {
    if (mine === asked) set({ ...state, failed: wordsFor(err), ownersOnly: err instanceof ApiFailure && err.status === 404 });
  }
}
export const loadIntegrations = () => read(() => apiRequest(IntegrationsResponse, "/integrations"));

/** Asks each one's source for updates. The server answers from its last check when that was minutes ago. */
export const checkIntegrations = () => read(() => apiRequest(IntegrationsResponse, "/integrations/check", {}));

export function useIntegrations(): IntegrationsState {
  const now = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    if (!state.data) void loadIntegrations();
  }, []);
  return now;
}

/** What a part may do under these settings, as the engine works it out. */
export function applied(i: Integration, s: IntegrationSettings): Integration {
  const permissions = { ...i.permissions, ...s.permissions };
  return {
    ...i,
    on: s.on ?? i.on,
    projects: s.projects ?? i.projects,
    chats: s.chats ?? i.chats,
    review: s.review ?? i.review,
    permissions,
    parts: i.parts.map((p) => {
      const change = s.parts?.[p.id];
      const permission = change?.permission === undefined ? p.permission : (change.permission ?? undefined);
      return { ...p, on: change?.on ?? p.on, permission, allowed: p.paused || p.held ? "never" : (permission ?? permissions[p.group]) };
    }),
  };
}

async function save<T>(ask: () => Promise<T>): Promise<T> {
  saving += 1;
  try {
    return await ask();
  } finally {
    saving -= 1;
    if (!saving) await loadIntegrations();
  }
}

/** Shown at once; if it can't be saved, the list goes back to what the server has. */
export function changeIntegration(id: string, settings: IntegrationSettings): Promise<IntegrationChanged> {
  if (state.data) set({ ...state, data: { ...state.data, integrations: state.data.integrations.map((i) => (i.id === id ? applied(i, settings) : i)) } });
  return save(() => apiRequest(IntegrationChanged, at(id), settings, "PATCH"));
}

export const updateIntegration = (i: Integration, choices: Record<string, PartChoice> = {}, consent: string[] = []) =>
  save(() => apiRequest(IntegrationChanged, `${at(i.id)}/update`, { commit: i.update?.commit ?? undefined, choices, consent }));
/** Brings a part back into use, from the copy that was kept. */
export const restorePart = (id: string, part: string) => save(() => apiRequest(IntegrationChanged, `${at(id)}/hold`, { parts: { [part]: null } }));
/** A locked part follows its own rule from then on, on every device. */
export const unlockPart = (id: string, part: string) => save(() => apiRequest(IntegrationChanged, `${at(id)}/unlock`, { part }));
/** Swaps a changed copy for the version that was added. */
export const cleanCopy = (id: string, part: string) => save(() => apiRequest(IntegrationsResponse, `${at(id)}/clean`, { part }));
/** Takes a part out for good, on every device. */
export const removePart = (id: string, part: string) => save(() => apiRequest(IntegrationChanged, `${at(id)}/hold`, { parts: { [part]: "removed" } }));
export const removeIntegration = (id: string) => save(() => apiRequest(IntegrationChanged, at(id), undefined, "DELETE"));
export const undoChange = (proposal: string) => save(() => apiRequest(IntegrationChanged, `/integrations/undo/${encodeURIComponent(proposal)}`, {}));
export const addIntegration = (ask: AddIntegrationRequest) => save(() => apiRequest(IntegrationChanged, "/integrations", ask));

/** How the helper's check of a source is going. `first` moves it to the front. */
export const readCheck = (ask: { location: string; commit?: string; first: boolean }) => apiRequest(SourceCheck, "/integrations/source-check", ask);
export const forgetLesson = (id: string) => apiRequest(LessonsResponse, `/lessons/${id}`, undefined, "DELETE");
export const checkNow = (id: string) => read(() => apiRequest(IntegrationsResponse, `${at(id)}/check-now`, {}));
/** "Don't show again", and bringing them back. Shown at once, like a setting. */
export function hideIssues(id: string, ids: string[], hidden: boolean): Promise<unknown> {
  if (state.data) set({ ...state, data: { ...state.data, integrations: state.data.integrations.map((i) => (i.id === id ? { ...i, issues: i.issues.map((it) => (ids.includes(it.id) ? { ...it, hidden } : it)) } : i)) } });
  return save(() => apiRequest(IntegrationsResponse, `${at(id)}/issues`, { ids, hidden }));
}

export const lookInside = (location: string, commit?: string) => apiRequest(Look, "/integrations/look", { location, commit });
export const readApprovals = () => apiRequest(ApprovalsResponse, "/integrations/approvals");
/** Starts a scan. The answer is what waits now; what it finds comes as it goes. */
export const scanSources = () => apiRequest(ApprovalsResponse, "/integrations/approvals/scan", {});
export const approveSource = (ask: ApproveRequest) => save(() => apiRequest(Approved, "/integrations/approvals", ask));
export const readGallery = (text?: string) => apiRequest(GalleryResponse, `/integrations/gallery${text ? `?q=${encodeURIComponent(text)}` : ""}`);
export const refreshGallery = () => apiRequest(GalleryResponse, "/integrations/gallery/refresh", {});

/** For tests that draw the screens more than once with different servers. */
export function resetIntegrations() {
  asked += 1;
  saving = 0;
  state = { data: null, failed: null, ownersOnly: false };
}
/** The list as it is now, for what has just been added to it. */
export const loadedIntegrations = () => state.data?.integrations ?? [];
