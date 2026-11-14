import { Server } from "@hocuspocus/server";
import type { Page, WebSocketRoute } from "@playwright/test";
import { WebSocket } from "ws";

/** Hands the browser's sync connection on to a real Hocuspocus server, as e2e/canvas.e2e.ts does. */
export function pipe(server: Server) {
  return (route: WebSocketRoute) => {
    const upstream = new WebSocket(server.webSocketURL);
    const waiting: (string | Buffer)[] = [];
    upstream.on("open", () => {
      for (const message of waiting.splice(0)) upstream.send(message);
    });
    upstream.on("message", (data: Buffer) => route.send(data));
    upstream.on("close", () => void route.close().catch(() => {}));
    upstream.on("error", () => {});
    route.onMessage((message) => {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(message);
      else waiting.push(message);
    });
    route.onClose(() => upstream.close());
  };
}

/**
 * A real sync server for this page, since the editor won't open a canvas or a note without one, and a doc's words
 * live there and not in the API. A new one each time, so a doc starts blank. Registered after the stand-in, so it
 * takes the connection the stand-in would close. Returns what stops it, for once the picture is taken.
 */
export async function syncServer(page: Page): Promise<() => Promise<void>> {
  const server = new Server({ port: 0, quiet: true, debounce: 10, maxDebounce: 50 });
  await server.listen();
  await page.routeWebSocket("**/api/docs/sync", pipe(server));
  return () => server.destroy();
}
