import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const HostContext = createContext<HTMLElement | null>(null);

/**
 * The app's own notices (a new version, the monitor) show at the top of whichever section is on
 * screen, inside its column, so they keep clear of a phone's floating rows as the content does.
 * They are drawn once, here, into a box of their own, and each section's `ShellNotices` takes that
 * box in. So going from one section to another moves them and never rebuilds them: a notice the
 * person put away stays away.
 */
export function ShellNoticesProvider({ notices, children }: { notices: ReactNode; children: ReactNode }) {
  const [host] = useState(() => {
    const el = document.createElement("div");
    el.className = "contents";
    return el;
  });
  return (
    <HostContext.Provider value={host}>
      {createPortal(notices, host)}
      {children}
    </HostContext.Provider>
  );
}

/** Where the notices show in a section: first in its main column. */
export function ShellNotices() {
  const host = useContext(HostContext);
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = slot.current;
    if (!el || !host) return;
    el.appendChild(host);
    return () => {
      if (host.parentNode === el) el.removeChild(host);
    };
  }, [host]);
  return <div ref={slot} className="contents" />;
}
