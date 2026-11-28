/** G22: anywhere can open Help (the command menu, Settings) without loading its pages first. */
export const OPEN_HELP = "warpcore:open-help";

export function openHelp(page?: string) {
  window.dispatchEvent(new CustomEvent(OPEN_HELP, { detail: page }));
}
