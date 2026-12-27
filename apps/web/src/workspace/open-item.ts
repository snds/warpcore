import { useSyncExternalStore } from "react";

/**
 * Opening one of Synapse's items (Sean, 2026-12-22): straight to the item in Synapse where it's installed, and
 * otherwise a fix in a chat. Anything that lists the items calls `openWorkspaceItem`; the shell draws the offer.
 */
export type WorkspaceItem = {
  /** Synapse's kind: `signin`, `checks`, `proposals`, `harness`, or one added later. */
  kind: string;
  title: string;
  detail?: string;
  /** Synapse's own link to the item. Without one, its upkeep. */
  link?: string | null;
};

/** Synapse's upkeep (its Health, at the Upkeep chip), by Synapse's own link scheme (D107). */
export const SYNAPSE_UPKEEP = "sy-app://health?show=upkeep";

/** Where one of Synapse's links goes, by the name that page has there: `Harnesses in Synapse`. */
export function synapsePlace(link?: string | null): string {
  const at = link && URL.canParse(link) ? new URL(link) : null;
  const tab = at?.searchParams.get("tab");
  const page =
    at?.host === "harnesses" ? "Harnesses" : at?.host === "settings" ? "Settings" : at?.host === "health" ? (tab === "fixes" ? "Fixes" : tab ? null : "Checks") : null;
  return page ? `${page} in Synapse` : "Synapse";
}

/** What the desktop app says once it has tried a link (apps/desktop/src-tauri/src/links.rs). */
const OPENED = "warpcore:synapse-opened";
const MISSING = "warpcore:synapse-missing";

/** How long a browser gets to bring Synapse up. It never says whether an app took a link. */
export const PATIENCE_MS = 4_000;

/** A phone or tablet. Synapse is an app for computers, so there's nothing on one to open. */
const handheld = () => window.matchMedia?.("(hover: none) and (pointer: coarse)").matches ?? false;

/**
 * Opens a link in Synapse, and answers whether it did. The desktop app says so itself. In a browser, another app
 * coming forward takes the focus from this page, and nothing happening means no app took it.
 */
export function openSynapse(link: string): Promise<boolean> {
  if (handheld()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const answer = (opened: boolean) => {
      clearTimeout(timer);
      window.removeEventListener(OPENED, yes);
      window.removeEventListener("blur", yes);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener(MISSING, no);
      resolve(opened);
    };
    const yes = () => answer(true);
    const no = () => answer(false);
    const hidden = () => document.visibilityState === "hidden" && yes();
    const timer = setTimeout(no, PATIENCE_MS);
    window.addEventListener(OPENED, yes);
    window.addEventListener("blur", yes);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener(MISSING, no);
    // A link, not an address change: the page stays where it is whatever happens.
    const a = document.createElement("a");
    a.href = link;
    a.click();
  });
}

let offered: WorkspaceItem | null = null;
let opening = false;
const listeners = new Set<() => void>();
const offer = (item: WorkspaceItem | null) => {
  offered = item;
  listeners.forEach((tell) => tell());
};

/** Opens the item in Synapse, or offers a fix here when Synapse isn't on this device. */
export async function openWorkspaceItem(item: WorkspaceItem): Promise<void> {
  if (opening) return;
  opening = true;
  const link = item.link?.startsWith("sy-app://") ? item.link : SYNAPSE_UPKEEP;
  const opened = await openSynapse(link).finally(() => (opening = false));
  if (!opened) offer(item);
}

export const closeOffer = () => offer(null);

/** The item waiting for an answer, or null. */
export function useOfferedItem(): WorkspaceItem | null {
  return useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => offered,
    () => null,
  );
}
