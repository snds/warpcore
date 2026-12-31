import { serverIsHere } from "../chat/connection";

/** Whether the desktop app hands a new window to the person's browser (window.rs). One from before this doesn't say. */
const shellOpens = () => typeof window !== "undefined" && "__WARPCORE_BROWSER__" in window;

/** Whether a sign-in leaves this page where it is, so the page has to wait for it. */
export const signsInOutside = () => serverIsHere() || shellOpens();

/**
 * Goes to a sign-in page. The desktop app opens it in the person's own browser, where their passwords are, and keeps
 * its window where it was. Anywhere else the page takes this tab and comes back. Says which: true for the browser.
 */
export async function openSignIn(url: string): Promise<boolean> {
  if (serverIsHere()) {
    const opened = await fetch("/api/this-computer/browser", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) }).then((r) => r.ok, () => false);
    if (opened) return true;
  }
  // Pointed at a server elsewhere, only the shell can reach this computer's browser.
  if (shellOpens()) {
    window.open(url, "_blank", "noopener");
    return true;
  }
  window.location.assign(url);
  return false;
}
