import type { SettingsSection } from "../chat/route";

/**
 * Settings rows the command menu can find by name (pi-desktop: ⌘K finds individual settings). Picking one opens
 * its page and briefly marks the row. `label` is the row's own words, which is how the page finds it.
 * `server`: only a server has it.
 */
export const SETTING_ROWS: { label: string; section: SettingsSection; also?: string; server?: true }[] = [
  { label: "Appearance", section: "general", also: "theme dark light system" },
  { label: "Text size", section: "general", also: "font bigger smaller zoom" },
  { label: "Send with", section: "general", also: "return enter key message" },
  { label: "Download sources", section: "connectors", also: "registry npm", server: true },
  { label: "Version", section: "about", also: "reload" },
  { label: "Keep offline", section: "general", also: "no connection download save storage" },
  { label: "Update automatically", section: "general", also: "app reload" },
  { label: "Check for updates automatically", section: "about", also: "server" },
  { label: "Install updates", section: "about", also: "server upgrade" },
];

/** The rows that can be marked: a field, a switch, or a section's heading. */
const ROWS = '[data-slot="field-row"], [data-slot="toggle-row"], [data-slot="section-header"]';
/** How long the mark stays. */
export const HIGHLIGHT_MS = 1600;

let pending: string | null = null;

/** Asks the settings page that opens next to mark this row. */
export function highlightSetting(label: string) {
  pending = label;
}

/**
 * Marks the row asked for, once the page has drawn it: scrolled into view and washed for a moment. Rows that load
 * late (providers, sources) get a second or so to appear; after that nothing happens.
 */
export function markPendingSetting(root: ParentNode = document) {
  const label = pending;
  if (!label) return () => {};
  pending = null;
  let tries = 0;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    const row = Array.from(root.querySelectorAll<HTMLElement>(ROWS)).find((el) => el.textContent?.trim().startsWith(label));
    if (!row) {
      if (tries++ < 60) frame = requestAnimationFrame(look);
      return;
    }
    row.scrollIntoView?.({ block: "center" });
    row.setAttribute("data-setting-highlight", "");
    timer = setTimeout(() => row.removeAttribute("data-setting-highlight"), HIGHLIGHT_MS);
  };
  look();
  return () => {
    cancelAnimationFrame(frame);
    if (timer) clearTimeout(timer);
  };
}
