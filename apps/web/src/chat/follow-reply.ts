import { ReplyEvent } from "@warpcore/contracts";
import { check, onConnection, reportUp } from "./connection";

/** The parts of EventSource used here, so a test can stand in for it. */
export type Source = Pick<EventSource, "readyState" | "close" | "onmessage" | "onerror">;

type Options = {
  url: string;
  onEvent: (event: ReplyEvent) => void;
  /** The stream can't be followed any more: the reply finished long ago, or the API restarted. Reload the messages. */
  onLost: () => void;
  open?: (url: string) => Source;
  retryMs?: number;
  /** A phone can lose the network for a while, so this allows about two minutes. */
  maxRetries?: number;
};

const OPEN = 1;
const CLOSED = 2;

/**
 * Follows a reply to its end across dropped connections, giving each event exactly once. The browser
 * retries a broken connection itself, sending the last id. It gives up on some failures, such as an
 * expired sign-in or a phone suspending the page, so this reopens from the last id, straight away when
 * the page comes back. Returns a function that stops following.
 */
export function followReply({ url, onEvent, onLost, open = (u) => new EventSource(u), retryMs = 5_000, maxRetries = 24 }: Options) {
  let lastId = 0;
  let retries = 0;
  let source: Source | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function stop() {
    stopped = true;
    source?.close();
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
    offConnection();
  }

  function connect() {
    clearTimeout(timer);
    source?.close();
    const current = open(`${url}?after=${lastId}`);
    source = current;
    current.onmessage = (message) => {
      retries = 0;
      reportUp();
      const id = Number(message.lastEventId);
      if (id <= lastId) return;
      lastId = id;
      const event = ReplyEvent.parse(JSON.parse(message.data));
      onEvent(event);
      if (event.type === "done" || event.type === "error") stop();
    };
    current.onerror = () => {
      // The browser is retrying, or has given up. Either way, nothing's arriving: is anything?
      check();
      if (current.readyState !== CLOSED) return;
      retries += 1;
      if (retries > maxRetries) {
        stop();
        onLost();
      } else {
        timer = setTimeout(connect, retryMs);
      }
    };
  }

  function onVisible() {
    if (!stopped && document.visibilityState === "visible" && source?.readyState === CLOSED) connect();
  }

  // Back online: pick up where it left off now, rather than at the next retry.
  const offConnection = onConnection((up) => {
    if (up && !stopped && source?.readyState !== OPEN) {
      connect();
    }
  });
  document.addEventListener("visibilitychange", onVisible);
  connect();
  return stop;
}
