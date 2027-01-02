/** The box words are typed in: the open chat's, or with `kept`, the one of the thread beside it. */
export const messageBox = (kept: string | null) => document.querySelector<HTMLTextAreaElement>(`${kept ? "[data-thread-chat] " : ""}[data-slot="composer-field"]`);
