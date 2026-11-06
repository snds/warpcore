/**
 * What someone has typed and not sent, one per conversation, kept on this device. A private window
 * can refuse storage: the draft then lasts only as long as the page, as it did before.
 */
const PREFIX = "warpcore.draft.";

/** The conversation that doesn't exist yet. */
export const NEW_DRAFT = "new";

export function readDraft(key: string): string {
  try {
    return localStorage.getItem(PREFIX + key) ?? "";
  } catch {
    return "";
  }
}

export function saveDraft(key: string, text: string) {
  try {
    if (text) localStorage.setItem(PREFIX + key, text);
    else localStorage.removeItem(PREFIX + key);
  } catch {
    // Not saved. It's still in the box.
  }
}

/** Once a message reaches the server, unless something newer has been typed since. */
export function clearDraftIfUnchanged(key: string, text: string) {
  if (readDraft(key) === text) saveDraft(key, "");
}
