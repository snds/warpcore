/** The box words are typed in: the open chat's, or with `kept`, the one of the thread beside it (the large layer's, over the panel's, when a file is open). */
export const messageBox = (kept: string | null) =>
  kept ? (Array.from(document.querySelectorAll<HTMLTextAreaElement>('[data-thread-chat] [data-slot="composer-field"]')).at(-1) ?? null) : document.querySelector<HTMLTextAreaElement>('[data-slot="composer-field"]');
