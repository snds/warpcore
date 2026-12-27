import { useEffect, useState } from "react";
import { ConnectorsResponse, type ConnectorView } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";

/** Read again every few hours: a sign-in lasts days, not minutes. */
const EVERY_MS = 6 * 3_600_000;

/**
 * A connector this server uses whose sign-in has run out, for the chat that would use it. One still running out is the
 * notifications tray's to say. Null while the answer is unknown.
 */
export function useLapsedConnector(): ConnectorView | null {
  const [connectors, setConnectors] = useState<ConnectorView[]>([]);
  useEffect(() => {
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
  }, []);
  return connectors.find((c) => c.state === "needs_signin" && c.inUse !== false) ?? null;
}
