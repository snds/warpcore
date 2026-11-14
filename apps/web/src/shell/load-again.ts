import { isOnline, onConnection } from "../chat/connection";

/** How many times a piece of the app is fetched again before its failure stands. */
const TRIES = 3;
/** The pause before fetching again when the device already says it's online. */
const PAUSE_MS = 1_000;

/** Settles once the device has a network and the server answers again; at once if it already does. */
function whenOnline(): Promise<void> {
  const up = () => navigator.onLine !== false && isOnline();
  if (up()) return new Promise((done) => setTimeout(done, PAUSE_MS));
  return new Promise((done) => {
    const settle = () => {
      if (!up()) return;
      off();
      window.removeEventListener("online", settle);
      done();
    };
    const off = onConnection(settle);
    window.addEventListener("online", settle);
  });
}

/**
 * Fetches a piece of the app (a section, a layer) and, if it doesn't arrive, fetches it again once
 * the device is back. Without this, a section whose code was still on its way when the network
 * dropped failed for good: React's `lazy` keeps the failure, and with nothing to catch it the whole
 * app, its top bar included, went blank and stayed blank after the network came back.
 */
export async function loadAgain<T>(load: () => Promise<T>): Promise<T> {
  for (let tried = 1; ; tried++) {
    try {
      return await load();
    } catch (err) {
      if (tried >= TRIES) throw err;
      await whenOnline();
    }
  }
}
