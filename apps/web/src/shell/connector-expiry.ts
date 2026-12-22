import { useEffect, useState } from "react";
import { ConnectorsResponse, type ConnectorView } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";

/** Read again every few hours: an expiry is days away, not minutes. */
const EVERY_MS = 6 * 3_600_000;
const NOT_NOW_KEY = "warpcore.connectorNotNow";

/** The day a Not now was pressed, so a running-out warning comes back the next day. */
const today = (now = new Date()) => now.toISOString().slice(0, 10);

function readNotNow(): string | null {
  try {
    return localStorage.getItem(NOT_NOW_KEY);
  } catch {
    return null;
  }
}

/**
 * Audit G1: the connector whose sign-in needs the person, if any. One running out within a week can be
 * put off for the day; one that has run out can't. Nothing is said while the answer is unknown.
 */
export function useConnectorExpiry(enabled: boolean): { connector: ConnectorView | null; notNow: () => void } {
  const [connectors, setConnectors] = useState<ConnectorView[]>([]);
  const [putOff, setPutOff] = useState(readNotNow);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = () =>
      apiRequest(ConnectorsResponse, "/connectors").then(
        (r) => live && setConnectors(r.connectors),
        () => {},
      );
    void read();
    const timer = setInterval(read, EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [enabled]);
  const lapsed = connectors.find((c) => c.state === "needs_signin" && c.inUse !== false);
  const expiring = putOff === today() ? undefined : connectors.find((c) => c.state === "expiring");
  return {
    connector: lapsed ?? expiring ?? null,
    notNow: () => {
      try {
        localStorage.setItem(NOT_NOW_KEY, today());
      } catch {
        // A private window can refuse storage: it asks again on the next visit.
      }
      setPutOff(today());
    },
  };
}

/** The banner's words: when it runs out, or that it has. */
export function expiryWords(connector: ConnectorView): string {
  if (connector.state === "needs_signin") return `${connector.name} isn't signed in. ${connector.usedBy} has stopped.`;
  const days = connector.daysLeft ?? 0;
  return `${connector.name}'s sign-in runs out ${days <= 1 ? "tomorrow" : `in ${days} days`}.`;
}
