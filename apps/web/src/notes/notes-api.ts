import { BrainLinksResponse, BrainNoteResponse, BrainNotesResponse, BrainSuggestResponse, ProjectResponse, type ProposeRequest, ProposeResponse } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";

/** The notes page's calls (T2.3, T2.7). They load with the page, not with the app. */
export const notesApi = {
  notes: (project: string) => apiRequest(BrainNotesResponse, `/brain/notes?project=${encodeURIComponent(project)}`),
  links: (itemId: string) => apiRequest(BrainLinksResponse, `/brain/items/${encodeURIComponent(itemId)}/links`),
  suggest: (project: string, prefix: string) => apiRequest(BrainSuggestResponse, `/brain/suggest?project=${encodeURIComponent(project)}&prefix=${encodeURIComponent(prefix)}`).then((r) => r.suggestions),
  propose: (change: ProposeRequest) => apiRequest(ProposeResponse, "/brain/proposals", change),
  rename: (itemId: string, path: string) => apiRequest(ProposeResponse, `/brain/items/${encodeURIComponent(itemId)}/rename`, { path }).then((r) => r.proposal),
  apply: (id: string) => apiRequest(BrainNoteResponse, `/brain/proposals/${encodeURIComponent(id)}/apply`, {}).then((r) => r.note),
  undo: (id: string) => apiRequest(BrainNoteResponse, `/brain/proposals/${encodeURIComponent(id)}/undo`, {}).then((r) => r.note),
  project: (id: string) => apiRequest(ProjectResponse, `/projects/${encodeURIComponent(id)}`).then((r) => r.project),
};
