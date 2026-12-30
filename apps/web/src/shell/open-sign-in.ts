import { serverIsHere } from "../chat/connection";

/**
 * Goes to a sign-in page. The desktop app opens it in the person's own browser, where their passwords are, and keeps
 * its window where it was. Anywhere else the page takes this tab and comes back. Says which: true for the browser.
 */
export async function openSignIn(url: string): Promise<boolean> {
  if (serverIsHere()) {
    const opened = await fetch("/api/this-computer/browser", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) }).then((r) => r.ok, () => false);
    if (opened) return true;
  }
  window.location.assign(url);
  return false;
}
