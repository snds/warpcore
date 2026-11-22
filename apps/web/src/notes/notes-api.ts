import { BrainNoteResponse, BrainNotesResponse, ProjectResponse, type ProposeRequest, ProposeResponse } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";

/** The notes page's calls (T2.3, T2.7). They load with the page, not with the app. */
export const notesApi = {
  notes: (project: string) => apiRequest(BrainNotesResponse, `/brain/notes?project=${encodeURIComponent(project)}`),
  propose: (change: ProposeRequest) => apiRequest(ProposeResponse, "/brain/proposals", change),
  apply: (id: string) => apiRequest(BrainNoteResponse, `/brain/proposals/${encodeURIComponent(id)}/apply`, {}).then((r) => r.note),
  undo: (id: string) => apiRequest(BrainNoteResponse, `/brain/proposals/${encodeURIComponent(id)}/undo`, {}).then((r) => r.note),
  project: (id: string) => apiRequest(ProjectResponse, `/projects/${encodeURIComponent(id)}`).then((r) => r.project),
};
